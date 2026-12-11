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

## Still open (needs device testing or native work)
- Move stem transfer off the bridge: write each stem to the app cache as a file (Capacitor
  Filesystem) and have the native side read it directly. This removes the base64 cost entirely and is
  the largest remaining win. It needs a change on the native side (/native), which is not in this project.
- Shared reverb: on many layers, each track with reverb still runs its own convolver. Routing per-track
  reverb through the existing send bus would cut convolution cost roughly to one per session.
- Profile on a physical device with chrome://inspect (Performance tab during playback and during an
  edit) before and after these changes. Compare frame times and the `prepare()` duration.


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
