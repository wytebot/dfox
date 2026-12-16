/**
 * Minimal Flutterwave client for Onion: hosted checkout link + lookup by reference.
 *
 * Flutterwave's hosted checkout page exists on the v3 API (POST /v3/payments, secret key). The payer enters the card
 * and does the PIN / OTP / 3-D Secure step on Flutterwave's own page, so Onion never sees card or PIN data. It takes
 * dollar and naira cards. Nothing here decides that a payment succeeded: callers read the authoritative transaction
 * from verifyByReference().
 */
export class ProviderError extends Error {
  constructor(status, message) { super(message); this.name = 'ProviderError'; this.status = status; }
}

const TIMEOUT_MS = 15_000;

export function createFlutterwave(env = process.env, fetchImpl = globalThis.fetch) {
  const base = () => String(env.FLW_V3_BASE_URL || 'https://api.flutterwave.com/v3').replace(/\/$/, '');

  async function call(path, { method = 'GET', body } = {}) {
    const r = await fetchImpl(`${base()}${path}`, {
      method,
      headers: { Authorization: `Bearer ${env.FLW_SECRET_KEY}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new ProviderError(r.status, d?.message || `Flutterwave error (${r.status})`);
    return d;
  }

  return {
    get configured() { return !!env.FLW_SECRET_KEY; },

    /** Returns the https link of the hosted payment page. Card only; currency is NGN or USD. */
    async createCheckout({ reference, amount, currency, email, name, redirectUrl, meta, sessionMinutes = 25 }) {
      const d = await call('/payments', {
        method: 'POST',
        body: {
          tx_ref: reference, amount, currency, redirect_url: redirectUrl,
          payment_options: 'card',
          customer: { email, name: name || undefined },
          customizations: { title: 'Onion Pro' },
          configuration: { session_duration: sessionMinutes, max_retry_attempt: 5 },
          meta,
        },
      });
      const link = d?.data?.link;
      if (!link) throw new ProviderError(502, 'Flutterwave did not return a payment link');
      return String(link);
    },

    /** The transaction recorded for our reference, or null when the payer has not tried to pay yet. */
    async verifyByReference(reference) {
      let d;
      try { d = await call(`/transactions/verify_by_reference?tx_ref=${encodeURIComponent(reference)}`); }
      catch (e) {
        if (e instanceof ProviderError && (e.status === 404 || (e.status === 400 && /no transaction/i.test(e.message)))) return null;
        throw e;
      }
      const t = d?.data;
      if (!t) return null;
      return { id: t.id != null ? String(t.id) : '', reference: String(t.tx_ref || ''), status: String(t.status || ''), amount: Number(t.amount), currency: String(t.currency || '') };
    },
  };
}
