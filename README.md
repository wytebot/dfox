# Onion — Music Studio (starter build)

See `DEBUG-REPORT.md` for the latest bug-fix and UI overhaul notes.

Onion is a local-first React + TypeScript + Vite music-studio starter intended for Android through Capacitor and as a PWA companion.

## Included in this source package
- Project library with locally persisted project metadata and audio assets (IndexedDB)
- Studio timeline with vocal/beat/choir tracks, track volume, mute, solo and pan data
- Microphone recording using MediaRecorder and Web Audio API
- Audio file import through the browser/device picker
- 17 distinct starter vocal production profiles spanning Afrobeats, Amapiano, Rap, Trap, R&B, Gospel, Acoustic, Pop, Spoken, Dancehall, Drill, Lo-fi, Indie, Soul, Choir and Afro Soul
- 13 per-track processing controls: high-pass filter, EQ, bass boost, compressor, echo/delay, reverb, chorus/doubler, gate, sibilance control, saturation, peak limiter, stereo width and semitone pitch shift
- Choir layer generator with Bass, Tenor, Alto, Soprano and Treble tracks
- Full-session WAV mix export through the same shared effect graph used for playback, plus editable `.dfox` ZIP project archive import/export
- First-use contextual help for primary controls
- Legal/help/settings pages (placeholder legal text)
- Capacitor Android configuration

## Run locally
```bash
npm install
npm run dev
```

## Build web/PWA bundle
```bash
npm run build
```

## Add Android platform
After adding the platform, declare `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` in `android/app/src/main/AndroidManifest.xml`.

```bash
npx cap add android
npm run build
npx cap sync android
npx cap open android
```

## Important engineering limitations before production
This is a functional starter, not a production-certified low-latency DAW. The browser audio path is device-dependent. `MediaRecorder` capture and Web Audio playback are not a substitute for a native real-time audio engine. For production Android, implement a Kotlin/C++ Oboe/AAudio audio engine and route it through a Capacitor plugin, then run latency, dropout, interruption, Bluetooth, USB-interface and long-session tests on real devices.

The effect rack now shares one processing-graph builder between live playback and offline WAV rendering, so the enabled rack effects are rendered instead of being silently omitted. It includes high-pass filtering, EQ, bass shelf, compressor, sibilance high-shelf control, saturation, chorus, echo, reverb, stereo matrix width, noise gate and peak limiting. The sibilance control is not a full dynamic de-esser; the gate is not spectral noise reduction; pitch is semitone shifting rather than scale-aware Auto-Tune; and the stereo/chorus algorithms are lightweight Web Audio implementations. The choir generator creates separately controllable pitch-shifted layers; this is not equivalent to generating real independent singers. These effects need listening tests and refinement before professional release.

Subscription pricing is specified in the UI/help: $1 weekly, $3 monthly, $34 annually. Checkout is intentionally not connected. Add Google Play Billing for Android and a compliant web billing flow for PWA before accepting payments. Never grant paid entitlements based only on client-side state.

Legal pages are placeholders and must be reviewed for the final company, privacy practices, age requirements, regional consumer law and third-party licenses before release.

## Current implementation status

This package is the first source-code foundation and UI/interaction prototype. It has not been built into an APK in this environment because npm registry access was unavailable during dependency installation. TypeScript/JSX source transpilation checks passed, but a complete dependency-backed build and device test have not been run.

Before calling Onion production-ready, complete these items:
1. Replace the browser capture/playback path with a native Oboe/AAudio engine for Android low-latency capture, monitoring, route changes, and glitch recovery.
2. Add proper pitch detection + scale-aware pitch correction (the current Pitch Shift control is an audible semitone shift, not Auto-Tune).
3. Implement high-quality formant-preserving choir synthesis/time-stretching. The current Choir Studio creates independently adjustable pitch-shifted voice layers, not synthetic independent singers.
4. Implement real spectral noise reduction, a true downward-expander gate, dynamic de-esser, scale-aware pitch correction, formant-preserving pitch processing, high-quality time stretching and mastering-grade limiting.
5. Run export-vs-playback parity tests and listening checks for every effect, all 17 presets, and every track type; run round-trip archive tests with long multitrack sessions.
6. Add undo/redo history, clip-level timeline editing, BPM grid/tempo automation, and robust project recovery after process death.
7. Add first-run guided walkthrough coverage for every control, accessibility labels, keyboard/screen-reader checks and small-screen device testing.
8. Integrate Google Play Billing and web checkout, server-verified entitlement validation where appropriate, restore purchases and subscription cancellation handling.
9. Complete legal pages and third-party audio/effect licensing review.

