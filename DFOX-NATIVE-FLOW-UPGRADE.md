# DFox native-flow and mastering upgrade

## Changes made

### Android native transport
- The Android Oboe mixer remains the low-latency playback/capture backend when the Capacitor `DfoxAudio` plugin is installed and its stems are ready.
- Native stem transfer now uses Float32 PCM end-to-end (JS `Float32Array` -> Base64 bridge -> JNI -> native float clip buffer). The previous Int16 conversion discarded precision before native playback.
- Non-finite samples are sanitized to silence at the native clip upload boundary.
- The browser/Web Audio route remains the fallback for web, unsupported devices, missing native plugin, or native initialization failure.

### Recording and Android lifecycle
- App background/visibility interruption now finalizes an active take and stops transport before Android can freeze the WebView. Returning to the app resumes the Web Audio context when transport is active.
- Raw browser mic constraints remain explicit: echo cancellation, noise suppression and AGC are disabled; requested sample rate follows the active AudioContext.
- The native Oboe capture route remains mono Float32 capture, with input/output latency estimates and the saved user offset applied to take alignment.

### Offline mastering and WAV delivery
- Added `src/mastering.ts`: strict-typed, standalone stereo K-weighted loudness measurement with absolute/relative gating, cubic 4x true-peak estimation, and gain calculation constrained by a configurable peak ceiling.
- `AudioStudio.renderMix()` accepts an optional third mastering argument: `{ targetLufs, truePeakCeilingDbTP }`.
- Final mix preview now targets -14 LUFS with a -1 dBTP estimated ceiling.
- Preview export offers 16-bit PCM, 24-bit PCM and 32-bit IEEE Float WAV choices.
- Fixed 32-bit float WAV encoding: float samples are no longer clipped to [-1, 1], preserving floating-point headroom. Integer PCM formats still clamp and use TPDF dither.

## Signal flow

**Android when native plugin is installed:**

`AudioBuffer clips -> JS offline per-clip FX render -> Float32 stem transfer -> Oboe native mixer (timeline / gain / equal-power pan / master soft ceiling) -> Android audio output`

`Android microphone -> Oboe input stream -> native Float32 take buffer -> latency-aligned timeline placement -> JS vocal processing / effects`

**Browser or native fallback:**

`AudioBuffer source -> track insert FX -> track fader -> StereoPannerNode -> mix bus -> glue compressor -> safety compressor -> analyser -> output`

**Offline export:**

`Tracks -> OfflineAudioContext FX graph -> glue/safety processing -> K-weighted loudness analysis -> target gain constrained by estimated true peak -> WAV encoder (16/24-bit TPDF PCM or 32-bit float)`

## Important limitations (not claimed as complete)

- The native Oboe engine is a native low-latency mixer and recorder, not a complete native DSP plugin host. Track insert effects are rendered to Float32 stems by the JS/Web Audio offline renderer before native playback.
- The native output stage currently uses a soft ceiling, not the requested custom lookahead AudioWorklet/Oboe brickwall true-peak limiter.
- Loudness metering is a stereo BS.1770-style implementation. The 4x cubic true-peak estimate is useful for export headroom but is not a standards-certified FIR oversampling meter. Multichannel surround weighting is not implemented.
- Export currently provides a mastered full mix and editable project archive. Dedicated dry/wet stem ZIP export is not implemented.
- The native microphone capture is mono. Stereo capture needs device-specific routing and UI validation.
- The repository ZIP does not include a generated `android/` Gradle project. Follow `native/README-ANDROID-INSTALL.md` after `npx cap add android`, then build and test on physical Android devices.

## Android setup before `npx cap sync android`

1. Add the Android platform: `npx cap add android` (only if the `android/` folder does not already exist).
2. Install Android SDK NDK and CMake.
3. Follow `native/README-ANDROID-INSTALL.md` to copy the Kotlin/JNI/C++ plugin files, enable CMake + prefab, add Oboe 1.9.3, and register `DfoxAudioPlugin` in `MainActivity`.
4. Ensure the Android manifest includes `android.permission.RECORD_AUDIO` and `android.permission.MODIFY_AUDIO_SETTINGS`; request microphone permission at runtime.
5. Run `npm run build`, then `npx cap sync android`, then build/install on a physical device.
6. Validate speaker/headset/Bluetooth routing, app switching, screen lock, phone-call interruption, long recordings, 44.1/48 kHz devices, clip peak behavior, and native plugin fallback.

## Verification status in this environment

- `src/mastering.ts` passes standalone strict TypeScript checking.
- All project TS/TSX files pass TypeScript transpilation syntax checks.
- A synthetic 1 kHz stereo tone test produced a finite loudness/true-peak report and a gain constrained by the requested ceiling.
- Full `tsc --noEmit` and `npm run build` could not be completed: dependencies are not installed in this environment and npm registry access timed out; offline npm cache does not contain the project's packages.
- Android NDK/Gradle build and physical-device audio tests could not be run because the uploaded ZIP does not contain an Android Gradle project or installed Android toolchain.
