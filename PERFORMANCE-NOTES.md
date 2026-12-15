# DFox — performance notes (Capacitor APK, heavy effects and many layers)

## How playback works on the APK
- Playback uses the native mixer only when every layer has a rendered stem (`NativeMixer.isWarm`).
  Otherwise it falls back to the Web Audio graph, which builds one full effect chain per track.
- Stems are rendered offline (full quality, identical to export) and uploaded to the native side.

## Causes found
1. Stem upload is the heaviest step. Each stem is sent as Float32 data, base64-encoded through
   FileReader, in 65,536-frame chunks. A 3-minute stereo layer is 69 MB raw, about 92 MB over the bridge
   (mono about 46 MB), in 132 sequential calls.
2. Superseded renders kept running. Every edit queues a `prepare()`, and old ones finished before the
   newest one started. Fixed: a generation counter now stops stale renders between clips.
3. Waveshapers (saturation, exciter) ran at 4x oversampling on every live track. Fixed: 2x on mid and
   low device tiers during live playback. Export and high-tier playback stay at 4x.
4. The live load budget under-counted Spring reverb (it owns a convolver like reverb, weight 5, not 2).
   Fixed.

## Status of the original open items (checked 2026-12-14)
- Stem transfer off the bridge: DONE. `nativeAudio.ts` sends raw Float32 PCM to a loopback upload server in `DfoxAudioPlugin.kt` (token-protected, 127.0.0.1 only). Stems are cached on disk (`loadCachedStem`), so a restart skips re-rendering. Base64 over the bridge is only the fallback when the socket is unavailable or a stem exceeds 48M samples.
- Shared reverb: DONE for live playback. One convolver per room setting (`shared-live-reverb`) and one shared spring tank feed every track through wet taps. Offline export keeps a per-track convolver on purpose, so the render stays exact.
- Profiling on a physical device with chrome://inspect (Performance tab during playback and during an edit) before and after these changes is still needed.

## Adaptive audio buffering (2026-12-08)

- Web Audio now requests the `balanced` latency hint, prioritizing fewer playback dropouts over minimum latency. Browser implementations may ignore this hint.
- Android's Oboe output path starts with at least two hardware bursts and grows its buffer by one burst after an underrun, throttled to one adjustment per 350 ms and capped at device capacity. The updated size is retained across stream restarts.
- Buffering cannot guarantee glitch-free audio on every device: CPU overload, thermal throttling, background suspension, driver behavior, and effect-chain cost can still cause dropouts. Larger buffers also increase monitoring latency.
- Live mic monitoring remains subject to device/browser input latency; test with headphones and on target devices.


## Slow and fast device pass (2026-12-11)

**Audio / latency**
- `AudioContext` latency hint now follows the device tier: `playback` (low), `balanced` (mid), `interactive` (high). Audio Safe mode forces `playback`.
- Native engine polling interval is tier based (80 / 55 / 40 ms) and backs off automatically when a bridge call is slow, so a weak phone is never flooded with calls.
- Metronome scheduler lookahead is 0.35 s / 0.2 s / 0.12 s by tier, so a busy main thread cannot make clicks late or uneven.

**Smoothness**
- `perf.ts` has a frame-time governor. The studio loop reports each frame; sustained slow frames raise a stress level that thins out the readout, meters and live waveform, and at the top level switches the app to the `low-end` look (no blur, no long animations). It relaxes again after a few seconds of smooth frames.
- Playhead moves with a GPU `transform` (no layout each frame). Viewport width comes from a `ResizeObserver` cache instead of reading `clientWidth` every frame. DOM writes only happen when a value changed, so an idle studio costs almost nothing.
- Live recording waveform repaints only when new peaks arrive or the view scrolls, with a coarser step on slow devices.
- Clip waveforms coalesce resizes into one repaint per frame (pinch-zoom) and skip no-op resizes; canvas pixel ratio is capped at 1 on low tier.

