# Play Store legal checklist (DFox)

## Before you publish (the strict build fails until these are done)
1. Open `src/legal/legal.json` and replace the four `REPLACE_WITH_...` values in `config`: developer legal name, support email, website, governing law.
2. Run `npm run legal:pages` to regenerate the public web copies in `public/legal/`, then deploy them. `npm run check:legal` verifies the placeholders are gone.
3. Play Console > App content:
   - **Privacy policy URL**: `https://<your-domain>/legal/privacy.html`
   - **Account deletion URL** (Data safety > Data deletion): `https://<your-domain>/legal/delete-account.html`
   - **Data safety form**: mirror the "Permissions & Data Safety" page. Collected: name, email, user ID (optional Google sign-in, account management); purchase history (transaction ref). Audio recordings are processed on-device only. Encrypted in transit: yes. Deletion request: yes (in-app and by email). Not shared; not sold; no ads.
   - **Target audience**: 13+ / general audience, not designed for children.
4. Deploy `POST /api/account/delete` (see BILLING-SERVER.md). The in-app "Delete my account and data" calls it first.
5. Confirm the final `AndroidManifest.xml` permissions match the "Permissions" page (RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, INTERNET, VIBRATE). Add or remove lines on that page if the final build differs (for example notifications).
6. Check third-party licences with `npx license-checker --production` and correct the "Open-source Licenses" page. In particular confirm the LGPL terms for the MP3 encoder (@breezystack/lamejs).
7. Have a lawyer review the Terms, Refund wording and governing law for your country. These texts are a solid starting draft, not legal advice.

## Where it lives in the app
Menu > **Legal & policies** (collapsible) and Settings > **Legal & policies**. Seven pages: Privacy, Terms, Subscriptions/Payments/Refunds, Data & Account Deletion, Permissions & Data Safety, Copyright & Content, Open-source Licenses. Deletion actions are on the Data & Account Deletion page.

## Important risk: Google Play Billing
Pro (digital features inside the app) is sold through Flutterwave. Google Play's Payments policy generally requires Google Play Billing for in-app digital goods on apps distributed through Play, and apps that bypass it can be rejected or removed. Check whether your countries qualify for User Choice Billing / alternative billing, or move Pro to Play Billing, before submitting. The Subscriptions page describes the current Flutterwave flow and will need updating if you change it.
