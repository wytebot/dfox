/**
 * Onion billing server: one Vercel function, routed by vercel.json (/api/* -> this file).
 *   POST /api/billing/checkout              app -> creates a dfox-… order + Flutterwave hosted checkout link (NGN or USD cards), returns { checkoutUrl, txRef }
 *   POST /api/billing/wybuild-confirmation  WyBuild -> { action: 'lookup' | 'settle' } for payments on the shared webhook
 *   GET  /api/billing/status                app -> { active, plan, expiresAt, serverTime, usdNgnRate }
 * Contract: BILLING-SERVER.md and the Onion section of WyBuild's FLUTTERWAVE-WEBHOOK-SETUP.md.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { createBilling, BillingError } from '../server/billing.js';

const DEFAULT_ORIGINS = ['https://localhost', 'capacitor://localhost', 'http://localhost'];
const TRANSIENT_AUTH = new Set(['auth/internal-error', 'auth/network-request-failed', 'app/network-error']);

const safeEq = (a, b) => {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
};

function send(res, status, body, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

async function readJson(req, limit = 100_000) {
  let b = req.body;
  if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b !== 'string') {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > limit) throw new BillingError(413, 'Request body is too large.', 'TOO_LARGE');
      chunks.push(Buffer.from(c));
    }
    b = Buffer.concat(chunks).toString('utf8');
  }
  if (!b.trim()) return {};
  try { const v = JSON.parse(b); return v && typeof v === 'object' ? v : {}; }
  catch { throw new BillingError(400, 'Request body is not valid JSON.', 'BAD_JSON'); }
}

function applyCors(req, res, env) {
  const origin = String(req.headers.origin || '');
  if (!origin) return;
  const allowed = [...DEFAULT_ORIGINS, String(env.APP_URL || '').replace(/\/$/, ''), ...String(env.DFOX_ALLOWED_ORIGINS || '').split(',').map((s) => s.trim())].filter(Boolean);
  if (!allowed.includes(origin)) return;
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
}

export function createHandler({ getBilling, verifyIdToken, env = process.env }) {
  async function authenticate(req) {
    const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''));
    if (!m) throw new BillingError(401, 'Please sign in again to continue.', 'NO_TOKEN');
    try {
      const u = await verifyIdToken(m[1]);
      if (!u?.uid) throw new Error('no uid');
      return u;
    } catch (e) {
      const code = String(e?.code || '');
      // A rejected token is a 401 (the app retries once with a fresh one); an outage on our side must not look like one.
      if (code.startsWith('auth/') && !TRANSIENT_AUTH.has(code)) throw new BillingError(401, 'Please sign in again to continue.', 'BAD_TOKEN');
      if (!code) throw new BillingError(401, 'Please sign in again to continue.', 'BAD_TOKEN');
      console.error('Onion token verification unavailable', code);
      throw new BillingError(503, 'Sign-in check is unavailable. Please try again.', 'AUTH_DOWN');
    }
  }

  async function confirmation(req, res) {
    const want = String(env.WYBUILD_WEBHOOK_SHARED_SECRET || '');
    // Misconfiguration answers non-2xx on purpose: WyBuild turns that into a 500 and Flutterwave retries later.
    if (want.length < 32) return send(res, 503, { message: 'Payment confirmation is not configured.' });
    if (!safeEq(req.headers['x-wybuild-webhook-secret'] || '', want)) return send(res, 401, { message: 'Unauthorized.' });
    const body = await readJson(req);
    if (body.source !== 'wybuild-flutterwave-v4') throw new BillingError(400, 'Unknown source.', 'BAD_SOURCE');
    const billing = await getBilling();
    if (body.action === 'lookup') return send(res, 200, await billing.lookup(body.reference));
    if (body.action === 'settle') {
      return send(res, 200, await billing.settle({
        id: body.id, reference: body.reference, status: body.status,
        amount: body.amount, currency: body.currency, customerEmail: body.customerEmail,
      }));
    }
    throw new BillingError(400, 'Unknown action.', 'BAD_ACTION');
  }

  return async function handler(req, res) {
    try {
      const path = new URL(req.url, 'http://localhost').pathname.replace(/^\/api\//, '').replace(/\/$/, '');
      const method = String(req.method || 'GET').toUpperCase();
      const appRoute = path === 'billing/checkout' || path === 'billing/status' || path === 'billing/card/start' || path === 'billing/card/authorize';
      if (appRoute) applyCors(req, res, env);
      if (appRoute && method === 'OPTIONS') { res.statusCode = 204; return res.end(); }

      if (path === 'billing/checkout') {
        if (method !== 'POST') return send(res, 405, { message: 'Method not allowed.' }, { Allow: 'POST, OPTIONS' });
        const user = await authenticate(req);
        const body = await readJson(req);
        // Only the plan and the currency (NGN or USD) are read from the body. The amount is priced on the server; any amount or user id the client sends is ignored.
        return send(res, 200, await (await getBilling()).checkout({ uid: user.uid, email: user.email || '', name: user.name || '', plan: body.plan, currency: body.currency }));
      }
      if (path === 'billing/status') {
        if (method !== 'GET') return send(res, 405, { message: 'Method not allowed.' }, { Allow: 'GET, OPTIONS' });
        const user = await authenticate(req);
        return send(res, 200, await (await getBilling()).status(user.uid));
      }
      if (path === 'billing/card/start') {
        if (method !== 'POST') return send(res, 405, { message: 'Method not allowed.' }, { Allow: 'POST, OPTIONS' });
        const user = await authenticate(req);
        const body = await readJson(req);
        // Card fields go straight to the provider. They are not logged, echoed or stored.
        return send(res, 200, await (await getBilling()).cardStart({
          uid: user.uid, email: user.email || '', name: user.name || '', plan: body.plan, currency: body.currency, card: body.card,
        }));
      }
      if (path === 'billing/card/authorize') {
        if (method !== 'POST') return send(res, 405, { message: 'Method not allowed.' }, { Allow: 'POST, OPTIONS' });
        const user = await authenticate(req);
        const body = await readJson(req);
        return send(res, 200, await (await getBilling()).cardAuthorize({ uid: user.uid, reference: body.reference, type: body.type, value: body.value }));
      }
      if (path === 'billing/wybuild-confirmation') {
        if (method !== 'POST') return send(res, 405, { message: 'Method not allowed.' }, { Allow: 'POST' });
        return await confirmation(req, res);
      }
      return send(res, 404, { message: 'Not found.' });
    } catch (e) {
      if (e instanceof BillingError) return send(res, e.status, { message: e.message, code: e.code });
      console.error('Onion billing error', e);
      return send(res, 500, { message: 'Something went wrong. Please try again.' });
    }
  };
}

/* ------------------------------ production wiring ------------------------------ */