**Startup / loading**
- Only the Library loads up front. Studio, FX, Settings/Help/Beats and Preview/Pro are separate chunks, and Studio + FX are prefetched when the browser is idle.
- Firebase Auth loads after first paint (`authLazy.ts`); JSZip loads only when exporting or importing an archive. MP3 encoder was already on demand.
- Service worker (`dfox-shell-v8`): hashed `/assets/*` are served cache-first with no network round-trip.

**Not verified here (needs your machine / a device)**
- No `node_modules` and no network were available in this session, so `npm run build`, `typecheck` and device tests were not run. Changed files were syntax-checked, `perf.ts` was strict-compiled and its tier/governor logic exercised, and the existing DSP tests (`limiter`, `master-render`, `metering`) pass. Please run `npm install && npm run build:strict` before shipping.
- `interactive` latency on high tier trades a little dropout safety for lower monitoring latency; if any high-end device glitches with very heavy chains, change `audioLatencyHint()` in `perf.ts` to return `balanced`.
- No software can guarantee zero glitches on every phone; confirm on a low-end and a flagship device with chrome://inspect.


## Effect-add stutter pass (2026-12-12)
- **Late graph start.** Adding an effect rebuilds the live graph and starts it at a fixed lead (60-220 ms). If building took longer than that, the new sources started late and out of sync with the fading old graph, heard as a stutter or double hit. The lead now grows to cover the measured build time (`buildMsAvg`, rises fast on an overrun, falls slowly), capped at 0.9 s.
- **Gate curve cache.** The gate's 65k-point curve (a `Math.pow` per point) was rebuilt for every clip on every edit; it is now cached per threshold/power.
- **Latency hint.** `interactive` is gone: only low-tier devices use `playback`, everything else `balanced`. Heavy chains underran at `interactive` on several Android WebViews. Recorded takes are still aligned by the round-trip calibration.
- Not run on a device (no node_modules or network here); syntax-checked with the TypeScript transpiler only. Run `npm run build:strict`, then test adding Reverb, Spring and Lo-fi tape during playback on a low-end and a flagship phone.
- **Budget phones (Infinix Smart 7 HD class: 2 GB, Android Go).** Live waveshapers use no oversampling on the low tier (2x mid, 4x high; exports stay 4x), and the live master clipper follows the same tiers (it was always 4x). This project's `native/` folder holds only a stub, so an APK built from it plays through Web Audio in the system WebView.

## Strong Auto Tune slider (2026-12-12)
- FX page now opens with a Strong Auto Tune slider. It is a normal `tune` card flagged `heavy`, so it shares the tune slot with Hard/Natural/Smooth Tune chips. Applied strength = slider x 2.2 (capped at 100), so about 45% on the slider is full robotic tune (4 ms retune). Live pitch strength updates at once; the take is re-baked 350 ms after the last move, so dragging does not queue renders.

## Instant Record / Monitor (2026-12-12)
- The first-use "Quick guide" popup no longer gates Record or Monitor; both act on the first tap (`run()` in `useStudio.ts` now just calls the action). Add Beat already opened the file picker directly.

## Export button responsiveness (2026-12-12)
- The Studio export arrow now shows a spinner and a progress overlay with Cancel while the review renders (before, only a toast showed and the button silently disabled).
- Download: the button turns busy at once; the server Pro check runs inside the busy state and gives up after 4 s, falling back to the cached Pro state (`verifyProFast`).
- Native save writes the file in 768 KB pieces (`downloadBlob`) instead of one Base64 string of the whole mix, which stalled or crashed 2 GB phones.

## No automatic processing after a take (2026-12-12)
- A new recording lands exactly as captured: no declip/rumble/bass/harshness repair, no auto level-up or limiter, no default Auto Tune/Bass/Punch/Reverb chain, no background Auto Tune pass, no volume bump. Timing alignment and lead-in trim are kept.
- The automatic EQ dip on the beat when a vocal exists ("beat pocket") is off, so live playback matches export and beat + vocal sessions can use the native mixer.
- Auto Mix (mixer card) and Vocal polish stay as manual buttons.

