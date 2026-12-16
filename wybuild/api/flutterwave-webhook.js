/**
 * WyBuild's Flutterwave v4 webhook (WyBuild Vercel project: api/flutterwave-webhook.js).
 * It is the only webhook registered in Flutterwave. Flow:
 *   1. verify flutterwave-signature with FLW_SECRET_HASH (raw body, before any JSON parsing)
 *   2. re-fetch the charge from the v4 API with FLW_CLIENT_ID / FLW_CLIENT_SECRET (the body is not trusted)
 *   3. for dfox_ references, forward the authoritative result to Onion, which applies the rules and grants Pro
 * Copy server/flutterwave-v4.js into WyBuild as lib/flutterwave-v4.js (import path below).
 * Vercel setting: bodyParser off, so the signature is computed over the exact bytes Flutterwave sent.
 */
import { createFlutterwaveV4, verifyWebhookSignature, missingFlwSettings } from '../lib/flutterwave-v4.js';

export const config = { api: { bodyParser: false } };

const DFOX_REF = /^dfox[-_][A-Za-z0-9-]{8,100}$/;

/** Pure core (testable). Returns { status, body } for the HTTP layer to send. */
export function createFlutterwaveWebhook({ env = process.env, fetchImpl = globalThis.fetch, flw = createFlutterwaveV4(env, fetchImpl) } = {}) {
  return async function handle(rawBody, headers) {
    const missing = missingFlwSettings(env);
    if (missing.length) { console.error('WyBuild Flutterwave webhook not configured:', missing.join(', ')); return { status: 503, body: { message: 'Not configured.' } }; }

    if (!verifyWebhookSignature(rawBody, headers['flutterwave-signature'], env.FLW_SECRET_HASH)) {
      return { status: 401, body: { message: 'Bad signature.' } };
    }

    let event;
    try { event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)); }
    catch { return { status: 400, body: { message: 'Bad JSON.' } }; }

    // Only charge events matter here; everything else is acknowledged so Flutterwave stops retrying it.
    if (event?.type !== 'charge.completed') return { status: 200, body: { ignored: true, reason: 'not_charge' } };
    const chargeId = String(event?.data?.id || '');
    if (!/^chg_/.test(chargeId)) return { status: 200, body: { ignored: true, reason: 'not_v4_charge' } };

    // Authoritative read: decisions use this, never the webhook body.
    let charge;
    try { charge = await flw.getCharge(chargeId); }
    catch (e) {
      console.error('WyBuild could not re-fetch charge', chargeId, e?.message || e);
      return { status: 500, body: { message: 'Verification unavailable; Flutterwave will retry.' } }; // non-2xx => retry
    }

    if (!DFOX_REF.test(charge.reference)) return { status: 200, body: { ignored: true, reason: 'not_dfox' } };

    const dfoxUrl = env.DFOX_PAYMENT_CONFIRM_URL;
    const secret = env.DFOX_WEBHOOK_SHARED_SECRET;
    if (!dfoxUrl || String(secret || '').length < 32) {
      console.error('WyBuild cannot reach Onion: DFOX_PAYMENT_CONFIRM_URL or DFOX_WEBHOOK_SHARED_SECRET missing');
      return { status: 500, body: { message: 'Onion is not configured.' } };
    }

    let r;
    try {
      r = await fetchImpl(dfoxUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-wybuild-webhook-secret': secret },
        body: JSON.stringify({
          source: 'wybuild-flutterwave-v4', action: 'settle',
          id: charge.id, reference: charge.reference, status: charge.status,
          amount: charge.amount, currency: charge.currency, customerEmail: charge.customerEmail,
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      console.error('WyBuild could not reach Onion for', charge.reference, e?.message || e);
      return { status: 500, body: { message: 'Onion unreachable; will retry.' } };
    }
    if (!r.ok) {
      console.error('Onion confirmation failed', charge.reference, r.status);
      return { status: 500, body: { message: 'Onion confirmation failed; will retry.' } };
    }
    const result = await r.json().catch(() => ({}));
    return { status: 200, body: { forwarded: true, granted: !!result.granted, reason: result.reason || null } };
  };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ message: 'Method not allowed.' }); }
  const chunks = [];
  for await (const c of req) chunks.push(Buffer.from(c));
  const out = await createFlutterwaveWebhook()(Buffer.concat(chunks), req.headers);
  return res.status(out.status).json(out.body);
}