function parseServiceAccount(raw) {
  const text = String(raw || '').trim();
  if (!text) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not set');
  const json = text.startsWith('{') ? text : Buffer.from(text, 'base64').toString('utf8');
  const sa = JSON.parse(json);
  if (typeof sa.private_key === 'string') sa.private_key = sa.private_key.replace(/\\n/g, '\n');
  return sa;
}

async function realDeps() {
  const [{ initializeApp, getApps, cert }, { getAuth }, { getFirestore }, { firestoreStore }, { createFlutterwave }, { createFlutterwaveV4 }] = await Promise.all([
    import('firebase-admin/app'), import('firebase-admin/auth'), import('firebase-admin/firestore'),
    import('../server/stores.js'), import('../server/flutterwave.js'), import('../server/flutterwave-v4.js'),
  ]);
  const sa = parseServiceAccount(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (sa.project_id !== 'dfox-61') console.error(`FIREBASE_SERVICE_ACCOUNT_JSON is for project "${sa.project_id}", but the app signs in with "dfox-61": every ID token will be rejected.`);
  const app = getApps()[0] || initializeApp({ credential: cert(sa), projectId: sa.project_id });
  // Card flow (v4) and the hosted-page checkout (v3, legacy) share one billing object. Card routes need the v4 settings.
  const v3 = createFlutterwave(process.env);
  const v4 = createFlutterwaveV4(process.env);
  const flw = { ...v3, ...v4, configured: v4.configured, verifyByReference: v3.verifyByReference, createCheckout: v3.createCheckout };
  const billing = createBilling({ store: firestoreStore(getFirestore(app)), flw });
  return { getBilling: async () => billing, verifyIdToken: (t) => getAuth(app).verifyIdToken(t) };
}

let cached = null;
export default async function handler(req, res) {
  try {
    cached ||= createHandler(await realDeps());
  } catch (e) {
    cached = null; // retry the setup on the next request instead of caching a broken one
    console.error('Onion billing could not start', e);
    return send(res, 503, { message: 'Billing is not set up on the server yet.' });
  }
  return cached(req, res);
}
