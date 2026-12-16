// Run: node --test tests/test-flutterwave-v4.mjs   (no network; fetch is stubbed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyWebhookSignature, createFlutterwaveV4, missingFlwSettings } from '../server/flutterwave-v4.js';
import { createFlutterwaveWebhook } from '../wybuild/api/flutterwave-webhook.js';

const HASH = 'h'.repeat(40);
const sign = (body, key = HASH) => createHmac('sha256', key).update(body).digest('base64');
const REF = 'dfox-abcdef12-0123456789abcdef01234567';
const ENV = {
  FLW_CLIENT_ID: 'cid', FLW_CLIENT_SECRET: 'csec', FLW_SECRET_HASH: HASH, FLW_V4_BASE_URL: 'https://flw.example/v4',
  FLW_TOKEN_URL: 'https://idp.example/token', DFOX_PAYMENT_CONFIRM_URL: 'https://dfox.example/api/billing/wybuild-confirmation',
  DFOX_WEBHOOK_SHARED_SECRET: 's'.repeat(40),
};

function stubFetch({ charge = { id: 'chg_1', reference: REF, status: 'succeeded', amount: 750, currency: 'NGN', customer: { email: 'a@b.co' } }, dfox = { granted: true } } = {}) {
  const log = [];
  const fetchImpl = async (url, init = {}) => {
    log.push({ url, init });
    if (url.startsWith('https://idp.example')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 600 }), { status: 200 });
    if (url.startsWith('https://flw.example')) return new Response(JSON.stringify({ data: charge }), { status: 200 });
    if (url.startsWith('https://dfox.example')) return new Response(JSON.stringify(dfox), { status: 200 });
    throw new Error('unexpected ' + url);
  };
  return { fetchImpl, log };
}
const event = (over = {}) => JSON.stringify({ id: 'wbk_1', type: 'charge.completed', data: { id: 'chg_1', status: 'succeeded' }, ...over });

test('signature: accepts the HMAC of the exact raw bytes, rejects anything else', () => {
  const body = event();
  assert.equal(verifyWebhookSignature(body, sign(body), HASH), true);
  assert.equal(verifyWebhookSignature(body + ' ', sign(body), HASH), false, 're-serialised body must fail');
  assert.equal(verifyWebhookSignature(body, sign(body, 'x'.repeat(40)), HASH), false, 'wrong key');
  assert.equal(verifyWebhookSignature(body, undefined, HASH), false, 'missing header');
  assert.equal(verifyWebhookSignature(body, HASH, HASH), false, 'v3 verif-hash style value is not a signature');
});

test('missing settings are named, the secret hash length is enforced', () => {
  assert.deepEqual(missingFlwSettings({}), ['FLW_CLIENT_ID', 'FLW_CLIENT_SECRET', 'FLW_V4_BASE_URL', 'FLW_SECRET_HASH (32+ chars)']);
  assert.deepEqual(missingFlwSettings(ENV), []);
});

test('oauth token is fetched once and reused until near expiry', async () => {
  const { fetchImpl, log } = stubFetch();
  const flw = createFlutterwaveV4(ENV, fetchImpl);
  await flw.getCharge('chg_1'); await flw.getCharge('chg_1');
  assert.equal(log.filter((c) => c.url.startsWith('https://idp.example')).length, 1);
  assert.match(String(log[0].init.body), /grant_type=client_credentials/);
});

test('valid webhook is re-verified and forwarded to Onion with the shared secret', async () => {
  const { fetchImpl, log } = stubFetch();
  const h = createFlutterwaveWebhook({ env: ENV, fetchImpl });
  const body = event();
  const out = await h(body, { 'flutterwave-signature': sign(body) });
  assert.equal(out.status, 200);
  assert.equal(out.body.granted, true);
  const fwd = log.find((c) => c.url.startsWith('https://dfox.example'));
  assert.equal(fwd.init.headers['x-wybuild-webhook-secret'], ENV.DFOX_WEBHOOK_SHARED_SECRET);
  const sent = JSON.parse(fwd.init.body);
  assert.deepEqual(sent, { source: 'wybuild-flutterwave-v4', action: 'settle', id: 'chg_1', reference: REF, status: 'succeeded', amount: 750, currency: 'NGN', customerEmail: 'a@b.co' });
});

test('forged or unsigned webhook is refused before any network call', async () => {
  const { fetchImpl, log } = stubFetch();
  const h = createFlutterwaveWebhook({ env: ENV, fetchImpl });
  const out = await h(event(), { 'flutterwave-signature': 'AAAA' });
  assert.equal(out.status, 401);
  assert.equal(log.length, 0);
});

test('the body alone cannot grant: amount/status come from the re-fetched charge', async () => {
  const { fetchImpl, log } = stubFetch({ charge: { id: 'chg_1', reference: REF, status: 'failed', amount: 1, currency: 'NGN' } });
  const h = createFlutterwaveWebhook({ env: ENV, fetchImpl });
  const body = event({ data: { id: 'chg_1', status: 'succeeded', amount: 999999 } });
  const out = await h(body, { 'flutterwave-signature': sign(body) });
  assert.equal(out.status, 200);
  const sent = JSON.parse(log.find((c) => c.url.startsWith('https://dfox.example')).init.body);
  assert.equal(sent.status, 'failed');
  assert.equal(sent.amount, 1);
});

