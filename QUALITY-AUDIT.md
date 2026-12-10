# DFox implementation audit — verified source state

This audit supersedes earlier notes that described the current tuning engine as semitone-only. The project now contains a separate note-aware Auto Tune render path.

## Implemented in source

- Auto Tune runs in a persistent vocal Web Worker, separate from the UI thread. It uses YIN-style fundamental-frequency estimation, confidence gating, local median rejection of octave/pitch spikes, key/scale note targeting, retune-speed smoothing, and pitch-synchronous overlap-add (PSOLA) rendering.
- The pitch-analysis decimator now averages each input sample group before downsampling to reduce aliasing of upper vocal harmonics.
- Auto Tune is a destructive/offline render applied to each clip in the selected vocal track. It preserves the clip's sample count and sample rate. The ordinary Pitch effect remains a separate playback-rate semitone effect; it is not the Auto Tune engine.
- Key and scale controls use a custom in-app picker rather than browser-native select menus. Picker menus are scrollable, dismiss on outside tap/Escape, and indicate the selected value.
- The timeline has a continuous white vertical playhead. Its animation now refreshes after pinch-zoom changes the pixels-per-second scale. The line is positioned over the track lanes at the current playback/recording time.
- Track labels are part of the horizontal timeline content rather than sticky viewport elements. The timeline ruler and lanes share one horizontal scroll container.
- Tapping an already selected clip or selected track label deselects it. Tapping blank editor space also clears track selection.
- The clip model supports multiple clips per lane, clip split/move/trim/copy/paste/delete, clip merge, and track merge actions. These actions are implemented in `useStudio.ts` and surfaced in the Studio UI.
- Harmony rendering and WAV encoding run in persistent workers. Harmony voices are summed into one stereo buffer and added as a single choir track.
- The effect rack currently registers 17 effect stages (including Flanger, Phaser and Tremolo); presets and effect settings are stored per track/clip where supported.
- Playback and offline WAV export share the track effect-graph builder. Export includes mute/solo handling and a safety bus.

## Validation performed for this package

- All 14 non-declaration TypeScript/TSX source files transpile with zero syntax diagnostics.
- `src/audio.worker.ts` compiles with TypeScript targeting ES2022 and WebWorker libraries.
- Synthetic worker smoke tests were run at 48 kHz on steady 220 Hz, 230 Hz and 247 Hz tones. The worker's YIN estimator measured approximately 220.01 Hz, 220.03 Hz and 247.02 Hz respectively after processing; the 230 Hz tone was corrected toward the C-major A3 target, while already in-scale tones remained essentially unchanged. A 230 Hz tone mixed with synthetic white noise at 0.02 amplitude measured approximately 219.86 Hz after correction. Output duration remained exactly 2 seconds in each case.
- A source scan confirms no native HTML `<select>` or `<option>` elements remain in `src`; the musical key/scale selectors are custom controls.

## Not honestly certifiable without full dependencies/device testing

- `npm install` timed out in this environment, so `npm run build`, Vite production bundling, and the Android/Capacitor build were not completed.
- No physical Android device was available for latency/dropout tests with large sessions, microphone route changes, or long recordings.
- No professional blind listening test has been performed on real vocals. The current YIN + PSOLA implementation is a stronger monophonic Auto Tune prototype, not a proven commercial-grade engine. Noisy, breathy, distorted, polyphonic, or overlapping vocals can still produce missed notes or artifacts.
- The decimation prefilter is a short box-average, not a high-order anti-alias FIR.
- MediaRecorder remains the capture path; native Oboe/AAudio low-latency recording is not integrated.
- WAV is the implemented full-mix export format; MP3/M4A encoding is not wired.
- Flutterwave checkout/verified Pro entitlement still requires a backend. Native Google sign-in still requires Firebase/Android project configuration.

## Release recommendation

Run `npm install && npm run build`, generate the Android project with Capacitor, verify microphone permissions, and test at least 10–20 simultaneous tracks on a lower-end Android device. For Auto Tune release claims, collect real vocal test material across male/female registers, vibrato, falsetto, rap, breathy notes and noisy environments, and compare the rendered result by listening—not only by synthetic pitch measurements.