## Auto Clean (2026-12-12)
- Nothing runs automatically by default. **Auto Clean** (Mixer card and FX page) is an on-demand button for the selected vocal (all vocals when none is selected): repair (declip, rumble, body, harshness) -> steady voice (no shaky pitch or level) -> loud (voiced level + limiter) -> Auto Tune 75% -> compressor, bass, punch, EQ and limiter. One Undo step. Re-running skips the repair/level steps.
- The **Auto Clean on live monitor and new recordings** switch (off by default, remembered) makes Monitor use a light chain (tune, compressor, bass, limiter; no reverb, transient or EQ) and cleans each new take in the background after it lands.
- **Auto Mix** (levels across tracks) stays as its own button.

## Export / mastering measurement pass
- `measureLoudness` (src/mastering.ts) runs the K-weighting filter as two biquads in series. Both stages are now fused into one pass (`filterCascade`), so there is no full-length intermediate array per stage. The arithmetic and order are unchanged: integrated LUFS, true peak, sample peak and gated block count are bit-identical to before (checked with `===`). Measured about 25-40% faster on a 3-minute stereo buffer.
- Measured and rejected: a prefix-sum for block energies (slower, large Float64 allocation) and a true-peak skip (rarely fires on dense audio, adds branches).
- Limiter passes: `masterToTarget` averaged 1.10 passes over 60 test cases (max 2), so the loop is already short. One limiter pass is about 1.1 s and one loudness measurement about 0.65 s for a 3-minute stereo mix. Reusing the offline context per pass was not pursued: each pass needs a fresh context, and setup is small next to the render. A secant step was measured as unnecessary for the same reason.
- Not run on a device here. Run `npm run build:strict` and time an export of a long session before and after.

