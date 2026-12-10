# DFox — debug pass & UI overhaul

## Bugs fixed

### Data loss / wrong behaviour
| # | Problem | Fix |
|---|---------|-----|
| 1 | The project card "…" menu showed "Project actions" with a **Got it** button that actually **deleted the project** (same for removing a track). | Real confirm dialogs: "Delete project?" / "Remove track?" with Cancel + red Delete. |
| 2 | Library list went stale: edits only reached the list on manual save, so opening a project via the menu → Library → project showed old tracks, and new projects could vanish from the list. | The list is synced to the open project on every change. |
| 3 | Beat Library → Import with no open project silently did nothing and showed an empty "undefined layers" studio. | A project is created automatically; studio/project screens fall back to the library if no project is open. |
| 4 | Search → preset set the screen to *Presets* while opening the effects sheet (which only exists in the studio), so nothing appeared. | Navigates to the studio. |
| 5 | First-use tips blocked **Stop** while recording and gated trivial buttons (menu, play, save). "Close" on a tip silently discarded the action. | Tips only guide Record / Beat / Polish / Choir / Export / Archive / Preset / Monitor; Stop/Play/Menu are never gated; buttons are "Continue" / "Not now". |
| 6 | Play with only muted tracks set `playing=true` forever. | `engine.play()` reports whether anything is audible. |
| 7 | Monitoring went silent after the first recording (mic stream was stopped while the monitor node still pointed at it). | Stream is kept alive while monitoring is on. |
| 8 | Recording failures (empty take, decode error) were unhandled promise rejections with no feedback. | `onError` path + toast. |
| 9 | Autosave re-encoded **every track to WAV on every slider move**. | Encoded WAV is cached per audio buffer. |
| 10 | Editable-archive export re-rendered each track through an OfflineAudioContext for no reason. | Writes the buffer directly. |
| 11 | WAV encoder called `getChannelData()` per sample (slow on long takes). | Channel arrays cached. |
| 12 | Toast timers overlapped, so a newer toast could be cleared early by an older timer. | Single timer. |
| 13 | `new AudioStudio()` in `useMemo` created two AudioContexts under StrictMode. | Lazy singleton. |
| 14 | Importing a `.dfox` with missing fields could create broken tracks. | Format check + defaults for every field. |
| 15 | Save-all-tracks fired N separate updates and N toasts. | One update, one toast. |

### Audio engine
- **Stereo Width on a mono source pushed the sound hard to one side** (channel 1 of a mono signal is silent). Source is now up-mixed to stereo first. Verified: L/R RMS identical.
- **Chorus LFO oscillators were never stopped** — one leaked per play. They are now tracked and stopped.
- Preset names in the UI and in the DSP didn't match ("Low & high boost" vs "Low and high boost"; defaults like "Neutral", "8th note", "Small room", "Wide", "Hall", "Choir" matched nothing), so selecting those silently used fallback sound. Names are unified in one place.
- Effect/pitch/nudge changes during playback now rebuild the chain and continue from the current position; volume/pan/mute/solo apply instantly.
- Negative nudge (−1000…+2000 ms) so a late vocal can be pulled *earlier*. Record while the existing tracks play so you can sing over the beat.

### Build / PWA
- Missing `vite-env.d.ts` → `import.meta.env` failed type-checking. Added.
- `tsc -b` with `noEmit` is fragile → `tsc --noEmit && vite build`.
- `bundledWebRuntime` was removed in Capacitor 7 → removed from config.
- Service worker was cache-first for `/`, which can pin an old `index.html` after a deploy and blank the app. Now network-first for navigation, stale-while-revalidate for assets; cache bumped to v2.
- Manifest had no icons (not installable). Added 192 / 512 / maskable PNGs, `apple-touch-icon`, theme colour.
- Fonts `DM Sans` / `Manrope` were referenced but never loaded. Replaced with the system font stack (works offline in the Android app).

## Interface
Rebuilt as a small design system (`src/styles.css`): neutral graphite surfaces, one violet accent, consistent radii/spacing, 40–56 px touch targets, safe-area aware, focus rings, reduced-motion support, ARIA labels/roles on icon buttons, switches, dialogs and tabs, Esc closes sheets/dialogs.
- Studio: real waveforms drawn from the audio, real time ruler and moving playhead, live time readout and output meter, clips positioned by their nudge, track rename/duplicate/remove, project rename.
- Library: project cards show a real waveform thumbnail; rename / export / delete actions.
- Mix sheet: readable values (Center / L 30 / +120 ms / +2.4 st), enabled-effect dots on tabs, centre-based fill on pan/nudge.
- Code split from two 40 KB single-line files into `useStudio.ts` (logic), `screens/`, `components/`.

