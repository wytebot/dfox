# DFox billing server

Receiving side of the shared Flutterwave webhook. WyBuild stays the only webhook registered in Flutterwave; it verifies each `dfox-…` charge with Flutterwave and forwards the result here.

```
api/index.js           one Vercel function, routed by vercel.json (/api/* -> api/index.js)
server/billing.js      plans, checkout, settle, lookup, status, reconcile (all the rules)
server/flutterwave.js  Flutterwave v3 client (hosted checkout link, transaction lookup by reference)
server/stores.js       Firestore adapter + in-memory twin for tests
firestore.rules        deny all client access
tests/test-billing-server.mjs, tests/fake-firestore.mjs
```

## Endpoints

| Route | Caller | Auth | Result |
|---|---|---|---|
| `POST /api/billing/checkout` `{plan}` | app | Firebase ID token | `{checkoutUrl, txRef}` |
| `GET /api/billing/status` | app | Firebase ID token | `{active, plan, expiresAt, serverTime, usdNgnRate}` |
| `POST /api/billing/wybuild-confirmation` | WyBuild | `X-WyBuild-Webhook-Secret` | `lookup` -> `{providerChargeId}`; `settle` -> `{ok, granted, expiresAt?}` |

- The body is `{plan, currency}` with currency `NGN` (default) or `USD`. USD charges the plan price (0.5 / 1 / 3 / 34); NGN charges `round(usd * USD_NGN_RATE)`. Any amount or user id in the body is ignored; the uid comes from the verified token.
- Checkout creates the order first, then a Flutterwave hosted checkout link (card only, 25-minute session). The payer enters the card and does the PIN / OTP / 3-D Secure step on Flutterwave's page, so DFox never handles card data. They return to `APP_URL/?billing=return`. Hosted checkout has no `chg_…` id, so WyBuild's `lookup` answers `null`; the confirmation path is the status check below.
- An open order for the same uid + plan is reused for 10 minutes (no second charge). Six checkouts per user per minute, then 429.
- `settle` runs in one Firestore transaction. It requires the reference to match an order, the exact amount in the order's currency (NGN or USD), and (when a customer email is sent) the same email. Both `successful` (v3) and `succeeded` (v4) count as paid. Then `expiresAt = max(now, current expiresAt) + plan days`. A replayed or concurrent delivery cannot extend twice.
- A paid charge that does not match its order is not granted: the order is marked `needs_review`, the server logs the reference, and it answers 200 (a retry would fail the same way). Search the Vercel logs for `needs manual review`.
- Terminal failures only mark a pending order `rejected`. They never grant and never undo a paid order.
- `status` re-reads any pending order from the last 30 minutes from Flutterwave by reference (at most every 5 s per order) and settles it through the same function. This is how a hosted-checkout payment is confirmed. Only a successful result is applied, so a failed attempt can be retried on the same page.
- Misconfiguration answers 503, which WyBuild turns into a retryable 500. Provider errors in checkout return a generic message; details go to the logs only.

## Deploy

DFox's Vercel project (see `.env.example`):

- `FIREBASE_SERVICE_ACCOUNT_JSON` must be a service account of project **dfox-61**; any other project makes every ID token fail
- `FLW_SECRET_KEY` (v3 secret key; USD collection must be enabled on the Flutterwave account for dollar cards)
- `APP_URL` (https origin of this deployment)
- `WYBUILD_WEBHOOK_SHARED_SECRET` (32+ chars)
- `USD_NGN_RATE` (optional, default 1500)

WyBuild's Vercel project:

- `DFOX_PAYMENT_CONFIRM_URL=https://YOUR-DFOX-DOMAIN/api/billing/wybuild-confirmation`
- `DFOX_WEBHOOK_SHARED_SECRET=` the exact same secret

Then `npm install`, deploy `firestore.rules` (`firebase deploy --only firestore:rules --project dfox-61`), redeploy both projects.

Firestore collections (server only): `entitlements/{uid}`, `billingOrders/{reference}`, `billingOpen/{uid_plan}`, `billingCustomers/{uid}`, `billingLimits/{key}`. Billing queries use equality filters only, so no composite index is needed.

## Test

`npm run test:billing` runs 17 checks twice (in-memory store, then the Firestore adapter on a fake that enforces "reads before writes"). It needs no network.

Live sandbox pass before release: pay the daily plan once, then confirm (1) WyBuild's log shows no `DFox confirmation failed`, (2) `billingOrders/{ref}` is `paid` with `grantedUntil`, (3) the app unlocks, (4) re-sending the webhook from the Flutterwave dashboard does not move `expiresAt`.

## Not verified here

- Nothing ran against real Firestore or Flutterwave (no network in the build environment). The `POST /v3/payments` body follows Flutterwave's current docs; `GET /v3/transactions/verify_by_reference` and its "no transaction found" answer follow them as I know them. The sandbox payment above is the proof, in both NGN and USD.
- Dollar cards need USD collection enabled on the Flutterwave account, and Flutterwave must accept a $0.50 charge (the daily plan). If either is refused, checkout returns 502 and the log shows the provider message.
- Flutterwave allows one webhook URL per account and WyBuild owns it, and WyBuild verifies v4 `chg_…` charges only. Hosted-checkout payments are therefore confirmed by the status check (the app polls it after the payer returns), not by the webhook. Expect WyBuild to log a failed lookup for `dfox-…` references; that does not block Pro.
- A payment finished after the 25-minute page session or the 30-minute reconcile window is not picked up automatically and needs a manual look.

## App-side gaps (not changed)

- `src/billing.ts` calls relative `/api/billing/...`. In the Capacitor APK that resolves to the local WebView origin, not this server, so it needs an absolute API base (for example a `VITE_API_BASE_URL` prefix). CORS here already allows `https://localhost` and `capacitor://localhost`.
- The payer returns to `APP_URL/?billing=return` in the browser, while the pending-payment marker lives in the app's localStorage. In the APK the return needs a deep link (or the in-app browser) back into the app; Pro still unlocks on the next `status` check.
- `POST /api/account/delete` (Play requirement) is still missing; the app tolerates 404 but it must exist before publishing.