## Mastering profiles: stronger bass, clarity and cleanup (2026-12-14)
- Before this change the profiles barely moved the sound: about 0.3 to 1 dB of tonal change against Original, because the bass shelves and presence bands were set timidly.
- Studio Master, Bass Shake, Warm Analog and Radio Crisp now use a full low shelf (4 to 7 dB), a 280-300 Hz mud cut (-3 to -4 dB) for cleanup, a 3.5 kHz presence band (3 to 5.5 dB) and stronger top-end air. Bass Shake's second upper band sits at 4 kHz, so it keeps some presence despite its bass weight. Original is unchanged.
- Loudness targets and true-peak ceilings are unchanged. Checked with a test mix through the same EQ, clipper and limiter path: limiter depth stays under 2.6 dB, true peak stays at or below ceiling, and no profile needs the makeup-gain cap.
- Not checked here: glue compression (only Studio Master's glue amount changed, 0.42 to 0.50) and the perceived result. Listen on speakers and headphones, and on a phone, before shipping.

## Pro mastering profiles and Save finished (2026-12-14)
- Two new profiles, both marked `pro`: **Pro Commercial** (-9.5 LUFS, deep bass, clean low mids, forward presence and sparkle) and **Pro Streaming** (-14 LUFS, full bass, clear mids and air, with headroom). Both are simulated: true peak stays under -1 dBTP; Pro Commercial's limiter depth is about 3.6 dB, which is the cost of its loudness target.
- Pro profiles follow the existing Pro model: auditioning is free, while export, share and stems need Pro, and the review screen lists the profile under "Pro processing used".
- The review screen has two actions. **Download** writes the exported file to the device. **Save** files the same export under Finished in the library, with no download. Both run one export path and use the same Pro gate as Export stems (ZIP): a project with Pro features saves or downloads only on a paid plan. "Save project" and the extra "Save finished" button were removed from the review screen; the Studio top bar Save for unfinished projects is unchanged.
- Not run on a device. Check that Download saves to the device without adding the song to Finished, that Save adds it to Finished without downloading, and that a non-Pro account gets the paywall for both when the project has Pro features or a Pro profile.

## Stability pass (2026-12-14)
- **Error boundary** (`src/components/ErrorBoundary.tsx`) wraps the app. A render error shows a recovery card (Try again / Reload app) instead of a blank screen. A lazy screen chunk that no longer exists after a deploy reloads the page once, guarded so a broken build cannot loop.
- **Update-reload guard** now waits for every long operation: recording, preview, export, stem export, polish, save, beat import and rendering. Before, an app update could reload during stem export or polish.
- Found, not changed: the Android back button in the studio stops an active recording (`goLibrary`). Changing that needs a device test of take saving first.
- Found, not changed: `src/legal/legal.json` still has `REPLACE_WITH_…` placeholders (developer name, support email, website, governing law). `npm run check:legal` fails on them, and the legal pages show them to users. Fill these before release.

## Live effects carry into layers and takes (2026-12-14)
- **Recording keeps the monitored effects.** A take now takes the effects of the layer being monitored, both when it lands in a new layer and when it replaces an armed layer that is not the one monitored. Before, a new layer got default effects, so anything picked during monitoring was lost. The take itself stays dry, as before; effects are applied on playback and export.
- **Add layer keeps the effects.** The new layer starts with a deep copy of the monitored layer's effects, plugins, voice shift and FX cards, so the live sound does not jump when the new layer is selected. Changing the new layer does not change the layer it came from.
- The effects dock already listed only the enabled effects of the selected layer and reset its open card on layer change; that was left as it was.
- Verified: the carry helper is tested for copy independence and for beat and empty sources. Not run on a device: record a take while monitoring with Reverb and Echo on, then check the saved layer plays back with both, and check Add layer keeps them and each layer's dock shows only its own effects.

## Monitoring follows the armed layer only (2026-12-14)
- Only the armed layer is monitored. Selecting a different layer for editing no longer changes the monitored sound.
- Monitor arms a layer if none is armed (a new layer when there are no voice layers), so the button always works.
- Disarming a layer while monitoring stops monitoring and says so, instead of leaving the old chain running.
- Takes land in the armed layer, or in a new layer with default effects when nothing is armed. The monitored-layer copy that was added last change was removed from the record path.
- Add layer copies effects from the armed layer, or from the selected voice when nothing is armed, so effects you were editing are kept.
- Known consequence: FX page edits apply to the selected layer. If that layer is not armed, the live monitor will not change until it is armed.
- Not run on a device: arm a layer, monitor, change effects, select another layer (sound should not change), disarm (monitoring should stop).

## Re-recording an armed layer replaces its take cleanly (2026-12-14)
- Recording over an armed layer that already has a take replaces the take, and the layer drops what described the old audio: timeline automation (volume and pan lanes), Pro-tool marks and Auto Clean bookkeeping (`manualFx`). Layer settings stay: effects, presets, FX cards, volume, pan, mute, sends and input trim.
- A tune re-bake still running on the old take is cancelled when a new take starts.
- Fixed a race: the polish and tune re-bake write-backs were applied to the track by id after async work, so a take recorded meanwhile was overwritten with the old take processed. Both now write back only if the first clip is still the one they started from, the same guard Auto Clean already used.
- Harmony voices are copies made at creation (no link to the source take), so re-recording does not affect them.
- Not run on a device: record a take, add effects and automation, record over it, and check the new take plays clean with no old lanes; then start a tune change and record during the re-bake.

## Stutter audit: live effects and auto actions (2026-12-14)
**Fixed**
- **Monitor rebuild per effect move.** Dragging an effect used to rebuild the whole live monitor chain (mic request, new analysers) on every move. The rebuild now waits 120 ms after the last move. Turning Monitor on, or switching to another armed layer, still applies at once.
- **Native mix push per drag tick.** Volume and pan drags during native playback posted the full mix to the bridge on every move. Pushes are now coalesced to one per 40 ms, always with the latest state (checked with a burst test: 60 updates gave 12 pushes, the last one current).
- **Auto Clean yields between steps.** Repair, clean, steady and level now let the UI paint between steps, so a long take no longer runs as one uninterrupted block.

**Checked, already fine**
- Spectral denoise already yields every 120 frames.
- Auto Tune, pitch shift, steady voice and level run in the worker.
- The live graph update only sets gain targets, with no rebuild.

**Remaining, needs a device profile**
- Polish (`proPolishBuffer`) runs synchronously on the UI thread for each clip. A long take can still freeze the UI for its duration. The fix is to move it to the audio worker, which needs the function's dependencies moved out of audio.ts.
- Auto Clean starts automatically after every take when Auto Clean on new recordings is on. It can overlap with playback or the next recording. Profile on a low-end phone before deciding whether to defer it.

## Reverb wiring: live monitor and recorded vocals (2026-12-14)
- **Live monitor had no reverb path of its own.** `buildMonitor` called `connectTrackEffects` without a live-reverb callback, so every monitor rebuild created a fresh per-chain `ConvolverNode`, gated by the shared `reverbLeft` counter that `play()` resets to 1-5 and every build decrements. After a few effect edits, or whenever a beat was already playing, the counter hit zero and the reverb was silently skipped. Each rebuild also cut the old tail and built a new convolver on the main thread (the stutter).
- **Fix.** The monitor now taps its wet signal into persistent rooms (`monitorRoomFor`, `monitorRooms`) that live for as long as monitoring is on. Effect edits only rebuild the light chain; they never create, restart or count against a convolver, and the tail keeps ringing across edits. Room output joins the monitor fader, so reverb follows the monitor level. Old wet taps are disconnected on every rebuild so the graph does not grow with edits. Rooms are freed when monitoring is switched off. Cap: 1 room on the low tier, 2 otherwise (shared by reverb and spring).
- **Recorded playback.** `revBusFor` / `springBusFor` always built one hall (Large hall or Medium room) and ignored the preset, so Small club, Cathedral, Dub tank etc. sounded the same live. They now share `liveRoom()`: rooms are keyed by kind + preset, tracks with the same preset share one convolver, and past the cap (1 low, 2 mid, 3 high) a new preset reuses an existing room instead of adding a convolver.
- Not run on a device (no node_modules or network here). `tsc --strict` on `src/audio.ts` reports no new errors against the previous file. Test on a low-end and a flagship phone: monitor with Reverb on, change preset and amount while singing (no dropout, tail not cut), then play a beat plus recorded vocals with Reverb on two layers with different presets.

## Smooth effects mode (2026-12-15)
Studio Settings > Audio > "Effects performance: Auto / Smooth (slow phones)" (`getFxMode`/`setFxMode` in `perf.ts`, key `dfox.fx-mode`).
Smooth forces the low tier (largest buffers, 1 shared reverb room with the shortest tail, 1 live convolver), tightens the live load budget (x0.6), also skips exciter/transient/bitcrusher and the private "Behind you" room convolver in the LIVE graph, waits up to 9 s for native stems before falling back to Web Audio, and renders stems with longer rests so playback is not starved. Export and the stems keep every effect.
Not run on a device (no node_modules here): run `npm run build:strict` and test Reverb + Spring + Behind you on a slow phone with Smooth on.

## Hiss guard (2026-12-15)
Cause of the "shhh / untuned radio" noise: the mic is captured raw (noiseSuppression/autoGainControl off, native Oboe stream too) and nothing lowered its noise floor, so it was heard in the live monitor and in every take.
Fix: `hissGuard()` in `audio.ts`, a downward expander on the band above ~2.8 kHz only (threshold about -42 dB, max -14 dB, out = low + (in - low) x gain, so the voice is untouched). It runs in `inputChain()` (live monitor and Web Audio recording) and, for native takes, offline via `hissGuardBuffer()` in `useStudio.ts` right after recording. Toggle: Studio Settings > Audio > "Hiss guard" (default on, key `dfox.hiss-guard`).
Simulated here with plain JS biquads: hiss at -60..-45 dBFS drops 6-9 dB overall (more in the hiss band), a -30 and -22 dBFS voice changes 0.00 dB. Not run on a device: run `npm run build:strict` and record on a phone with and without the toggle.
