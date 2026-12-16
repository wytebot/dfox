import { randomBytes } from 'node:crypto';

/** Same table as src/billing.ts and BILLING-SERVER.md. Durations are fixed spans, not calendar months. */
export const PLANS = {
  daily: { usd: 0.5, days: 1 },
  weekly: { usd: 1, days: 7 },
  monthly: { usd: 3, days: 30 },
  yearly: { usd: 34, days: 365 },
};
const DAY_MS = 86_400_000;
export const REF_RE = /^dfox[-_][A-Za-z0-9-]{8,100}$/; // accept legacy stored refs; new v4 refs use hyphens only
export const TERMINAL_FAILURES = ['failed', 'cancelled', 'canceled', 'declined', 'expired', 'rejected', 'voided'];

const OPEN_ORDER_MS = 10 * 60_000; // a still-pending checkout for the same plan is reused for this long
const STARTING_MS = 60_000;        // an order still being created blocks a duplicate for this long
const PENDING_WINDOW_MS = 30 * 60_000; // matches the app's 30-minute "waiting for payment" window; the hosted page itself closes after 25 minutes
const RECONCILE_GAP_MS = 5_000;
const APPLIED_REFS_KEPT = 50;
const CHECKOUTS_PER_MINUTE = 6;

export class BillingError extends Error {
  constructor(status, message, code) { super(message); this.name = 'BillingError'; this.status = status; this.code = code; }
}

const luhn = (n) => { let sum = 0; let alt = false; for (let i = n.length - 1; i >= 0; i--) { let d = Number(n[i]); if (alt) { d *= 2; if (d > 9) d -= 9; } sum += d; alt = !alt; } return sum % 10 === 0; };

export const usdNgnRate = (env) => { const n = Number(env.USD_NGN_RATE); return Number.isFinite(n) && n > 0 ? n : 1500; };
export const planAmountNgn = (plan, rate) => Math.round(PLANS[plan].usd * rate);
export const CURRENCIES = ['NGN', 'USD'];
/** The charge amount for a plan: dollar price as is, or the naira equivalent at the server's rate. */
export const planAmount = (plan, currency, rate) => (currency === 'USD' ? PLANS[plan].usd : planAmountNgn(plan, rate));
/** dfox_ + 8 base36 time chars + - + 24 hex = 38 chars: inside Flutterwave's 6-42 limit and WyBuild's dfox_ matcher. */
const newReference = (t) => `dfox-${t.toString(36).padStart(8, '0').slice(-8)}-${randomBytes(12).toString('hex')}`;

/**
 * Billing rules. Pro is only ever written by settle(), which is reached from exactly two places:
 * the WyBuild-forwarded webhook (authoritative charge fetched by WyBuild) and status-time reconciliation
 * (authoritative charge fetched by Onion itself). Nothing the client sends can grant time.
 */
