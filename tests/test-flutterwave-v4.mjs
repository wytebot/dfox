// Run: node --test tests/test-flutterwave-v4.mjs   (no network; fetch is stubbed)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { verifyWebhookSignature, createFlutterwaveV4, missingFlwSettings } from '../server/flutterwave-v4.js';
import { createFlutterwaveWebhook } from '../wybuild/api/flutterwave-webhook.js';

const HASH = 'h'.repeat(40);
const sign = (body, key = HASH) => createHmac('sha256', key).update(body).digest('base64');
const REF = 'dfox_abcdef12-0123456789abcdef01234567';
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

test('valid webhook is re-verified and forwarded to DFox with the shared secret', async () => {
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

test('non-charge events and non-DFox references are acknowledged, not forwarded', async () => {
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