## Verified here
- `tsc --strict` clean (react / lucide types were stubbed — no network for `npm install`).
- esbuild bundle + headless-Chromium end-to-end run with a fake microphone: create project → import beat → play (playhead moves) → mute/solo live → effects → WAV export → record over playback → choir → reload → projects restored from IndexedDB → delete confirm. 0 console errors.
- Offline audio tests: mono width balance, ±nudge, octave duration, seek, live update, stop.

## Not verified / still open
- `npm install`, `vite build` and an Android build were not run (no registry access). Run `npm install && npm run build` first.
- Real lucide icons were stubbed in my run — all icon names used exist in lucide-react 0.468.
- Noise gate is still a downward compressor, not a true gate/expander; de-esser is a static high shelf; "Right to left" echo is not ping-pong. These are documented DSP limits, not regressions.
- Android: after `npx cap add android`, add `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS` to `AndroidManifest.xml` or the microphone will not work in the app.
- Recording latency is not auto-compensated; use Nudge (now allows negative values).
- Billing is still not connected.

## Account / preview update
- Added Firebase Google-only authentication, web popup and Capacitor native Google account-picker bridge.
- Added pre-export rendered WAV preview and return-to-studio action.
- Added premium-use summary and client-side export gate for selected premium effects.
- Added one-time plan cards and server endpoint contract. Flutterwave v4 backend checkout/OTP/PIN authorization is not complete because no backend, OAuth credentials, customer/payment-method flow, or deployed webhook/verification endpoint was provided. The UI reports a server configuration error rather than granting access.
- Native Google sign-in still requires Firebase Console provider enablement, Android OAuth SHA fingerprints, `google-services.json`, and Capacitor plugin native setup.

## Follow-up: full app review / welcome screen

- Fixed the literal `\\n` text embedded between JSX branches in `src/App.tsx`, which caused a parser/build failure.
- Reworked the first-run Google sign-in screen into a welcome page with a large faded studio-microphone background, subtle motion, accessible reduced-motion support, and a compact feature summary.
- Added touch-target/touch-action refinements and safe-area-aware responsive welcome styling. Pinch zoom remains available for accessibility; form controls use a 16px minimum font to avoid unwanted mobile focus zoom.
- Ran a TypeScript transpile/syntax pass over all `src/**/*.ts(x)` files: zero syntax diagnostics.
- A full dependency-backed `npm run build` could not be verified because `npm install` timed out against the npm registry in this environment. No Android APK build/device test was possible.
- Remaining release blockers: Flutterwave checkout/OTP/PIN and server-verified Pro entitlement require a deployed backend; native Android microphone permission declarations/setup must be completed in the generated Android project; actual pitch-shift is not scale-aware Auto-Tune; download behavior and audio performance need a physical-device Capacitor test.

## Debug pass (Dec 2026)
Method: `tsc --strict` over `src/` with ambient stubs for the uninstalled packages (react, lucide-react, Capacitor, Firebase, jszip, meyda), plus every Node DSP suite (`test:dsp`, `test:effects`, `test:livetune`, `test:automation`, and tests/test-{plugins,voice-features,auto-chain,tune,vocalpro}.js).
- Typecheck: no real errors in app code. Three `ArrayBuffer`/`Float32Array<ArrayBuffer>` strictness errors under TS 6 (audio.ts worker transfer and `copyToChannel`) fixed with narrow casts. `npm run check:any` passes.
- Fixed: `widen()` mono pseudo-stereo used an integer-rounded, modulated delay with a filter reading through it; it clicked/zippered as the delay stepped. Now high-pass first, then a linearly interpolated fractional delay.
- Fixed: stale vocal-pro tests (width expectation was (1+0.7)², code uses 1+0.55·amount; the 100 Hz-vs-2 kHz check lost coherence because the delay is modulated, now compares RMS). All 5 non-cjs suites pass.
- Fixed: the service-worker `controllerchange` handler reloaded the page immediately on a new deploy, which could wipe an in-progress take or interrupt a render/export. It now waits until `window.__dfoxBusy` (recording, preview render, export) is false.
- Added: real render progress + cancel (see DFOX-REMAINING-SCOPE-IMPLEMENTATION.md).
- Note: tests/README and package scripts use `tsc file.ts ...`; TS 6 needs `--ignoreConfig` (TS 5.7 pinned in package.json does not).
- Still unverified: `vite build`, real React/lucide types, in-browser runtime, and anything under native/ (jni.h / Oboe headers not available here; Kotlin/C++ not compiled).
