# DFox Studio — one-tap vocal studio upgrade

## Implemented

- Added a mobile-first one-tap vocal workspace to the Studio screen with five interactive nodes: FX, Compressor, EQ, Echo and Reverb.
- Added a preset sheet with Afrobeats Hit, Hard Trap, Bass Rap Boss, Smooth R&B / P-Tain, Radio Pop, Podcast / Studio Clean and Wide Doubler.
- Added quick chips for tuning/character FX, five compressor styles, five EQ curves, five echo choices and five reverb choices.
- Added a single 0–100 pitch-strength control. It maps higher strengths to faster retuning and schedules the existing worker-based Auto Tune renderer for recorded takes.
- Added a collapsed Pro Tweaks disclosure that links to the existing detailed FX controls.
- Expanded compressor profiles (Rap, Pop, Moderate, Parallel Compression and Blasted).
- Retuned the Low and High Boost EQ curve to the requested vocal contour: 150 Hz +3.5 dB, 320 Hz -3.5 dB, 3.8 kHz +4 dB and 10 kHz +4.5 dB at the nominal amount.
- Changed the shared microphone input cleanup high-pass from 28 Hz to 75 Hz. This input stage is shared by capture and browser monitoring.
- Enhanced the offline Vocal Polish DSP with a 75 Hz high-pass, chest/body shelf, 320 Hz mud cut, presence and air shaping, followed by gentle normalized saturation.
- Set the shared Web Audio master limiter default to -0.8 dB with 5 ms lookahead. Live and offline Web Audio paths use the same MasterBus configuration and limiter worklet.
- Adjusted the Android native mixer's soft output ceiling to approach -0.8 dBFS without hard clipping.

## Modified files

- `src/screens/Studio.tsx`
- `src/styles.css`
- `src/audio.ts`
- `src/vocalPro.ts`
- `src/masterBus.ts`
- `native/android/cpp/dfox_engine.cpp`

## Existing components deliberately reused

- `public/dfox-limiter.worklet.js` already implements a look-ahead true-peak limiter and its unit tests pass; the ceiling/lookahead defaults were changed in `src/masterBus.ts` rather than replacing a working limiter algorithm.
- `src/nativeAudio.ts` is the native bridge and does not contain the Web Audio effect graph. Native track playback receives pre-rendered stems; the native C++ change is limited to its final output soft ceiling.
- `src/autoChain.ts` and `src/lib.ts` remain the existing general-purpose preset and effect metadata modules. The new one-tap vocal workflow applies a dedicated set of effect states directly to the selected vocal track.

## Important limitation — live pitch correction

The existing Auto Tune implementation is worker-based and renders recorded clips for playback/export. This upgrade wires the quick pitch control and one-tap presets to that renderer, but it does **not** add a real-time pitch-shifting AudioWorklet to the microphone monitor path. Therefore the requested live-monitor/recorded pitch-correction parity is not complete. The monitor path continues to apply the shared real-time EQ, dynamics, cleanup and time-based effects, but the pitch correction is applied to the recorded clip after capture. A dedicated low-latency pitch-tracking worklet (with key/scale state, formant handling and octave-error suppression) is still required before claiming Voloco-level live tuning parity.

## Verification

Passed:

- TypeScript syntax transpilation for `Studio.tsx`, `audio.ts`, `vocalPro.ts` and `masterBus.ts`.
- Strict standalone TypeScript check for `src/vocalPro.ts`.
- Vocal DSP smoke test at 48 kHz: finite output, expected channel/sample count and no over-range samples.
- `tests/test-limiter.cjs`: all limiter tests passed.
- `tests/test-master-render.cjs`: all master-render tests passed.
- `tests/test-metering.cjs`: all metering tests passed.

Not verified:

- Full `npm run typecheck` / Vite production build. Dependency installation timed out in this environment, and React/Vite dependencies were not present, so the complete app could not be built here.
- Android C++ compilation and on-device latency/audio QA.
- Physical-device live mic monitoring and headphone feedback tests.
