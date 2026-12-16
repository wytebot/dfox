# Flutterwave duplicate-customer recovery

## Root cause
The direct-card checkout created a new Flutterwave customer for every card attempt and did not use the existing `billingCustomers/{uid}` cache. Flutterwave rejected repeat customer creation for the same email with HTTP 409.

## Fix
- Reuse the customer ID cached for the authenticated DFox user, only when the cached email matches the current verified account email.
- When no matching cache entry exists, call Flutterwave v4 `POST /customers/search?page=1&size=10` with the normalized email.
- Reuse an exact email match; create a customer only when the search returns none.
- If customer creation races and returns HTTP 409, search again and reuse the customer created by the competing request.
- Persist the resolved customer ID against the authenticated DFox UID and email.
- The charge still has to complete and pass the existing authoritative settlement checks before Pro is granted.

## Tests
- `node --test tests/test-flutterwave-v4.mjs`
- `node --test tests/test-billing-server.mjs`

Live Flutterwave sandbox/production credentials are required for an end-to-end provider test.
