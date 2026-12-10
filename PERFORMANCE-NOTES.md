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


## Native flow: smoothness and responsiveness pass (2026-12-10)

**Fixed: the native engine did not compile.** `lastBump` in `dfox_engine.cpp` was declared inside a `//` comment, so
`maybeGrowOutputBuffer()` failed with "'lastBump' was not declared". Declared properly now. Nothing from the adaptive-buffer
work could have run in an APK built from the previous source.

Audio thread (C++, `native/android/cpp/dfox_mix.h`, unit-tested off-device by `tests/test-native-mix.cpp`):
- **Click-free faders/pan.** Every edit builds a new mix; gains used to step once per block (zipper noise while dragging). Each layer now
  keeps its last gain (`GainState`, carried across mixes) and ramps to the new one over 480 frames (~10 ms). Test: a 0.2 -> 1.0 move
  steps at most 0.0017 per sample instead of 0.8 in one sample.
- **Cheaper mixing.** Blocks a clip is not under are rejected up front; same-rate stems (placed on a whole frame, at most half a frame off)
  are copied with no per-sample double math or interpolation. About 1.6x faster on a desktop CPU. The callback was never close to its
  budget (about 20 us of 10,000 us for 24 stems), so this is headroom for weak phones, not the main fix.

JS / bridge (`src/nativeAudio.ts`, `tests/test-native-flow.cjs`):
- **No long UI freezes while preparing stems.** The content hash, the mono check and the upload buffer ran as single loops over the whole layer.
  They now run in ~6 ms slices, and the upload body is built as a Blob (no 100+ MB Float32Array). Longest freeze preparing a 3-minute stereo
  take: 158 ms -> 11 ms on a desktop CPU. Hash values are unchanged, so stems already cached on disk stay valid (no `STEM_VERSION` bump).
- **Coalesced `applyMix`.** Dragging a fader no longer queues dozens of `setMix` bridge calls ahead of `poll()`; one is in flight and the
  newest state replaces anything waiting (60 updates became 2 calls in the test).
- **Back-off under load.** While the output is underrunning, the next stem render waits (at most 3 s per stem) so it stops competing with the
  audio thread. Fed by the xrun counter from the existing poll.
- **Faster "stop recording".** The take is downloaded as raw Float32 from the loopback server (`GET /take`), not Base64 through the bridge.
  Falls back to the bridge on any failure.

Not verified here: the Kotlin and the C++ engine were compile-checked only against stubs (C++ with JNI/Oboe stubs; Kotlin by review), and nothing
was run on a phone. Check on a device: `chrome://inspect` frame times while dragging a fader during playback, and the "Stop" time after a long take.
