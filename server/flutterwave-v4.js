/**
 * Flutterwave v4 client: OAuth, card payments (customer -> payment method -> charge -> PIN / OTP / redirect),
 * charge re-fetch, and webhook signature check.
 *
 * Env (never VITE_*):
 *   FLW_CLIENT_ID, FLW_CLIENT_SECRET   v4 OAuth credentials (Settings > API Keys > "Switch to v4 live API keys")
 *   FLW_SECRET_HASH                    the secret hash entered under Settings > Webhooks (32+ chars)
 *   FLW_ENCRYPTION_KEY                 v4 encryption key, base64 (decodes to 32 bytes). Card and PIN fields are encrypted with it.
 *   FLW_V4_BASE_URL                    sandbox: https://developersandbox-api.flutterwave.com
 *                                      live:    https://f4bexperience.flutterwave.com   (no default; set explicitly)
 *   FLW_TOKEN_URL                      optional; defaults to Flutterwave's identity endpoint
 *
 * Card data is encrypted here, on Onion's server, and never stored or logged. It is still PCI scope for the server.
 */
import { createCipheriv, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export class FlwError extends Error {
  constructor(status, message, code = '') { super(message); this.name = 'FlwError'; this.status = status; this.code = code; }
}

/** Flutterwave v4 requires a fresh, ASCII-alphanumeric idempotency key (12–255 chars) per POST. */
function idempotencyKey() { return randomBytes(16).toString('hex'); }

const DEFAULT_TOKEN_URL = 'https://idp.flutterwave.com/realms/flutterwave/protocol/openid-connect/token';
const TIMEOUT_MS = 15_000;
const TOKEN_EARLY_MS = 60_000;
const NONCE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** Settings the v4 client needs that are missing. */
export function missingFlwSettings(env = process.env) {
  const missing = ['FLW_CLIENT_ID', 'FLW_CLIENT_SECRET', 'FLW_V4_BASE_URL'].filter((k) => !env[k]);
  if (String(env.FLW_SECRET_HASH || '').length < 32) missing.push('FLW_SECRET_HASH (32+ chars)');
  return missing;
}

/** v4 webhook check: flutterwave-signature = base64(HMAC-SHA256(rawBody, secretHash)), constant time. v3 verif-hash is not accepted. */
export function verifyWebhookSignature(rawBody, signature, secretHash) {
  if (!signature || !secretHash) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expected = createHmac('sha256', String(secretHash)).update(body).digest();
  const given = Buffer.from(String(signature), 'base64');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** A 12-character nonce, used as the AES-GCM IV for every field of one request. */
export function makeNonce() {
  return Array.from(randomBytes(12), (b) => NONCE_CHARS[b % NONCE_CHARS.length]).join('');
}

/** AES-256-GCM of one field: base64(ciphertext || 16-byte tag). */
export function encryptField(plain, keyBytes, nonce) {
  const c = createCipheriv('aes-256-gcm', keyBytes, Buffer.from(nonce, 'utf8'));
  const enc = Buffer.concat([c.update(String(plain), 'utf8'), c.final(), c.getAuthTag()]);
  return enc.toString('base64');
}

function normalizeCharge(c, fallbackId = '') {
  const na = c?.next_action || null;
  const nextType = String(na?.type || '');
  return {
    id: String(c?.id || fallbackId),
    reference: String(c?.reference || c?.tx_ref || ''),
    status: String(c?.status || '').toLowerCase(),
    amount: Number(c?.amount),
    currency: String(c?.currency || '').toUpperCase(),
    customerEmail: String(c?.customer?.email || c?.customer_email || ''),
    // requires_pin | requires_otp | redirect_url | (none). Field names follow Flutterwave's charge docs.
    nextAction: nextType ? { type: nextType, url: String(na?.redirect_url?.url || '') } : null,
  };
}

export function createFlutterwaveV4(env = process.env, fetchImpl = globalThis.fetch) {
  let token = null;

  const base = () => String(env.FLW_V4_BASE_URL || '').replace(/\/$/, '');
  const encKey = () => {
    const k = Buffer.from(String(env.FLW_ENCRYPTION_KEY || ''), 'base64');
    if (k.length !== 32) throw new FlwError(503, 'FLW_ENCRYPTION_KEY is missing or is not a base64 32-byte key');
    return k;
  };

  async function accessToken() {
    if (token && Date.now() < token.expiresAt - TOKEN_EARLY_MS) return token.value;
    const r = await fetchImpl(env.FLW_TOKEN_URL || DEFAULT_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: env.FLW_CLIENT_ID || '', client_secret: env.FLW_CLIENT_SECRET || '' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.access_token) throw new FlwError(r.status || 502, 'Flutterwave rejected the API credentials');
    const ttl = Number(d.expires_in) > 0 ? Number(d.expires_in) * 1000 : 10 * 60_000;
    token = { value: d.access_token, expiresAt: Date.now() + ttl };
    return token.value;
  }

  async function call(path, { method = 'GET', body, idempotencyKey } = {}) {
    if (!base()) throw new FlwError(503, 'FLW_V4_BASE_URL is not set');
    const headers = { Authorization: `Bearer ${await accessToken()}`, Accept: 'application/json', 'X-Trace-Id': randomUUID() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['X-Idempotency-Key'] = idempotencyKey;
    const r = await fetchImpl(`${base()}${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) {
      const message = d?.error?.message || d?.message || d?.error?.detail || `Flutterwave error (${r.status})`;
      const code = d?.error?.code || d?.code || '';
      throw new FlwError(r.status, String(message).slice(0, 240), String(code).slice(0, 80));
    }
    return d?.data ?? d;
  }

  return {
    get configured() { return !!(env.FLW_CLIENT_ID && env.FLW_CLIENT_SECRET && env.FLW_V4_BASE_URL && env.FLW_ENCRYPTION_KEY); },

    /** Find an existing Flutterwave customer by email (v4 search endpoint). */
    async findCustomerByEmail(email) {
      const d = await call('/customers/search?page=1&size=10', {
        method: 'POST', body: { email: String(email || '').trim().toLowerCase() },
      });
      const rows = Array.isArray(d) ? d : (Array.isArray(d?.data) ? d.data : []);
      const normalized = String(email || '').trim().toLowerCase();
      const match = rows.find((row) => String(row?.email || '').trim().toLowerCase() === normalized && row?.id);
      return match ? String(match.id) : null;
    },

    /** Reuse a customer by email; tolerate a concurrent create by searching again after 409. */
    async getOrCreateCustomer({ email, name }) {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      if (!normalizedEmail) throw new FlwError(400, 'Customer email is required');
      const existing = await this.findCustomerByEmail(normalizedEmail);
      if (existing) return existing;
      const parts = String(name || '').trim().split(/\s+/);
      try {
        const d = await call('/customers', {
          method: 'POST', idempotencyKey: idempotencyKey(),
          body: { email: normalizedEmail, name: { first: parts[0] || 'Onion', last: parts.slice(1).join(' ') || 'Customer' } },
        });
        if (!d?.id) throw new FlwError(502, 'Flutterwave did not return a customer id');
        return String(d.id);
      } catch (error) {
        if (error?.status !== 409) throw error;
        const raced = await this.findCustomerByEmail(normalizedEmail).catch(() => null);
        if (raced) return raced;
        throw error;
      }
    },

    /** Backwards-compatible create method for callers that explicitly need creation. */
    async createCustomer({ email, name }) {
      const parts = String(name || '').trim().split(/\s+/);
      const d = await call('/customers', {
        method: 'POST', idempotencyKey: idempotencyKey(),
        body: { email: String(email || '').trim().toLowerCase(), name: { first: parts[0] || 'Onion', last: parts.slice(1).join(' ') || 'Customer' } },
      });
      if (!d?.id) throw new FlwError(502, 'Flutterwave did not return a customer id');
      return String(d.id);
    },

    /** Card payment method from plaintext fields, encrypted per field here. The plaintext is not kept. */
    async createCardPaymentMethod({ card, customerId, reference }) {
      const k = encKey();
      const nonce = makeNonce();
      const d = await call('/payment-methods', {
        method: 'POST', idempotencyKey: idempotencyKey(),
        body: {
          type: 'card',
          ...(customerId ? { customer_id: String(customerId) } : {}),
          card: {
            nonce,
            encrypted_card_number: encryptField(card.number, k, nonce),
            encrypted_expiry_month: encryptField(card.month, k, nonce),
            encrypted_expiry_year: encryptField(String(card.year).slice(-2), k, nonce), // Flutterwave v4 expects a 2-digit year (e.g. 32 for 2032)
            encrypted_cvv: encryptField(card.cvv, k, nonce),
          },
        },
      });
      if (!d?.id) throw new FlwError(502, 'Flutterwave did not return a payment method id');
      return String(d.id);
    },

    async createCharge({ customerId, paymentMethodId, amount, currency, reference, redirectUrl, meta }) {
      const d = await call('/charges', {
        method: 'POST', idempotencyKey: idempotencyKey(),
        body: { customer_id: customerId, payment_method_id: paymentMethodId, amount, currency, reference, redirect_url: redirectUrl, meta },
      });
      return normalizeCharge(d);
    },

    /** Answer the PIN or OTP the payer typed. The PIN is encrypted here; the OTP is sent as typed. */
    async authorizeCharge(chargeId, { type, value }) {
      if (!/^chg_[A-Za-z0-9_-]+$/.test(String(chargeId || ''))) throw new FlwError(400, 'not a v4 charge id');
      let authorization;
      if (type === 'pin') {
        const nonce = makeNonce();
        authorization = { type: 'pin', pin: { nonce, encrypted_pin: encryptField(value, encKey(), nonce) } };
      } else if (type === 'otp') {
        authorization = { type: 'otp', otp: { code: String(value) } };
      } else throw new FlwError(400, 'unknown authorization type');
      const d = await call(`/charges/${encodeURIComponent(chargeId)}`, { method: 'PUT', body: { authorization } });
      return normalizeCharge(d, chargeId);
    },

    /** Authoritative re-read of a charge by its chg_ id. Decisions use this, never a webhook body. */
    async getCharge(chargeId) {
      if (!/^chg_[A-Za-z0-9_-]+$/.test(String(chargeId || ''))) throw new FlwError(400, 'not a v4 charge id');
      return normalizeCharge(await call(`/charges/${encodeURIComponent(chargeId)}`), chargeId);
    },
  };
}
