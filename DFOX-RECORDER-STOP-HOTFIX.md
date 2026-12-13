# DFox recorder Stop hotfix

## Root cause found
The AudioWorklet recorder's `flush` handler flushed the current PCM chunk and
acknowledged Stop, but did not disable capture. `process()` therefore continued
appending microphone samples until the main thread received the acknowledgement
and disconnected the worklet. That created a variable extra tail after Stop.

## Fix
- The worklet now enters a one-way stopped state on the first `flush`/`stop`.
- Capture is disabled before the final partial chunk is flushed.
- Repeated Stop messages are ignored.
- Audio output remains silent as before; only microphone capture is stopped.

This fixes the AudioWorklet PCM path. The MediaRecorder fallback and Android
native Oboe recorder still need physical-device validation.

## Effects root cause found and fixed
`connectTrackEffects()` was disabling every effect not in a short `RENDER_FX_KEYS`
whitelist before building the DSP graph. The FX catalogue was also filtered by
that same short list, hiding many implemented effects. As a result, effect
controls/cards could appear to change while their DSP nodes were never built.

- Restored the complete supported FX catalogue in the rack.
- Removed the global DSP whitelist that forcibly set other effects to `enabled=false`.
- Kept the existing `lite()` device-tier policy as the only live-performance
  bypass; offline rendering keeps the full effect chain.

## Voice character pitch root cause found and fixed
The `voiceHigh` / `voiceBaby` controls calculated semitone offsets, but
`trackRate()` returned a constant `1`, so those cards never changed pitch.
`trackRate()` now derives the playback rate from enabled voice-character cards.
The same function feeds both browser rendering and native stem preparation.

The voice-card ranges were also brought back in line with their UI contract:
Super High spans +5 to +19 semitones; Baby Voice spans +3 to +10 semitones.