test('non-charge events and non-Onion references are acknowledged, not forwarded', async () => {
  const { fetchImpl, log } = stubFetch({ charge: { id: 'chg_1', reference: 'wybuild-123', status: 'succeeded', amount: 5, currency: 'NGN' } });
  const h = createFlutterwaveWebhook({ env: ENV, fetchImpl });
  const t = event({ type: 'transfer.completed' });
  assert.equal((await h(t, { 'flutterwave-signature': sign(t) })).body.reason, 'not_charge');
  const c = event();
  const out = await h(c, { 'flutterwave-signature': sign(c) });
  assert.equal(out.body.reason, 'not_dfox');
  assert.equal(log.some((x) => x.url.startsWith('https://dfox.example')), false);
});

test('provider outage returns 500 so Flutterwave retries', async () => {
  const fetchImpl = async () => { throw new Error('network down'); };
  const h = createFlutterwaveWebhook({ env: ENV, fetchImpl });
  const body = event();
  assert.equal((await h(body, { 'flutterwave-signature': sign(body) })).status, 500);
});

test('v4 POST idempotency keys are unique ASCII alphanumeric values', async () => {
  const calls = [];
  const env = { ...ENV, FLW_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') };
  const fetchImpl = async (url, init = {}) => {
    if (url.startsWith('https://idp.example')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 600 }), { status: 200 });
    calls.push({ url, init });
    const data = url.endsWith('/customers') ? { id: 'cus_123' }
      : url.endsWith('/payment-methods') ? { id: 'pmd_123' }
      : { id: 'chg_123', status: 'pending', reference: REF, amount: 750, currency: 'NGN' };
    return new Response(JSON.stringify({ data }), { status: 201 });
  };
  const flw = createFlutterwaveV4(env, fetchImpl);
  const customerId = await flw.createCustomer({ email: 'payer@example.com', name: 'Test User', reference: REF });
  const paymentMethodId = await flw.createCardPaymentMethod({ customerId, card: { number: '4242424242424242', month: '10', year: '2030', cvv: '123' }, reference: REF });
  assert.equal(JSON.parse(calls.find(x => x.url.endsWith('/payment-methods')).init.body).customer_id, customerId);
  await flw.createCharge({ customerId, paymentMethodId, amount: 750, currency: 'NGN', reference: REF, redirectUrl: 'https://dfox.example/?billing=return' });
  const keys = calls.map(x => x.init.headers['X-Idempotency-Key']);
  assert.equal(keys.length, 3);
  assert.equal(new Set(keys).size, 3);
  for (const key of keys) assert.match(key, /^[A-Za-z0-9]{12,255}$/);
});

test('v4 provider error reads nested Flutterwave error.message and code', async () => {
  const fetchImpl = async (url) => {
    if (url.startsWith('https://idp.example')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 600 }), { status: 200 });
    return new Response(JSON.stringify({ status: 'failed', error: { code: '40901', message: 'Request conflicts with another request' } }), { status: 409 });
  };
  const flw = createFlutterwaveV4(ENV, fetchImpl);
  await assert.rejects(() => flw.createCustomer({ email: 'payer@example.com', name: 'Test User', reference: REF }), e => {
    assert.equal(e.status, 409);
    assert.equal(e.code, '40901');
    assert.equal(e.message, 'Request conflicts with another request');
    return true;
  });
});

test('getOrCreateCustomer reuses an existing customer found by normalized email', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    if (url.startsWith('https://idp.example')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 600 }), { status: 200 });
    calls.push({ url, init });
    return new Response(JSON.stringify({ data: [{ id: 'cus_existing', email: 'payer@example.com' }] }), { status: 200 });
  };
  const flw = createFlutterwaveV4(ENV, fetchImpl);
  assert.equal(await flw.getOrCreateCustomer({ email: ' PAYER@example.com ', name: 'Test User' }), 'cus_existing');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.includes('/customers/search?page=1&size=10'));
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: 'payer@example.com' });
});

test('getOrCreateCustomer creates only when email search returns no customer', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    if (url.startsWith('https://idp.example')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 600 }), { status: 200 });
    calls.push({ url, init });
    if (url.includes('/customers/search')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response(JSON.stringify({ data: { id: 'cus_new' } }), { status: 201 });
  };
  const flw = createFlutterwaveV4(ENV, fetchImpl);
  assert.equal(await flw.getOrCreateCustomer({ email: 'payer@example.com', name: 'Test User' }), 'cus_new');
  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.endsWith('/customers'));
});

test('getOrCreateCustomer recovers a concurrent customer-create conflict by searching again', async () => {
  const calls = [];
  let searches = 0;
  const fetchImpl = async (url, init = {}) => {
    if (url.startsWith('https://idp.example')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 600 }), { status: 200 });
    calls.push({ url, init });
    if (url.includes('/customers/search')) {
      searches++;
      return new Response(JSON.stringify({ data: searches === 1 ? [] : [{ id: 'cus_race', email: 'payer@example.com' }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: { code: '40901', message: 'Customer already exists' } }), { status: 409 });
  };
  const flw = createFlutterwaveV4(ENV, fetchImpl);
  assert.equal(await flw.getOrCreateCustomer({ email: 'payer@example.com', name: 'Test User' }), 'cus_race');
  assert.equal(searches, 2);
});
