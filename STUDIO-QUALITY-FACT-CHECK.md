# DFOX studio-quality fact check (2026-12-08)

This is a source-level audit of the supplied `dfox-vocal-depth-smooth.zip`. It is not a certification of sound quality or device compatibility.

## Confirmed in source

- The audio engine has an effect graph with EQ, bass, compressor, stereo, Vocal Depth, reverb, delay, and additional modulation/color effects. These are actual Web Audio nodes, not UI-only labels.
- The same track-effect graph is used for playback and offline mix rendering according to the engine comments and render path.
- Vocal Depth is a parallel wet/dry stage containing a dynamics compressor, low-mid shaping, presence/air EQ, and a short wet-path delay. It is not a dedicated source-separation or vocal-alignment algorithm.
- Auto Clean invokes clipping repair, denoising, cleanup, and limiting in sequence. Its claim to remove distortion is necessarily limited: already-clipped source information cannot be reconstructed perfectly.
- Auto Tune is a worker-based offline, monophonic YIN/PSOLA correction pass. It is not low-latency live pitch correction, and the source audit itself documents limitations with noisy, polyphonic, or distorted vocals.
- AudioContext uses a `balanced` latency hint. This is only a request to the browser; it does not set or guarantee a device buffer size. Native output-buffer behavior is platform-specific.
- The source contains a limiter AudioWorklet and a fallback compressor path. True-peak measurement/export behavior is implemented in project code but has not been independently validated against a conformance suite.

## Source fix applied

- Vocal Depth now respects a 0% wet mix as a true dry bypass. The previous implementation forced a minimum 12% wet mix whenever the effect was enabled, so the control could not reach fully dry. The wet mix now follows the user's actual setting from 0–100%.

## Not verified / still required for a studio-quality release

- No full production build or Android/Capacitor build was completed in this environment. Dependencies are absent; the project's test scripts also use `tsc --ignoreConfig`, which the available global TypeScript compiler rejects.
- No real-device playback, monitoring latency, buffer underrun, microphone route, or long-session tests were performed.
- No blind listening tests on real vocals/instrumentals were performed. Stronger settings do not by themselves prove better sound; each effect needs level-matched listening and clipping/phase checks.
- The project needs regression tests for effect bypass/mix endpoints, mono/stereo behavior, effect order, playback-vs-export parity, sample-rate changes, and peak safety.
- A 0 dBFS limiter target or a sample-peak-only check is not a substitute for measured true-peak limiting. Verify the limiter at 44.1/48 kHz and oversampled/inter-sample peaks.
- Browser AudioWorklet can move DSP off the UI thread, but cannot guarantee no glitches on every device. Keep heavy analysis/rendering off the real-time path and benchmark realistic sessions on low-end Android.
- A commercial-grade vocal chain still needs listening-based tuning and transparent documentation of supported use cases. Auto Clean should be described as reduction/repair, not guaranteed distortion removal.

## Recommended release gates

1. Install from lockfile and pass typecheck, production web build, and Capacitor Android build.
2. Run automated DSP regression tests with deterministic tones, sweeps, impulses, silence/noise, and clipped samples.
3. Compare playback render to exported WAV with a null test and measured latency/peak/loudness reports.
4. Test on low-, mid-, and high-tier Android devices with wired/Bluetooth routes, 10+ tracks, effects enabled, and background/foreground transitions.
5. Conduct level-matched listening tests using spoken voice, rap, sung lead, breathy vocals, plosives, sibilance, and mixed instrumentals.