export function createBilling({ store, flw, env = process.env, now = Date.now }) {
  const rate = () => usdNgnRate(env);

  async function checkout({ uid, email, name, plan, currency }) {
    if (typeof plan !== 'string' || !Object.hasOwn(PLANS, plan)) throw new BillingError(400, 'Choose a plan to continue.', 'BAD_PLAN');
    const cur = String(currency || 'NGN').toUpperCase();
    if (!CURRENCIES.includes(cur)) throw new BillingError(400, 'Choose dollars or naira to continue.', 'BAD_CURRENCY');
    if (!email) throw new BillingError(400, 'Your Google account has no email address, which payments need.', 'NO_EMAIL');
    const appUrl = String(env.APP_URL || '').replace(/\/$/, '');
    if (!/^https:\/\//i.test(appUrl) || !flw.configured) throw new BillingError(503, 'Billing is not set up on the server yet.', 'NOT_CONFIGURED');

    const t0 = now();
    if (!(await store.hit(`checkout-${uid}`, CHECKOUTS_PER_MINUTE, 60_000, t0))) throw new BillingError(429, 'Too many attempts. Please wait a minute and try again.', 'RATE');

    const amount = planAmount(plan, cur, rate());
    const reference = newReference(t0);
    const slot = `${uid}_${plan}_${cur}`;

    // One open order per uid+plan+currency: reuse it while it is fresh, pending and at today's price.
    const claim = await store.tx(async (t) => {
      const open = await t.getOpen(slot);
      if (open && t0 - open.createdAt < OPEN_ORDER_MS && open.amount === amount) {
        if (open.checkoutUrl) {
          const o = await t.getOrder(open.reference);
          if (o && o.status === 'pending') return { reuse: { checkoutUrl: open.checkoutUrl, txRef: open.reference } };
        } else if (t0 - open.createdAt < STARTING_MS) {
          return { busy: true };
        }
      }
      t.setOrder(reference, {
        reference, uid, plan, usd: PLANS[plan].usd, rate: rate(), amount, currency: cur, email,
        status: 'pending', providerChargeId: null, checkoutUrl: null, createdAt: t0, lastCheckedAt: 0,
      });
      t.setOpen(slot, { reference, createdAt: t0, amount, checkoutUrl: null });
      return { fresh: true };
    });
    if (claim.reuse) return claim.reuse;
    if (claim.busy) throw new BillingError(429, 'A checkout is already opening. Please wait a moment.', 'BUSY');

    try {
      const link = await flw.createCheckout({
        reference, amount, currency: cur, email, name,
        redirectUrl: `${appUrl}/?billing=return`, meta: { app: 'dfox', plan },
      });
      let ok = false;
      try { ok = new URL(link).protocol === 'https:'; } catch { /* not a URL */ }
      if (!ok) throw new Error('checkout came back without a usable payment page');

      await store.patchOrder(reference, { checkoutUrl: link });
      await store.patchOpen(slot, { checkoutUrl: link });
      return { checkoutUrl: link, txRef: reference };
    } catch (e) {
      console.error('Onion checkout failed', reference, e?.message || e);
      await store.patchOrder(reference, { status: 'failed_to_start', failedAt: now() }).catch(() => {});
      await store.releaseOpen(slot, reference).catch(() => {});
      throw new BillingError(502, 'Could not start the payment. Please try again in a moment.', 'PROVIDER');
    }
  }


  /* ------------------------------ card flow (Flutterwave v4) ------------------------------ */

  /** Card fields are checked here and then only passed to the provider. They are never written to the store or logs. */
  function cleanCard(c) {
    const bad = (m) => { throw new BillingError(400, m, 'BAD_CARD'); };
    const number = String(c?.number ?? '').replace(/[\s-]/g, '');
    if (!/^\d{12,19}$/.test(number) || !luhn(number)) bad('Check the card number and try again.');
    const month = String(c?.expiry_month ?? '').trim();
    if (!/^(0?[1-9]|1[0-2])$/.test(month)) bad('Check the expiry month.');
    let year = String(c?.expiry_year ?? '').trim();
    if (/^\d{2}$/.test(year)) year = `20${year}`;
    if (!/^\d{4}$/.test(year)) bad('Check the expiry year.');
    const now0 = new Date(now());
    if (Number(year) < now0.getUTCFullYear() || (Number(year) === now0.getUTCFullYear() && Number(month) < now0.getUTCMonth() + 1)) bad('This card has expired.');
    const cvv = String(c?.cvv ?? '').trim();
    if (!/^\d{3,4}$/.test(cvv)) bad('Check the security code (CVV).');
    return { number, month: month.padStart(2, '0'), year, cvv };
  }

  /** Map the provider's charge state to what the app should show next. */
  function stepFor(charge) {
    const na = charge.nextAction?.type;
    if (na === 'requires_pin') return { step: 'pin' };
    if (na === 'requires_otp') return { step: 'otp' };
    if (na === 'redirect_url' && /^https:\/\//i.test(charge.nextAction.url)) return { step: 'redirect', url: charge.nextAction.url };
    return { step: 'pending' };
  }

  /** Apply the charge's state: settle if final, otherwise say which step the payer is on. */
  async function afterCharge(reference, charge) {
    const st = String(charge.status || '').toLowerCase();
    if (st === 'succeeded' || TERMINAL_FAILURES.includes(st)) {
      const r = await settle({ id: charge.id, reference, status: st, amount: charge.amount, currency: charge.currency, customerEmail: charge.customerEmail });
      if (r.granted || r.duplicate) return { reference, step: 'paid', expiresAt: r.expiresAt ?? null };
      return { reference, step: 'failed', message: 'The payment did not go through. Try again or use another card.' };
    }
    return { reference, ...stepFor(charge) };
  }

  async function cardStart({ uid, email, name, plan, currency, card }) {
    if (typeof plan !== 'string' || !Object.hasOwn(PLANS, plan)) throw new BillingError(400, 'Choose a plan to continue.', 'BAD_PLAN');
    const cur = String(currency || 'NGN').toUpperCase();
    if (!CURRENCIES.includes(cur)) throw new BillingError(400, 'Choose dollars or naira to continue.', 'BAD_CURRENCY');
    if (!email) throw new BillingError(400, 'Your Google account has no email address, which payments need.', 'NO_EMAIL');
    const appUrl = String(env.APP_URL || '').replace(/\/$/, '');
    if (!/^https:\/\//i.test(appUrl) || !flw.configured) throw new BillingError(503, 'Billing is not set up on the server yet.', 'NOT_CONFIGURED');
    const c = cleanCard(card); // validation happens before any money moves

    const t0 = now();
    if (!(await store.hit(`card-${uid}`, CHECKOUTS_PER_MINUTE, 60_000, t0))) throw new BillingError(429, 'Too many attempts. Please wait a minute and try again.', 'RATE');

    const amount = planAmount(plan, cur, rate());
    const reference = newReference(t0);
    const slot = `${uid}_${plan}_${cur}_card`;
    const claim = await store.tx(async (t) => {
      const open = await t.getOpen(slot);
      if (open && t0 - open.createdAt < STARTING_MS) return { busy: true };
      t.setOrder(reference, {
        reference, uid, plan, usd: PLANS[plan].usd, rate: rate(), amount, currency: cur, email, method: 'card',
        status: 'pending', providerChargeId: null, checkoutUrl: null, createdAt: t0, lastCheckedAt: 0,
      });
      t.setOpen(slot, { reference, createdAt: t0, amount, checkoutUrl: null });
      return { fresh: true };
    });
    if (claim.busy) throw new BillingError(429, 'A payment is already being started. Please wait a moment.', 'BUSY');

    let charge;
    let providerStep = 'customer creation';
    try {
      let customerId = await store.getCustomerId(uid, email);
      if (!customerId) {
        customerId = flw.getOrCreateCustomer
          ? await flw.getOrCreateCustomer({ email, name })
          : await flw.createCustomer({ email, name, reference });
        await store.setCustomerId(uid, customerId, email);
      }
      providerStep = 'card tokenization';
      const paymentMethodId = await flw.createCardPaymentMethod({ card: c, customerId, reference });
      providerStep = 'charge creation';
      charge = await flw.createCharge({
        customerId, paymentMethodId, amount, currency: cur, reference,
        redirectUrl: `${appUrl}/?billing=return`, meta: { app: 'dfox', plan },
      });
      if (!charge?.id) throw new Error('charge came back without an id');
    } catch (e) {
      // Log the provider's message only. Never the card.
      console.error('Onion card start failed', reference, providerStep, e?.status || '', e?.code || '', e?.message || e);
      await store.patchOrder(reference, { status: 'failed_to_start', failedAt: now() }).catch(() => {});
      await store.releaseOpen(slot, reference).catch(() => {});
      const declined = e?.status >= 400 && e?.status < 500;
      // Show the provider's reason (for example an expiry or currency problem) so the payer knows what to fix.
      // Long digit runs are removed in case a provider message echoes card data.
      const reason = String(e?.message || '').replace(/\d{12,}/g, '').replace(/\s+/g, ' ').trim().slice(0, 160);
      const base = 'Flutterwave could not complete this card payment.';
      throw new BillingError(declined ? 400 : 502,
        declined ? (reason ? `${base} ${reason} (during ${providerStep}). Check the details or try another card.` : `${base} Conflict during ${providerStep}. Please wait briefly and try again.`)
                 : 'Could not start the payment. Please try again in a moment.',
        declined ? 'CARD_REJECTED' : 'PROVIDER');
    }
    await store.patchOrder(reference, { providerChargeId: charge.id, chargeStatus: charge.status });
    return afterCharge(reference, charge);
  }

  async function cardAuthorize({ uid, reference, type, value }) {
    const ref = String(reference || '').trim();
    if (!REF_RE.test(ref)) throw new BillingError(400, 'Invalid reference.', 'BAD_REFERENCE');
    const order = await store.getOrder(ref);
    if (!order || order.uid !== uid || order.method !== 'card') throw new BillingError(404, 'Payment not found.', 'NOT_FOUND');
    if (order.status !== 'pending') throw new BillingError(409, 'This payment is already finished.', 'FINISHED');
    if (!order.providerChargeId) throw new BillingError(409, 'This payment has not started yet.', 'NOT_STARTED');
    const v = String(value ?? '').trim();
    if (type === 'pin' && !/^\d{4}$/.test(v)) throw new BillingError(400, 'Enter your 4-digit card PIN.', 'BAD_PIN');
    if (type === 'otp' && !/^\d{4,8}$/.test(v)) throw new BillingError(400, 'Enter the code you were sent.', 'BAD_OTP');
    if (type !== 'pin' && type !== 'otp') throw new BillingError(400, 'Unknown step.', 'BAD_STEP');

    let charge;
    try { charge = await flw.authorizeCharge(order.providerChargeId, { type, value: v }); }
    catch (e) {
      console.error('Onion authorize failed', ref, type, e?.status || '', e?.message || e);
      if (e?.status >= 500) throw new BillingError(502, 'Could not confirm that just now. Please try again.', 'PROVIDER');
      throw new BillingError(400, type === 'pin' ? 'That PIN was not accepted. Check it and try again.' : 'That code was not accepted. Check it and try again.', 'AUTH_REJECTED');
    }
    if (charge.reference && charge.reference !== ref) throw new BillingError(409, 'Payment mismatch. Please contact support.', 'MISMATCH');
    return afterCharge(ref, charge);
  }

  /** Why a succeeded charge may NOT extend Pro for this order, or null when everything lines up. */
  function mismatch(order, c) {
    if (!Object.hasOwn(PLANS, order.plan)) return 'unknown_plan';
    if (!CURRENCIES.includes(order.currency) || String(c.currency || '').toUpperCase() !== order.currency) return 'currency_mismatch';
    const expected = Number(order.amount ?? order.amountNgn); // amountNgn: orders written before dollar cards were added
    if (!Number.isFinite(Number(c.amount)) || !Number.isFinite(expected) || Math.abs(Number(c.amount) - expected) > 0.005) return 'amount_mismatch';
    if (!c.id) return 'missing_charge_id';
    if (order.providerChargeId && order.providerChargeId !== String(c.id)) return 'charge_id_mismatch';
    const sent = String(c.customerEmail || '').trim().toLowerCase();
    if (sent && order.email && sent !== String(order.email).trim().toLowerCase()) return 'customer_mismatch';
    return null;
  }

  /** Apply one authoritative charge result. Atomic and idempotent: the same reference can never extend Pro twice. */
  async function settle(input) {
    const reference = String(input?.reference || '').trim();
    if (!REF_RE.test(reference)) throw new BillingError(400, 'Invalid reference.', 'BAD_REFERENCE');
    const raw = String(input.status || '').toLowerCase();
    const st = raw === 'successful' ? 'succeeded' : raw; // v3 says "successful", v4 (WyBuild) says "succeeded"
    const succeeded = st === 'succeeded';
    if (!succeeded && !TERMINAL_FAILURES.includes(st)) return { ok: true, granted: false, ignored: true, reason: 'not_final' };

    const t0 = now();
    return store.tx(async (t) => {
      const order = await t.getOrder(reference);
      if (!order) {
        console.error('Onion settle: unknown reference', reference, st);
        return { ok: true, granted: false, reason: 'unknown_reference' };
      }
      if (order.status === 'paid') return { ok: true, granted: false, duplicate: true, expiresAt: order.grantedUntil || null };

      if (!succeeded) {
        // Only ever rejects an order; it never touches an entitlement.
        if (order.status === 'pending') t.patchOrder(reference, { status: 'rejected', providerStatus: st, settledAt: t0 });
        return { ok: true, granted: false, reason: `payment_${st}` };
      }

      const ent = await t.getEnt(order.uid);
      const bad = mismatch(order, input);
      if (bad) {
        console.error('Onion settle: paid charge does not match its order, needs manual review', reference, bad);
        t.patchOrder(reference, { status: 'needs_review', reviewReason: bad, providerStatus: st, reviewedAt: t0 });
        return { ok: true, granted: false, reason: bad };
      }
      if (Array.isArray(ent?.appliedRefs) && ent.appliedRefs.includes(reference)) {
        t.patchOrder(reference, { status: 'paid', providerChargeId: String(input.id), paidAt: t0 });
        return { ok: true, granted: false, duplicate: true, expiresAt: Number(ent.expiresAt) || null };
      }

      const current = Number(ent?.expiresAt) || 0;
      const expiresAt = Math.max(t0, current) + PLANS[order.plan].days * DAY_MS; // extending stacks on remaining time
      t.setEnt(order.uid, {
        plan: order.plan, expiresAt, updatedAt: t0, lastReference: reference,
        appliedRefs: [...(Array.isArray(ent?.appliedRefs) ? ent.appliedRefs : []), reference].slice(-APPLIED_REFS_KEPT),
      });
      t.patchOrder(reference, { status: 'paid', providerChargeId: String(input.id), providerStatus: st, paidAt: t0, grantedUntil: expiresAt });
      return { ok: true, granted: true, expiresAt };
    });
  }

  async function lookup(reference) {
    const ref = String(reference || '').trim();
    if (!REF_RE.test(ref)) throw new BillingError(400, 'Invalid reference.', 'BAD_REFERENCE');
    const order = await store.getOrder(ref);
    return { providerChargeId: order?.providerChargeId || null };
  }

  /**
   * The paid check. The payer returns from the hosted page (or a webhook is missed), so each recent pending order is
   * re-read straight from Flutterwave by its reference. Only a successful result is applied here: a failed attempt can
   * still be retried on the same payment page, so it must not close the order.
   */
  async function reconcile(uid) {
    if (!flw.configured) return;
    const t0 = now();
    for (const o of await store.listPendingOrders(uid, 5)) {
      const viaCharge = !!o.providerChargeId;
      if (!viaCharge && !o.checkoutUrl) continue;
      if (t0 - o.createdAt > PENDING_WINDOW_MS || t0 - (o.lastCheckedAt || 0) < RECONCILE_GAP_MS) continue;
      await store.patchOrder(o.reference, { lastCheckedAt: t0 });
      // Card orders: re-read the charge by its chg_ id. Hosted orders (legacy): by reference.
      const c = viaCharge ? await flw.getCharge(o.providerChargeId) : await flw.verifyByReference(o.reference);
      if (!c) continue;
      if (c.reference !== o.reference) { console.error('Onion reconcile: transaction/reference mismatch', o.reference); continue; }
      if (!['successful', 'succeeded'].includes(String(c.status).toLowerCase())) continue;
      await settle({ id: c.id, reference: c.reference, status: c.status, amount: Number(c.amount), currency: c.currency, customerEmail: c.customerEmail || '' });
    }
  }

  async function status(uid) {
    await reconcile(uid).catch((e) => console.error('Onion reconcile failed', e?.message || e));
    const ent = await store.getEnt(uid);
    const t0 = now();
    const expiresAt = Number(ent?.expiresAt) || 0;
    return {
      active: expiresAt > t0, // computed on every call, never a stored boolean
      plan: ent?.plan || null,
      expiresAt,
      serverTime: t0,
      usdNgnRate: rate(),
    };
  }

  return { checkout, cardStart, cardAuthorize, settle, lookup, status, reconcile };
}
