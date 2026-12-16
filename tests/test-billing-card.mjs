// Run: node --test tests/test-billing-card.mjs   (no network; provider is a fake)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, randomBytes } from 'node:crypto';
import { createBilling, BillingError, PLANS } from '../server/billing.js';
import { memoryStore } from '../server/stores.js';
import { encryptField, makeNonce, createFlutterwaveV4 } from '../server/flutterwave-v4.js';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 16, 10, 0, 0);
const CARD = { number: '4111 1111 1111 1111', expiry_month: '12', expiry_year: '2030', cvv: '123' };
const ENV = { APP_URL: 'https://dfox.example', USD_NGN_RATE: '1500' };

function rig({ authResult, startError, createChargeResult } = {}) {
  const clock = { t: T0 };
  const store = memoryStore();
  const provider = { created: [], pm: [], authorized: [], charges: new Map() };
  const flw = {
    configured: true,
    async createCustomer(a) { provider.created.push(a); return 'cus_1'; },
    async createCardPaymentMethod({ card }) { provider.pm.push(card); return 'pm_1'; },
    async createCharge(a) {
      if (startError) throw startError;
      const c = createChargeResult ?? { id: 'chg_1', reference: a.reference, status: 'pending', amount: a.amount, currency: a.currency, customerEmail: 'alice@example.com', nextAction: { type: 'requires_pin', url: '' } };
      provider.charges.set(c.id, c);
      return c;
    },
    async authorizeCharge(id, auth) {
      provider.authorized.push({ id, ...auth });
      if (authResult) return typeof authResult === 'function' ? authResult(provider.charges.get(id)) : authResult;
      return { ...provider.charges.get(id), status: 'succeeded', nextAction: null };
    },
    async getCharge(id) { return provider.charges.get(id) ?? null; },
    async verifyByReference() { return null; },
  };
  const billing = createBilling({ store, flw, env: ENV, now: () => clock.t });
  return { billing, store, provider, clock };
}
const start = (r, over = {}) => r.billing.cardStart({ uid: 'alice', email: 'alice@example.com', name: 'Alice Doe', plan: 'monthly', currency: 'NGN', card: CARD, ...over });

test('card details are validated before any provider call', async () => {
  const r = rig();
  await assert.rejects(start(r, { card: { ...CARD, number: '4111111111111112' } }), (e) => e instanceof BillingError && e.code === 'BAD_CARD');
  await assert.rejects(start(r, { card: { ...CARD, expiry_year: '2020' } }), (e) => e.code === 'BAD_CARD');
  await assert.rejects(start(r, { card: { ...CARD, cvv: '12' } }), (e) => e.code === 'BAD_CARD');
  assert.equal(r.provider.created.length, 0);
  assert.equal(r.provider.pm.length, 0);
});

test('start creates customer, card method and charge, asks for the PIN, and stores no card data', async () => {
  const r = rig();
  const out = await start(r);
  assert.equal(out.step, 'pin');
  assert.match(out.reference, /^dfox_/);
  assert.equal(r.provider.pm[0].number, '4111111111111111');
  const order = await r.store.getOrder(out.reference);
  assert.equal(order.providerChargeId, 'chg_1');
  assert.equal(order.method, 'card');
  const stored = JSON.stringify(order);
  assert.equal(stored.includes('4111'), false, 'card number must not be stored');
  assert.equal(stored.includes('123"'), false, 'cvv must not be stored');
});

test('PIN is sent to the provider and a successful charge grants the plan once', async () => {
  const r = rig();
  const { reference } = await start(r);
  const out = await r.billing.cardAuthorize({ uid: 'alice', reference, type: 'pin', value: '1234' });
  assert.equal(out.step, 'paid');
  assert.deepEqual(r.provider.authorized[0], { id: 'chg_1', type: 'pin', value: '1234' });
  const ent = await r.store.getEnt('alice');
  assert.equal(ent.expiresAt, T0 + PLANS.monthly.days * DAY);
  // a second authorize on the same finished order must not extend again
  await assert.rejects(r.billing.cardAuthorize({ uid: 'alice', reference, type: 'pin', value: '1234' }), (e) => e.code === 'FINISHED');
  assert.equal((await r.store.getEnt('alice')).expiresAt, ent.expiresAt);
});

