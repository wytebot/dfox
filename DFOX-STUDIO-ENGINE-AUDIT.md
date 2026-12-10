# DFox audio-engine audit and compatible upgrade

## Audit findings (source inspection before edits)

- Capture already preferred a sample-accurate mono `AudioWorklet` PCM path, with `MediaRecorder` as fallback. The worklet copied only channel 0, and the microphone request enabled noise suppression and requested a fixed 48 kHz rate regardless of the actual `AudioContext` rate.
- `AudioContext` selected `balanced` or `playback` latency based on device tier rather than requesting interactive latency.
- Device round-trip calibration already existed (`src/latency.ts` and `AudioStudio.calibrateRoundTrip`). Uncalibrated fallback used output/base latency, which is not a measurement of the complete mic + speaker round trip.
- Capture already had peak detection and the timeline alignment logic used capture frame time minus the calibrated offset. The input filter chain was a fixed 85 Hz high-pass pair, which can remove wanted low-frequency content from instruments and low voices.
- Track routing already applied insert effects before track gain and stereo panning. A shared mix trim, glue compressor and output safety compressor were present. The limiter is a `DynamicsCompressorNode`, not a true lookahead/true-peak limiter.
- Saturation already used a tone-shaping stage; live low-tier mode reduced oversampling to none/2x.
- Offline rendering rebuilt the insert graph and used a glue compressor plus peak-catching compressor, but was fixed to the source sample rate and conservatively peak-scaled. It did not implement BS.1770 integrated LUFS or oversampled true-peak measurement.
- WAV export ran in a worker but only supported 16-bit PCM, without dither. Project ZIP packaging contained editable clip WAVs and project metadata; it was not a dry/wet/master stem package.
- `useStudio` uses React state for transport and project/UI state. Audio level sampling is pulled from `AnalyserNode` on demand by the engine; a full canvas/ref-only meter renderer is not currently present in this source.
- Capacitor config had no custom Android WebView flags. The service worker already used network-first handling for unhashed JS assets (including the recorder worklet), with cache fallback.

## Implemented in this pass

1. Request `AudioContext` with `latencyHint: 'interactive'`.
2. Request raw microphone input with echo cancellation, noise suppression and AGC explicitly disabled. Ask for the context's sample rate, mono capture and minimum latency as constraints; browsers may ignore unsupported constraints, so inspect `MediaStreamTrack.getSettings()` on target devices when validating.
3. Preserve low-frequency content by lowering the fixed input rumble/DC high-pass pair from 85 Hz to 28 Hz. The existing per-track high-pass effect remains the user-controlled tonal filter.
4. Apply an 8 ms raised-cosine fade at both edges of each worklet-captured take to reduce boundary clicks.
5. Send batched peak and RMS statistics with worklet chunks; the existing main-thread peak/clip warning path remains in place.
6. Force 4x oversampling for the saturation waveshaper, including live mode, trading some CPU for reduced aliasing.
7. Allow offline mix render sample rates of 44.1 kHz or 48 kHz through `renderMix(tracks, sampleRate)`.
8. Extend worker and synchronous WAV encoders to 16-bit PCM, 24-bit PCM and 32-bit IEEE float. The 16/24-bit integer paths use TPDF dither. Existing callers remain compatible and default to 16-bit PCM.

## Signal flow currently implemented

`AudioBufferSource -> per-track insert FX -> track gain/fader -> StereoPannerNode (equal-power) -> playback bus -> master gain -> layer-count mix trim -> glue compressor -> safety DynamicsCompressor -> analyser -> destination`

Capture: `getUserMedia (raw constraints) -> 28 Hz input high-pass pair -> 17 kHz low-pass -> mono AudioWorklet PCM capture -> edge fades -> existing take cleanup/alignment workflow`.

## Deliberately not claimed as complete

- No custom lookahead AudioWorklet true-peak limiter was added. The existing safety compressor is not equivalent to a brickwall limiter and cannot guarantee a -0.3/-1 dBTP ceiling.
- No BS.1770 K-weighted LUFS integration, loudness normalization, oversampled true-peak scan, or noise shaping was added.
- The current export UI still uses the default 16-bit WAV path; 24-bit and float formats are exposed at the encoder API level and need UI selection wiring.
- The project archive still exports editable clip audio, not separately rendered dry/wet stems and a master WAV.
- Full ref-only canvas metering, phase correlation, IEC peak/RMS ballistics and a Meyda spectrum UI were not implemented in this pass.
- Android app interruption handling still needs device-level validation. The repository does not include an Android project, and the Capacitor App lifecycle plugin is not listed as a dependency.
- Browser capture remains mono. Stereo microphone capture needs explicit device testing and a model/UI decision before changing the worklet channel contract.
- Studio-grade certification requires physical Android tests, loopback latency calibration, clipping/dropout stress tests and listening tests. Web Audio browser implementations and Android routes vary by device.

## Android / Capacitor checklist

- Ensure `android/app/src/main/AndroidManifest.xml` contains `android.permission.RECORD_AUDIO` and `android.permission.MODIFY_AUDIO_SETTINGS`; request runtime microphone permission before recording.
- Follow `native/README-ANDROID-INSTALL.md` to install the optional Oboe native plugin (NDK, CMake, prefab, Oboe dependency and plugin registration) if using native low-latency audio.
- Then run `npm run build`, `npx cap sync android`, and build/run on physical devices. Verify microphone route changes, Bluetooth/headset routing, screen lock, background/foreground, phone-call interruptions, 44.1/48 kHz devices and long multi-track playback.
- `public/audio-recorder.worklet.js` is loaded from the app origin at `/audio-recorder.worklet.js`; Vite copies it from `public/`, and the service worker's network-first unhashed-JS rule keeps it refreshable. Confirm it resolves on the actual `capacitor://localhost` or `http://localhost` WebView origin.
