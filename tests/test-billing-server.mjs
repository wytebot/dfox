// Run: node --test tests/test-billing-server.mjs   (plain Node, no npm install needed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler } from '../api/index.js';
import { createBilling, REF_RE } from '../server/billing.js';
import { memoryStore, firestoreStore } from '../server/stores.js';
import { fakeFirestore } from './fake-firestore.mjs';

// DFOX_TEST_STORE=firestore runs the same suite through the Firestore adapter (on a fake that enforces reads-before-writes).
const useFirestore = process.env.DFOX_TEST_STORE === 'firestore';
function makeStore() {
  if (!useFirestore) return memoryStore();
  const db = fakeFirestore(); const s = firestoreStore(db);
  const view = (n) => db._c.get(n) ?? new Map();
  return Object.defineProperty(s, '_col', { get: () => ({ orders: view('billingOrders'), open: view('billingOpen') }) });
}

const SECRET = 's'.repeat(40);
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 12, 10, 0, 0);

function rig(over = {}) {
  const clock = { t: T0 };
  const store = makeStore();
  let n = 0;
  const calls = { checkout: [], get: [] };
  const charges = new Map(); // reference -> authoritative transaction returned by verifyByReference
  const flw = {
    configured: true,
    async createCheckout(a) { calls.checkout.push(a); return `https://pay.example/${++n}`; },
    async verifyByReference(ref) { calls.get.push(ref); return charges.get(ref) ?? null; },
    ...over.flw,
  };
  const env = { APP_URL: 'https://dfox.example', WYBUILD_WEBHOOK_SHARED_SECRET: SECRET, USD_NGN_RATE: '1500', ...over.env };
  const billing = createBilling({ store, flw, env, now: () => clock.t });
  const users = { 'tok-alice': { uid: 'alice', email: 'Alice@Example.com', name: 'Alice Doe' }, 'tok-bob': { uid: 'bob', email: 'bob@example.com', name: 'Bob' } };
  const handler = createHandler({
    getBilling: async () => billing, env,
    verifyIdToken: async (t) => { if (!users[t]) { const e = new Error('bad'); e.code = 'auth/argument-error'; throw e; } return users[t]; },
  });
  return { clock, store, flw, calls, charges, billing, handler, env };
}

async function call(handler, { method = 'GET', path, headers = {}, body }) {
  const res = { headers: {}, statusCode: 0, body: '', setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(b) { this.body = b || ''; } };
  await handler({ method, url: path, headers, body }, res);
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null, headers: res.headers };
}
const app = (r, tok, req) => call(r.handler, { ...req, headers: { authorization: `Bearer ${tok}`, ...(req.headers || {}) } });
const checkout = (r, tok, plan = 'daily', extra = {}) => app(r, tok, { method: 'POST', path: '/api/billing/checkout', body: { plan, currency: 'NGN', ...extra } });
const status = (r, tok = 'tok-alice') => app(r, tok, { path: '/api/billing/status' });
const confirm = (r, body, secret = SECRET) => call(r.handler, { method: 'POST', path: '/api/billing/wybuild-confirmation', headers: { 'x-wybuild-webhook-secret': secret }, body: { source: 'wybuild-flutterwave-v4', ...body } });
const settleBody = (ref, over = {}) => ({ action: 'settle', id: 'chg_1', reference: ref, status: 'succeeded', amount: 750, currency: 'NGN', customerEmail: '', ...over });

