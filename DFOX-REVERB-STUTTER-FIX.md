# DFox reverb stutter fix

Native engine (native/android/cpp/dfox_engine.cpp)
- A re-rendered stem (effect added/changed) used to replace its predecessor with a hard cut while the new stem faded in over ~5 ms. The replaced stem now fades out over the same ~16 ms (cross-fade), so adding reverb no longer clicks or dips during playback.

Web audio (src/audio.ts)
- Seamless graph rebuilds keep the running shared reverb/spring convolver and re-point it at the new session bus, instead of building and loading a new convolver (and cutting the tail) on every effect change.
- Live shared reverb: low tier = Medium room, mid = Medium room (longer), high = Large hall; live impulse length hard-capped (1.2 s low, 1.8 s mid, 3.2 s high).
- Stem renders for the native engine use a lighter reverb/spring tail on low and mid tiers (cap 1.8 s / 2.4 s); exports still render the full tail.

Not verified on a device: needs a rebuild of the APK and a listening test on the Infinix Smart 7 HD.

# Punch fullness
- The Punch cards were transient-shaper only (attack emphasis, no body). Adding any effect also switches the headphone monitor from the full "Punchy Bass Vocal" chain to only what was added, so Punch alone sounded thin next to the monitor.
- Punch, Tight Punch and Soft Punch now also set Bass (Bass lift / Warmth) and Warm tape saturation, matching the monitor chain's body.
- Bass body EQ: 190 Hz lift +4.5 dB at full (was +3.5), 320 Hz cut reduced to -2.2 dB at full (was -4.2).

# Crop (scissors)
- Place the white line, tap the scissors (crop is ON, starting at that spot), then move the white line forward or back: once you let go, the section between the spot and the line is removed from every track at once and the gap closes. Repeat from the new spot as often as needed. Tap the scissors again to turn crop OFF: moving the line no longer crops anything. Each cut is one Undo step.
- Volume/pan automation points are shifted with the cut. Clip pieces after the cut get new ids.

# Reverb / delay stutter on vocals (round 2)
- Cause found in code: changing reverb or echo re-renders that layer's stem offline (OfflineAudioContext). That render ran flat out while the song was
  playing, so on a weak phone it competed with the audio thread and playback stuttered. `renderClipStem` now renders in 0.3 s slices and rests between
  slices while anything is playing or recording (rest = slice time x 1.6 low tier / 1 mid / 0.5 high, 8-160 ms). With nothing playing it runs at full
  speed. Trade-off: while playing, a new effect arrives a little later (the layer keeps its previous sound until the new stem is ready, then cross-fades).
- Echo repeats are now counted in `reverbTail` (stem length, playback end and export length). Before, only reverb was, so long or high-feedback delays were
  chopped at the end of the clip and playback stopped while repeats were still ringing. Tail = time to about -50 dB, capped at 8 s; echo sends count 1.6 s.
- Echo preset times moved into one table (`ECHO_PRESET_MS`) shared by the chain and the tail maths. Sound is unchanged.
- Not verified on a device: needs an APK rebuild and a listening test while playing and adding reverb / echo to a vocal.

# Reverb stutter with several tracks (round 3)
- Cause: when an edit supersedes a stem still rendering (e.g. dragging a reverb or echo control), the old offline render ran to the end
  before it was discarded. With several tracks that stacked up as CPU work that competed with the audio thread during playback.
- Change: NativeMixer now aborts the stem renders of superseded edits (`renderAbort`), and `renderClipStem` takes the abort signal. A
  superseded render stops at its next 0.3 s slice boundary instead of finishing.
- Not verified on a device. `tests/test-native-flow.cjs` already fails the same two checks on the unmodified code (keyHash and the mocked
  fetch body), so it does not cover this change.
