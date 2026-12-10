# DFox recording and timeline update

## Changes in this package

- Timeline auto-scroll follows the white playhead during playback and recording, keeping the playhead visible as the session advances.
- Tapping a track lane stops active playback, selects that track, and opens its track action list. Clip taps remain dedicated to clip selection/editing; long-press track merging remains available.
- Beat tracks are displayed at the bottom of the track stack, close to the transport area. New vocal takes and generated harmony tracks are inserted above existing tracks.
- Recording now explicitly starts a backing playback session alongside the microphone take; solo state is ignored for the backing session so a soloed vocal does not silence the beat. User mute states are retained.
- Added AudioWorklet PCM capture (with MediaRecorder fallback) to avoid Opus encode/decode priming and reduce timing drift between vocals and backing tracks.
- New vocal takes receive safe peak-limited gain normalization, light worker-based key-aware pitch correction, vocal EQ/compression, and subtle room reverb by default.
- The duplicate split/cut toolbar control is removed. The compact toolbar keeps Undo, Redo, Play/Pause, and direct Compressor, EQ, and Echo access. A top FX/Auto Tune shortcut opens the pitch controls, including correction strength and retune speed.
- Toolbar icons are smaller for phone screens.

## Verification

- Static TypeScript parsing reported no TS1xxx syntax diagnostics.
- Full typecheck/build could not be completed because npm dependencies are not installed and `npm install` timed out in this environment.
- No Android device playback, latency, microphone, or live-recording test has been performed here. Please validate beat playback and vocal monitoring on the target phone before release.
