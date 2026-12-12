# DFox Pro billing – server contract

The app never grants Pro by itself. It asks the server, which must hold the entitlement
(e.g. Firestore `entitlements/{uid}` written ONLY by your webhook, rules: client read-only/none).

## Plans (USD → NGN at one server-side rate)
| plan | USD | duration |
|---|---|---|
| daily | 0.50 | 24 h |
| weekly | 1 | 7 d |
| monthly | 3 | 30 d |
| yearly | 34 | 365 d |

`ngn = round(usd * USD_NGN_RATE)`. Charge exactly this amount and return the same rate in `/status`
so the "≈ ₦" shown in the app matches the charge. Client fallback rate: `VITE_USD_NGN_RATE` (default 1500).

## Endpoints (Authorization: Bearer <Firebase ID token>, verify with Admin SDK)
- `POST /api/billing/checkout` `{plan, currency:'NGN'}` → `{checkoutUrl}`. Create a Flutterwave payment with a
  unique `tx_ref` stored against `uid`+`plan`+`amountNgn`.
- Flutterwave webhook: verify signature header, then re-verify the transaction by id with the Flutterwave API
  (status successful, currency NGN, amount >= expected, tx_ref known, not already processed).
  Then set `expiresAt = max(now, currentExpiresAt) + plan duration` (extending stacks).
- `GET /api/billing/status` → `{active, plan, expiresAt (ms), serverTime (ms), usdNgnRate}`.
  `active` must be computed as `expiresAt > Date.now()`; never return a stale boolean.

## Client behaviour
- Pro is on only while `expiresAt` (server-clock-corrected, rollback-guarded) is in the future; it locks at the
  exact expiry without a reload and shows "Your Pro period has ended".
- Status is re-checked at sign-in, on app focus/resume, and before every mix/stems export.
- Offline: a cached grant is honoured only until its expiry.
- Exports are produced on-device, so a determined user can patch the client; the server check is what protects
  anything you serve remotely.

## Account deletion (required by Google Play)
- `POST /api/account/delete` (Authorization: Bearer <Firebase ID token>, verify with Admin SDK) → `200`.
  Delete `entitlements/{uid}` and any other per-user records. Keep only payment/tax records you are legally required to
  keep (transaction ref, amount, date), detached from the profile where possible, and delete them when that period ends.
- The app calls this before deleting the Firebase user. 404/405 are tolerated (endpoint not deployed yet); any other
  failure aborts the deletion so no data is orphaned. Deploy this endpoint before publishing.

## Hardened payment flow (client side, Dec 2026)
What the app now does, and what the server must provide for it to work.

**Checkout** (`POST /api/billing/checkout`, body `{plan, currency:'NGN'}`)
- Respond `200 {checkoutUrl, txRef}`. `checkoutUrl` must be https. `txRef` is optional but recommended (the app stores it with the pending order).
- On errors respond with a JSON `{message}` (shown to the payer, max 200 chars). `401` = bad/expired ID token (the app retries once with a fresh token), `429` = rate limited.
- The amount comes from the plan on the SERVER (`round(usd * USD_NGN_RATE)`), never from the request. Ignore any amount, currency or user id sent by the client; take the uid from the verified ID token.
- Make orders idempotent: one open order per `uid+plan` for a few minutes, and a unique `tx_ref` per order.
- Set the redirect URL to the app origin, with `?billing=return` (the provider may add `status`, `tx_ref`, `transaction_id`, `charge_id`). The app only uses these to start checking, `status=cancelled|failed` just stops the wait. They never grant Pro.

**Unlock** (`GET /api/billing/status`)
- After returning from payment the app polls this for up to 2 minutes (1.5 s growing to 8 s), then keeps checking on focus for 30 minutes.
- Pro unlocks in the app only when the SERVER reports `active:true` with an `expiresAt` later than before the purchase. A cached or stale answer cannot unlock it.
- Return `5xx` only for real server trouble. A signed-in user without an entitlement gets `200 {active:false}`.
- Status calls are de-duplicated and have a 12 s timeout; one retry on 5xx/network error, one on 401.

**Webhook / verification (must exist before release)**
- Verify the Flutterwave webhook signature using the secret hash from your dashboard, per the current v4 webhook docs. Reject on mismatch. Never trust the body alone.
- Re-fetch the charge from the Flutterwave v4 API (OAuth bearer token from your client id/secret) and require: status successful, currency NGN, amount >= expected, `tx_ref` known and bound to that uid+plan, not already processed (store processed ids in a transaction so a replayed webhook cannot extend twice).
- Grant by writing `expiresAt = max(now, currentExpiresAt) + plan duration` to `entitlements/{uid}` from the server only; Firestore rules must deny client writes.
- Also run the same verification from `/status` or a small reconcile job when an order is pending, so a missed webhook cannot leave a paid user locked.

**Server:** checkout, WyBuild confirmation and status are implemented in `api/index.js` + `server/` (setup: `DFOX-BILLING-SERVER-SETUP.md`). Still not built: `POST /api/account/delete`.
