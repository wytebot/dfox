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