### Performance and latency policy
- Audio work must not block the UI thread.
- Never allocate large buffers, perform file I/O or network requests inside a native real-time audio callback.
- Use native audio callbacks/ring buffers and worker threads for analysis/rendering.
- Prefer wired or USB audio interfaces for low-latency monitoring. Bluetooth audio latency is inherently higher and varies by codec/device.
- Test sustained recording, route changes, incoming calls, low battery, thermal throttling and low-storage conditions on real Android hardware.
- Do not advertise zero-latency or guaranteed glitch-free recording until measured on a declared device matrix.

## Firebase Google account and export preview update

Firebase project config for `dfox-61` is initialized in `src/firebase.ts`. Google is the sole provider. Web uses Firebase Google popup with account selection; Capacitor uses `@capacitor-firebase/authentication` with `skipNativeAuth` to pass the native Google account-picker credential into the Firebase JS Auth session.

Before Android sign-in works:
1. In Firebase Console, enable Google under Authentication > Sign-in method.
2. Register the Android app ID `com.dfox.studio`, add debug/upload/Play App Signing SHA-1 and SHA-256 fingerprints, and download the Android config. Save it as **`google.json` in the project root** (the name `google-services.json` also works). Run `npm run native:signin` to check it; it is copied to `android/app/google-services.json` automatically.
3. Follow the plugin's Android Gradle setup for Google Credential Manager, then run `npm install` and `npx cap sync android`.
4. Add authorized web domains for the PWA.

A pre-export preview now renders the current session to a WAV blob, lets the user listen, return to the studio, or save the WAV. Premium effects can be applied and heard in preview, but the client blocks final WAV export if any configured premium effect is active while Pro is inactive. This is only a UX gate: a server-verified entitlement is still required before release, especially if premium export or project archives are exposed through other code paths.

## Billing and OTP/PIN integration status — deployment requirements

The Pro page presents one-time 7/30/365-day purchase choices and calls `POST /api/billing/checkout` with the signed-in Firebase ID token. **That endpoint is intentionally not included as a fake success handler.** Flutterwave v4 charges require a server-side OAuth token, customer/payment-method setup, unique reference/idempotency, and handling the API's `requires_otp` / `requires_pin` next-action states. Add server routes that verify Firebase ID tokens, create/verify v4 charges, persist immutable order records, and grant time-limited entitlements only after verified success. Set `recurring:false`; never trust client plan, amount, redirect query, or localStorage for Pro.

The requested OTP/PIN authorization UI is not yet connected to a v4 charge because the payment-method/customer setup and server OAuth credentials are not present in this source package. Do not collect bank/card PINs in the app or store them. Flutterwave's OTP/PIN authorization belongs in the provider-required authorization step; PIN data must use the documented encryption flow and stay out of logs. The local app PIN is also not implemented; it should be added with native secure storage and a recovery design, not plain localStorage.

Flutterwave v4 docs: create charge (`https://developer.flutterwave.com/v4/api/charges/charges_post`), retrieve charge (`https://developer.flutterwave.com/v4/api/charges/charges_get`). Hosted checkout in current docs is a v3 endpoint, so this project does not silently substitute v3 while claiming v4.

## December 2026 upgrade pass

The current upgrade adds a non-destructive recording safeguard: Record always creates a fresh vocal track, and an optional ARM marker associates the new track with the armed track in its name without modifying the armed track's audio. Selecting a track never arms it. The timeline now uses a fixed 80 px/second horizontal scale, and the effect editor mounts only the selected effect panel. See `CHANGELOG.md` for the exact scope and outstanding work.

Validation in this environment: source syntax parsing passed. Dependency-backed `npm run typecheck` and `npm run build` could not run because this checkout has no installed dependencies and the npm registry connection timed out. Install dependencies and rerun both commands before release. Android build, microphone capture, and performance require device testing.

## Sign-in flow (native vs browser)
- **Android APK:** `googleSignIn()` opens the system Google account picker (Credential Manager) through `@capacitor-firebase/authentication`, then signs the WebView into Firebase with the returned ID token. Needs `google.json` (or `google-services.json`) in the project root (`npm run native:signin` validates it and copies it into `android/app/`; `npm run cap:sync` does both and syncs) and the debug, upload and Play App Signing SHA-1/SHA-256 fingerprints registered for `com.dfox.studio`. Run `npx cap sync android` after changes.
- **Browser / PWA:** full-page redirect (`signInWithRedirect`), completed on load by `completeRedirectSignIn()`. The browser signs in on the app's own host, so `vercel.json` must keep the `/__/auth/*` rewrite to `dfox-61.firebaseapp.com`. Without it, the redirect comes back with no session. Add the site's domain under Firebase Authentication > Settings > Authorized domains. If the site is not served from the Firebase `authDomain`, host the site on that domain or proxy `/__/auth/` to it so redirect sign-in works in browsers that partition storage.
- Dismissing the picker is silent; other failures show a toast.