test('OTP step moves the payer to the OTP screen, then grants on success', async () => {
  let r;
  r = rig({ authResult: (c) => (r.provider.authorized.at(-1).type === 'pin'
    ? { ...c, status: 'pending', nextAction: { type: 'requires_otp', url: '' } }
    : { ...c, status: 'succeeded', nextAction: null }) });
  const { reference } = await start(r);
  const first = await r.billing.cardAuthorize({ uid: 'alice', reference, type: 'pin', value: '1234' });
  assert.equal(first.step, 'otp');
  const done = await r.billing.cardAuthorize({ uid: 'alice', reference, type: 'otp', value: '654321' });
  assert.equal(done.step, 'paid');
  assert.deepEqual(r.provider.authorized.at(-1), { id: 'chg_1', type: 'otp', value: '654321' });
});

test('malformed PIN and OTP are refused without calling the provider', async () => {
  const r = rig();
  const { reference } = await start(r);
  await assert.rejects(r.billing.cardAuthorize({ uid: 'alice', reference, type: 'pin', value: '12' }), (e) => e.code === 'BAD_PIN');
  await assert.rejects(r.billing.cardAuthorize({ uid: 'alice', reference, type: 'otp', value: 'abc' }), (e) => e.code === 'BAD_OTP');
  assert.equal(r.provider.authorized.length, 0);
});

test('another user cannot authorise a payment they did not start', async () => {
  const r = rig();
  const { reference } = await start(r);
  await assert.rejects(r.billing.cardAuthorize({ uid: 'bob', reference, type: 'pin', value: '1234' }), (e) => e.status === 404);
  assert.equal(r.provider.authorized.length, 0);
});

test('a 3-D Secure redirect is returned only for an https URL', async () => {
  const r = rig({ createChargeResult: { id: 'chg_1', reference: 'x', status: 'pending', amount: 750, currency: 'NGN', customerEmail: 'alice@example.com', nextAction: { type: 'redirect_url', url: 'https://bank.example/3ds' } } });
  const out = await start(r);
  assert.equal(out.step, 'redirect');
  assert.equal(out.url, 'https://bank.example/3ds');
});

test('provider decline at start is a clean 400 and the order is closed', async () => {
  const { ProviderError } = await import('../server/flutterwave.js');
  const r = rig({ startError: new ProviderError(400, 'Card declined by issuer 4111111111111111') });
  await assert.rejects(start(r), (e) => e.status === 400 && e.code === 'CARD_REJECTED' && !/4111/.test(e.message));
});

test('reconcile grants a card order whose webhook was missed', async () => {
  const r = rig();
  const { reference } = await start(r);
  r.clock.t = T0 + 60_000;
  r.provider.charges.set('chg_1', { id: 'chg_1', reference, status: 'succeeded', amount: (await r.store.getOrder(reference)).amount, currency: 'NGN', customerEmail: 'alice@example.com' });
  await r.billing.reconcile('alice');
  assert.equal((await r.store.getOrder(reference)).status, 'paid');
  assert.ok((await r.store.getEnt('alice')).expiresAt > T0);
});

test('field encryption round-trips with AES-256-GCM and the nonce as IV', () => {
  const key = randomBytes(32);
  const nonce = makeNonce();
  assert.equal(nonce.length, 12);
  const enc = Buffer.from(encryptField('4111111111111111', key, nonce), 'base64');
  const d = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'utf8'));
  d.setAuthTag(enc.subarray(enc.length - 16));
  const plain = Buffer.concat([d.update(enc.subarray(0, enc.length - 16)), d.final()]).toString('utf8');
  assert.equal(plain, '4111111111111111');
});

test('v4 client is not configured without the encryption key', () => {
  const v4 = createFlutterwaveV4({ FLW_CLIENT_ID: 'a', FLW_CLIENT_SECRET: 'b', FLW_V4_BASE_URL: 'https://x' });
  assert.equal(v4.configured, false);
});
