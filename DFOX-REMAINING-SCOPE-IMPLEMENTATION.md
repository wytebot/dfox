# DFox Studio – remaining scope implementation

Implemented in this update:

- Studio Settings bottom sheet with device-persistent BPM, tap-tempo, grid visibility, snap-to-grid, metronome level, WAV default, Audio Safe Mode and latency offset.
- Tap tempo averages recent taps (4-second window) and clamps the project tempo to 40–240 BPM.
- Web Audio metronome click generator runs during recording and playback, accents each first beat in a four-beat bar, and is disabled at 0% volume.
- Display Grid is tempo-scaled; playhead/ruler taps and clip movement use 1/16-note snapping when enabled.
- Audio Safe Mode persists and forces the existing low/performance-safe audio tier (larger-buffer stability path); switching it on/off invalidates the cached tier.
- Latency calibration button now calls the existing AudioStudio round-trip calibration routine; manual offset is persisted and assigned to the engine's round-trip override.
- EQ response curve is drawn from the selected EQ preset or four parametric bands and redraws when effect settings change.

Verification status:

- `npm run check:any`: passed.
- TSX/TS syntax transpilation: passed for changed Studio/performance files.
- Full `typecheck`, Vite production build, DSP/effects/live-tune/automation suites, and Android/Oboe device verification could not be completed in this environment because dependencies are not installed and `npm install` timed out. No successful production build or Android runtime verification is claimed.
- The current `renderMix()` implementation uses `OfflineAudioContext.startRendering()` as one non-interruptible browser operation and exposes no progress callback. A genuine percentage-progress/cancel implementation requires a chunked render pipeline or worker protocol; this update does not fake progress or claim cancellation while the render is executing.

## Update: real render progress and cancellation
- `renderMix()` and `renderStems()` now accept `{signal, onProgress}`. The OfflineAudioContext is rendered in ~1 s slices using `suspend()`/`resume()` (all boundaries registered before `startRendering()`), so progress reflects frames actually rendered (0–85% mix pass, then limiter/loudness passes to 100%).
- Cancel aborts at the next slice boundary (and between mastering passes) by throwing `RenderCancelled`; preview, mastering-audition and export re-render handle it as "cancelled", not as a failure.
- The Processing modal shows a determinate percentage bar and a Cancel button (`renderProgress`, `cancelRender` from `useStudio`).
- Verified only with a mocked-context test of the slice loop (progress 10→100, cancel mid-render). Not run against a real browser OfflineAudioContext; no dependency-backed typecheck/build, and no Android verification.
- Not yet cancellable: the worklet limiter pass itself, WAV/MP3/M4A encoding, and the stems ZIP export (stems accept `opts` but the hook doesn't pass them yet).