test('checkout: server-priced NGN order, https url, dfox_ reference WyBuild will match', async () => {
  const r = rig();
  const c = await checkout(r, 'tok-alice', 'monthly', { amount: 1, uid: 'bob' });
  assert.equal(c.status, 200);
  assert.match(c.json.checkoutUrl, /^https:\/\//);
  assert.match(c.json.txRef, REF_RE);
  assert.ok(c.json.txRef.length <= 42, 'inside the Flutterwave reference limit');
  const ch = r.calls.checkout[0];
  assert.equal(ch.amount, 4500); assert.equal(ch.currency, 'NGN'); // 3 USD * 1500, client amount ignored
  assert.equal(ch.redirectUrl, 'https://dfox.example/?billing=return');
  const order = await r.store.getOrder(c.json.txRef);
  assert.equal(order.uid, 'alice'); assert.equal(order.plan, 'monthly'); assert.equal(order.status, 'pending'); assert.equal(order.checkoutUrl, c.json.checkoutUrl);
});

test('checkout: dollar cards are priced in USD at the plan price; unknown currencies are refused', async () => {
  const r = rig();
  const c = await checkout(r, 'tok-alice', 'monthly', { currency: 'USD', amount: 1 });
  assert.equal(c.status, 200);
  assert.equal(r.calls.checkout[0].amount, 3); assert.equal(r.calls.checkout[0].currency, 'USD');
  assert.equal((await r.store.getOrder(c.json.txRef)).currency, 'USD');
  const n = await checkout(r, 'tok-alice', 'monthly', { currency: 'NGN' });
  assert.notEqual(n.json.txRef, c.json.txRef, 'a naira order is separate from the dollar one for the same plan');
  assert.equal(r.calls.checkout[1].amount, 4500);
  assert.equal((await checkout(r, 'tok-alice', 'monthly', { currency: 'EUR' })).status, 400);
  assert.equal(r.calls.checkout.length, 2);
});

test('checkout: rejects missing/bad token, bad plan, wrong method; reuses a fresh open order; rate limits', async () => {
  const r = rig();
  assert.equal((await call(r.handler, { method: 'POST', path: '/api/billing/checkout', body: { plan: 'daily' } })).status, 401);
  assert.equal((await checkout(r, 'tok-nobody')).status, 401);
  assert.equal((await checkout(r, 'tok-alice', 'lifetime')).status, 400);
  assert.equal((await app(r, 'tok-alice', { method: 'GET', path: '/api/billing/checkout' })).status, 405);
  const a = await checkout(r, 'tok-alice', 'weekly'); const b = await checkout(r, 'tok-alice', 'weekly');
  assert.equal(a.json.txRef, b.json.txRef); assert.equal(r.calls.checkout.length, 1, 'no second charge for the same open order');
  r.clock.t += 11 * 60_000;
  const c = await checkout(r, 'tok-alice', 'weekly');
  assert.notEqual(c.json.txRef, a.json.txRef, 'a stale open order is replaced');
  const r2 = rig(); let last;
  for (let i = 0; i < 7; i++) last = await checkout(r2, 'tok-alice', ['daily', 'weekly', 'monthly', 'yearly'][i % 4]);
  assert.equal(last.status, 429);
});

test('checkout: provider failure answers 502 with a safe message and frees the slot', async () => {
  const r = rig({ flw: { async createCheckout() { throw new Error('secret provider detail'); } } });
  const c = await checkout(r, 'tok-alice');
  assert.equal(c.status, 502); assert.ok(!/secret/.test(JSON.stringify(c.json)));
  assert.equal(r.store._col.open.size, 0);
  assert.deepEqual([...r.store._col.orders.values()].map((o) => o.status), ['failed_to_start']);
});

test('checkout: no email or unconfigured server is refused, never faked', async () => {
  const r = rig(); r.flw.configured = false;
  assert.equal((await checkout(r, 'tok-alice')).status, 503);
  const r2 = rig({ env: { APP_URL: '' } });
  assert.equal((await checkout(r2, 'tok-alice')).status, 503);
});

test('confirmation: secret is mandatory; unconfigured server answers 503 so WyBuild retries', async () => {
  const r = rig();
  assert.equal((await confirm(r, { action: 'lookup', reference: 'dfox_abcdefgh' }, 'wrong')).status, 401);
  assert.equal((await call(r.handler, { method: 'POST', path: '/api/billing/wybuild-confirmation', body: {} })).status, 401);
  assert.equal((await call(r.handler, { method: 'POST', path: '/api/billing/wybuild-confirmation', headers: { 'x-wybuild-webhook-secret': 'x' }, body: {} })).status, 401);
  const weak = rig({ env: { WYBUILD_WEBHOOK_SHARED_SECRET: 'short' } });
  assert.equal((await confirm(weak, { action: 'lookup', reference: 'dfox_abcdefgh' }, 'short')).status, 503);
  const none = rig({ env: { WYBUILD_WEBHOOK_SHARED_SECRET: '' } });
  assert.equal((await confirm(none, { action: 'lookup', reference: 'dfox_abcdefgh' }, '')).status, 503);
  assert.equal((await confirm(r, { action: 'nope' })).status, 400);
  assert.equal((await call(r.handler, { method: 'POST', path: '/api/billing/wybuild-confirmation', headers: { 'x-wybuild-webhook-secret': SECRET }, body: { source: 'other', action: 'lookup' } })).status, 400);
});

test('lookup: hosted checkout has no chg_ id to hand out, so a known and an unknown reference both answer null', async () => {
  const r = rig();
  const { json } = await checkout(r, 'tok-alice');
  assert.deepEqual((await confirm(r, { action: 'lookup', reference: json.txRef })).json, { providerChargeId: null });
  assert.deepEqual((await confirm(r, { action: 'lookup', reference: 'dfox_doesnotexist1' })).json, { providerChargeId: null });
  assert.equal((await confirm(r, { action: 'lookup', reference: 'kh_nope' })).status, 400);
});

test('settle: grants once, status reports active + expiresAt, duplicates and races never extend twice', async () => {
  const r = rig();
  const { json } = await checkout(r, 'tok-alice', 'daily');
  assert.equal((await status(r)).json.active, false);
  const [x, y, z] = await Promise.all([1, 2, 3].map(() => confirm(r, settleBody(json.txRef, { customerEmail: 'alice@example.com' }))));
  assert.deepEqual([x, y, z].map((v) => v.status), [200, 200, 200]);
  assert.equal([x, y, z].filter((v) => v.json.granted).length, 1, 'exactly one delivery grants');
  const s = (await status(r)).json;
  assert.equal(s.active, true); assert.equal(s.plan, 'daily'); assert.equal(s.expiresAt, T0 + DAY);
  assert.equal(s.serverTime, T0); assert.equal(s.usdNgnRate, 1500);
  const again = await confirm(r, settleBody(json.txRef));
  assert.equal(again.json.granted, false); assert.equal((await status(r)).json.expiresAt, T0 + DAY);
});

test('settle: purchases stack on the remaining time; expiry flips active off with no stored boolean', async () => {
  const r = rig();
  const a = (await checkout(r, 'tok-alice', 'weekly')).json.txRef;
  await confirm(r, settleBody(a, { id: 'chg_1', amount: 1500 }));
  r.clock.t += 2 * DAY;
  const b = (await checkout(r, 'tok-alice', 'monthly')).json.txRef;
  await confirm(r, settleBody(b, { id: 'chg_2', amount: 4500 }));
  const s = (await status(r)).json;
  assert.equal(s.expiresAt, T0 + 7 * DAY + 30 * DAY); assert.equal(s.plan, 'monthly');
  r.clock.t = s.expiresAt + 1;
  const after = (await status(r)).json;
  assert.equal(after.active, false); assert.equal(after.expiresAt, s.expiresAt);
});

test('settle: a lapsed Pro restarts from now, not from the old expiry', async () => {
  const r = rig();
  const a = (await checkout(r, 'tok-alice', 'daily')).json.txRef;
  await confirm(r, settleBody(a));
  r.clock.t += 5 * DAY;
  const b = (await checkout(r, 'tok-alice', 'daily')).json.txRef;
  await confirm(r, settleBody(b, { id: 'chg_2' }));
  assert.equal((await status(r)).json.expiresAt, r.clock.t + DAY);
});

test('settle: amount, currency, charge id and customer mismatches grant nothing and need no retry', async () => {
  const cases = [
    ['amount_mismatch', { amount: 749 }], ['amount_mismatch', { amount: 1500 }], ['amount_mismatch', { amount: Number.NaN }],
    ['currency_mismatch', { currency: 'USD' }], ['customer_mismatch', { customerEmail: 'mallory@example.com' }],
  ];
  for (const [reason, over] of cases) {
    const r = rig();
    const ref = (await checkout(r, 'tok-alice', 'daily')).json.txRef;
    const out = await confirm(r, settleBody(ref, over));
    assert.equal(out.status, 200, reason); assert.equal(out.json.granted, false); assert.equal(out.json.reason, reason);
    assert.equal((await status(r)).json.active, false, `${reason} must not unlock Pro`);
    assert.equal((await r.store.getOrder(ref)).status, 'needs_review');
  }
});

test('settle: unknown reference and non-final statuses are acknowledged without effect', async () => {
  const r = rig();
  const unknown = await confirm(r, settleBody('dfox_neverissued1'));
  assert.equal(unknown.status, 200); assert.equal(unknown.json.reason, 'unknown_reference');
  const ref = (await checkout(r, 'tok-alice')).json.txRef;
  assert.equal((await confirm(r, settleBody(ref, { status: 'pending' }))).json.ignored, true);
  assert.equal((await confirm(r, settleBody('kh' + 'a'.repeat(32)))).status, 400);
  assert.equal((await status(r)).json.active, false);
});

test('settle: terminal failure rejects a pending order, never grants, and never undoes a paid one', async () => {
  const r = rig();
  const ref = (await checkout(r, 'tok-alice')).json.txRef;
  for (const st of ['failed', 'cancelled', 'canceled', 'declined', 'expired', 'rejected', 'voided']) {
    const out = await confirm(r, settleBody(ref, { status: st })); assert.equal(out.status, 200); assert.equal(out.json.granted, false);
  }
  assert.equal((await r.store.getOrder(ref)).status, 'rejected');
  assert.equal((await status(r)).json.active, false);
  // a charge that later turns out to be paid is still honoured, and a stray late failure then changes nothing
  assert.equal((await confirm(r, settleBody(ref))).json.granted, true);
  await confirm(r, settleBody(ref, { status: 'failed' }));
  assert.equal((await status(r)).json.active, true); assert.equal((await r.store.getOrder(ref)).status, 'paid');
});

test('one user cannot receive another user\'s payment', async () => {
  const r = rig();
  const ref = (await checkout(r, 'tok-alice')).json.txRef;
  await confirm(r, settleBody(ref));
  assert.equal((await status(r, 'tok-alice')).json.active, true);
  assert.equal((await status(r, 'tok-bob')).json.active, false);
});

test('status: 200 {active:false} without an entitlement; 401 on a bad token; 405 on POST', async () => {
  const r = rig();
  const s = await status(r, 'tok-bob');
  assert.equal(s.status, 200); assert.equal(s.json.active, false);
  assert.equal((await status(r, 'tok-zzz')).status, 401);
  assert.equal((await call(r.handler, { path: '/api/billing/status' })).status, 401);
  assert.equal((await app(r, 'tok-bob', { method: 'POST', path: '/api/billing/status' })).status, 405);
});

test('status: reconciles a paid hosted checkout from Flutterwave, throttled, and ignores a mismatched one', async () => {
  const r = rig();
  const ref = (await checkout(r, 'tok-alice', 'daily')).json.txRef;
  r.charges.set(ref, { id: '555', reference: ref, status: 'pending', amount: 750, currency: 'NGN' });
  assert.equal((await status(r)).json.active, false);
  r.charges.set(ref, { id: '555', reference: ref, status: 'successful', amount: 750, currency: 'NGN' });
  assert.equal((await status(r)).json.active, false, 'throttled: checked again only after a short gap');
  r.clock.t += 6000;
  const s = (await status(r)).json;
  assert.equal(s.active, true); assert.equal(s.expiresAt, r.clock.t + DAY);
  const again = await confirm(r, settleBody(ref, { id: '555' })); // a webhook arriving afterwards must not extend it again
  assert.equal(again.json.granted, false); assert.equal((await status(r)).json.expiresAt, s.expiresAt);

  const r2 = rig();
  const ref2 = (await checkout(r2, 'tok-alice', 'daily')).json.txRef;
  r2.charges.set(ref2, { id: '555', reference: 'dfox_someoneelse1', status: 'successful', amount: 750, currency: 'NGN' });
  assert.equal((await status(r2)).json.active, false);
  r2.clock.t += 6000;
  r2.charges.set(ref2, { id: '555', reference: ref2, status: 'successful', amount: 100, currency: 'NGN' });
  assert.equal((await status(r2)).json.active, false, 'wrong amount from the provider is not honoured either');
  r2.clock.t += 6000;
  r2.charges.set(ref2, { id: '555', reference: ref2, status: 'successful', amount: 0.5, currency: 'USD' });
  assert.equal((await status(r2)).json.active, false, 'a dollar payment does not settle a naira order');
});

test('status: a dollar card order unlocks on its exact USD amount; a failed attempt can still be retried on the same page', async () => {
  const r = rig();
  const ref = (await checkout(r, 'tok-alice', 'weekly', { currency: 'USD' })).json.txRef;
  r.charges.set(ref, { id: '9', reference: ref, status: 'failed', amount: 1, currency: 'USD' });
  assert.equal((await status(r)).json.active, false);
  assert.equal((await r.store.getOrder(ref)).status, 'pending', 'a failed attempt does not close the order');
  r.clock.t += 6000;
  r.charges.set(ref, { id: '10', reference: ref, status: 'successful', amount: 1, currency: 'USD' });
  const s = (await status(r)).json;
  assert.equal(s.active, true); assert.equal(s.plan, 'weekly'); assert.equal(s.expiresAt, r.clock.t + 7 * DAY);
  const order = await r.store.getOrder(ref);
  assert.equal(order.status, 'paid'); assert.equal(order.providerChargeId, '10');
});

test('status: a provider outage during reconciliation never fails the status call', async () => {
  const r = rig({ flw: { async verifyByReference() { throw new Error('flutterwave down'); } } });
  await checkout(r, 'tok-alice');
  const s = await status(r);
  assert.equal(s.status, 200); assert.equal(s.json.active, false);
});

test('CORS: allowed app origins get headers, others do not; unknown routes 404', async () => {
  const r = rig();
  const ok = await call(r.handler, { method: 'OPTIONS', path: '/api/billing/status', headers: { origin: 'https://localhost' } });
  assert.equal(ok.status, 204); assert.equal(ok.headers['access-control-allow-origin'], 'https://localhost');
  const no = await call(r.handler, { method: 'OPTIONS', path: '/api/billing/status', headers: { origin: 'https://evil.example' } });
  assert.equal(no.headers['access-control-allow-origin'], undefined);
  assert.equal((await call(r.handler, { path: '/api/account/delete' })).status, 404);
});
