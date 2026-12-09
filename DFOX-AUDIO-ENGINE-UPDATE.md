# DFox audio-engine update

## Included
- Harmony generation now renders five pitch-shifted voices into one stereo composite clip. The generated clip keeps the source duration and source start offset, so it appears as one editable track rather than five separately displayed tracks.
- Pitch shifting uses duration-preserving windowed overlap-add processing instead of changing the playback rate of each generated harmony track.
- Long-press a clip to add/remove it from the merge selection. A Merge action appears in the editing toolbar once two or more clips/tracks are selected.
- Clip dragging horizontally changes its timeline offset. Dragging the left or right selection handles trims the clip non-destructively from its current audio buffer.
- Split uses the current playback position; when playback is stopped it defaults to the clip midpoint.
- Chorus now creates two independently modulated and panned delay voices inside the selected track, so the doubler remains one track.
- Reverb impulse responses are cached per audio context and preset/amount. New tracks no longer create a convolution reverb by default, reducing CPU and memory load when many tracks are present. Users can enable reverb per track.
- Waveform peak sampling work per display bin has been reduced.

## Important limitations / verification
- This update improves known sources of CPU load, but smooth playback with a large number of tracks must still be measured on the target Android device; no device benchmark was available here.
- Harmony processing is CPU-intensive for long source recordings and currently runs on the main thread. A worker/AudioWorklet implementation is the next performance step for long takes.
- The current project model is one audio clip per track. Merge therefore combines selected tracks/clips, not multiple independently positioned clips inside a single lane.
- The pitch/tuning panel still does not perform automatic note detection and correction. Key/scale settings remain a reference; true low-latency auto-tune requires a dedicated pitch detector and correction engine.
- Full app build could not be run because npm dependencies were not available in the environment. The edited TypeScript files passed syntax transpilation, and `audio.ts` passed standalone strict TypeScript checking.


## Vocal processing and clip-lane update

- Added `audio.worker.ts` so note analysis, pitch correction, and harmony rendering run away from the React/UI thread.
- Auto Tune now estimates voiced-note fundamentals, snaps notes toward the project key/scale, smooths note transitions, and renders the corrected audio at the original duration.
- Harmony generation processes each source clip asynchronously and creates one composite harmony lane; the five voices are not exposed as separate tracks.
- Added a multi-clip-per-track model. Playback, offline mix rendering, waveform layout, local autosave, and `.dfox` import/export understand clip arrays.
- Splitting keeps both pieces on the same lane. Clip dragging and trimming target an individual clip. Long-press clips to select several on one lane and merge them into one clip; long-press a track row to combine tracks into a single lane while preserving clip timing and per-clip effect settings.
- Added clip copy/paste and delete actions.
- Live volume/pan updates now fan out to all clips in a lane.

Auto Tune is an offline rendered correction pass, not a low-latency live tuner. Its quality depends on clear monophonic vocal input; overlapping notes, breath noise, and heavy distortion can reduce note-detection accuracy.

- WAV encoding for autosave, mix preview and editable project export also runs in a persistent background worker; audio blobs are cached per immutable buffer to avoid repeated encoding.

## Validation notes

The audio engine and worker pass strict TypeScript checks. The changed hook/storage modules pass strict checking with dependency type shims, and the changed studio screen passes TSX transpilation/type-shim checks. A full Vite/Android build and device latency test could not be completed because dependencies were unavailable in this environment. Auto Tune is a first working monophonic note-detection/snap implementation; it is not yet a phase-vocoder-grade commercial tuner, and polyphonic or noisy input can confuse note detection.

## Auto Tune quality pass

- Replaced the simple autocorrelation note estimate with a YIN difference/CMND estimator and confidence gating.
- Added local median rejection for octave spikes and a musical-key/scale quantizer.
- Added pitch-synchronous overlap-add (PSOLA) correction so source grain length is retained while pitch-mark spacing is adjusted; this is intended to retain more of the original vocal formants than resampling the whole clip.
- Unvoiced/low-confidence frames are left dry, and clips needing less than 0.025 semitones of correction are copied without resynthesis.
- Added a persistent per-track retune-speed control (5–500 ms) alongside correction amount.
- All analysis/rendering remains in the persistent vocal Web Worker. Processing preserves exact sample count and clip duration.

Limitations: this is a monophonic lead-vocal tuner, not a source-separation system. A mixed beat, overlapping singers, heavy distortion, or noisy input can make pitch estimates ambiguous; uncertain frames are intentionally left unchanged. Commercial release still requires listening tests across real vocal recordings and Android devices.
