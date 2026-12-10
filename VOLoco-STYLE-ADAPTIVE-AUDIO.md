# DFox adaptive live-audio protection

## Wired in this update
- Removed the multi-million-iteration synchronous CPU benchmark from device-tier detection. That benchmark ran on the UI thread and could create a dropout on slower phones.
- Device tiers now use available memory, CPU-core count and reported audio base latency. Missing WebView capability fields are treated conservatively.
- Tightened live DSP budgets for low/mid/high tiers. When a session exceeds its live budget, decorative modulation effects are bypassed while core vocal processing (pitch, EQ, compression, de-essing and level control) remains available.
- Spring convolution is included in the expensive-effect bypass list on constrained or overloaded live sessions.
- Live simplification does not change saved effect settings and does not affect offline export quality.
- Audio remains local: switching mobile data or Wi-Fi cannot be allowed to interrupt the audio graph; network operations must remain outside the real-time audio path.

## Important limits
No browser/WebView app can guarantee zero dropouts on every phone. Android vendor drivers, thermal throttling, Bluetooth routes, memory pressure and background suspension are outside the app's control. The existing native Oboe mixer and adaptive buffering are still the preferred Android playback path. The largest remaining native-side optimization is moving rendered stem cache transfers from base64 bridge messages to files in app cache.

## Device validation required
Test on physical low-memory and higher-end Android phones:
1. Import 8–12 vocal/beat layers; enable pitch, EQ, compressor, reverb, delay and modulation.
2. Play for five minutes, then change effects repeatedly while playback continues.
3. Toggle Wi-Fi/mobile data and receive a notification or call during playback.
4. Compare glitches, CPU, memory, underrun/xrun count and monitoring latency.
5. Confirm exported WAV still contains all enabled effects.
