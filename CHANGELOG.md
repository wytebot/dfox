## Studio-clean vocal input
- Mic is cleaned before it is recorded or monitored: OS/browser noise suppression on, 24 dB/oct high-pass at 85 Hz (rumble, handling, plosive thump) and hiss roll-off above 17 kHz.
- After the take: stronger spectral denoise (0.7), downward expander, DC removal and click-free edge fades before level/tune.

## Auto-saved track settings
- Volume, pan, mute/solo, pitch, nudge and every effect are now saved automatically per track (debounced, no undo noise) and persist with the project. Values change only when you change them: sliders, presets, Reset or Restore.

# Changelog

## 2026-12-05 — Safety and timeline pass
- Separated the selected track from the armed-for-recording track.
- Recording now always creates a new vocal track. Arming a track labels the new track as a take of that track; no existing audio buffer is summed into or replaced.
- Added a visible ARM control to every track row; selecting a track does not arm it.
- Changed the timeline from percentage-based clip placement to a fixed 80 px/second scale with horizontal scrolling and 30 seconds of tail space.
- Changed the FX editor to mount one selected effect panel at a time rather than all 16 panels together.
- Updated the Studio colour tokens to OLED black, blue active states and red recording states.

## Known limitations
- Armed takes are currently stored as separate tracks, not stacked take lanes. There is no take comping UI yet.
- Recording still uses MediaRecorder/codec decoding; AudioWorklet PCM capture and latency calibration are not implemented.
- Effect parameter changes can still rebuild playback graphs; shared aux buses and persistent parameter-only graph updates are not implemented.
- Non-destructive clip automation, full master-bus metering, worker-based rendering and the expanded DSP effects remain outstanding.


## 2026-12-06 — Reference studio interface
- Reworked the Studio screen toward the supplied black OLED reference: compact top switch, transport readout, editing toolbar, effects tray and three-control recording dock.
- Added an Add Layer row and selected-track highlighting.
- Added horizontally scrollable effect nodes with per-effect preset names and horizontally scrollable preset chips.
- Kept the timeline in a horizontally scrollable fixed-pixel layout; selecting a track now selects it without opening its action menu.
- Exposed the existing split-track action to the editing toolbar.
- Note: this is a visual/interaction pass; undo/redo history and the complete reference DSP feature set are not implemented by this change.
\n- Added a white selection frame and grab handles around the selected recording clip; selecting a clip targets its own track so track controls and FX edits remain isolated.\n
### Auto Tune quality pass
- YIN/CMND pitch detection with confidence gating and octave-spike rejection.
- PSOLA-based pitch correction, preserving clip duration and more of the source vocal character.
- Retune speed control (5–500 ms) and correction amount are available in Pitch / tuning controls.
- Unvoiced and low-confidence frames remain unchanged.


## Audit and UI polish
- Reconciled stale Auto Tune documentation with the current YIN + PSOLA worker implementation and clearly separated it from the ordinary semitone Pitch effect.
- Added prefiltering before pitch-analysis downsampling to reduce aliasing from upper vocal harmonics.
- Replaced the remaining native musical key/scale dropdowns with compact, scrollable in-app pickers.
- Fixed the white timeline playhead refresh after pinch zoom and made the line continuously visible.
- Tapping an already selected clip or track label now deselects it.
- Added an audit report separating source-verified functionality from build/device/listening-test limitations.

## Clip tap menu
- Tapping a clip opens a popup anchored to it: FX & Volume, Time Shift, Fade, Copy, (Paste here when something is copied), Denoise Voice (vocal/choir only) and Remove.
- Time Shift and Fade open a sheet with sliders and an Apply button, so each is one undo step. Fade is rendered into the clip audio; Denoise Voice is a spectral gate learned from the quietest part of the clip.
- Dragging, trimming and long-press merge are unchanged and close the popup.

## Five effect categories, duplicate buttons removed
- The round effect strip now has only FX, Compressor, EQ, Echo and Reverb. FX holds the other 12 effects (Pitch, Bass, Chorus, Gate, De-ess, Sat, Limit, Width, HPF, Flange, Phase, Tremolo) as a list, in both the dock and the full effects sheet.
- Removed duplicates: top FX/sparkle button, toolbar Compressor/EQ/Echo buttons, per-track mix slider button, "Add Layer" row (Add Beat in the dock remains), the clickable Preset heading, and "Time shift" in the track action list (now in the clip menu).

## Smooth timeline follow
- During playback and recording the timeline now scrolls continuously every frame so the playhead holds steady at about a third of the width, instead of jumping in steps. Dragging the timeline by hand pauses following for under 2 seconds.

## Beat during recording
- Recorder worklet is preloaded before the beat starts so mic and beat begin together.
- Audio output is auto-resumed if the browser suspends it when the microphone opens.
- If the beat is muted or soloed out when recording starts, a message now says so instead of silently recording without it.

## Louder, cleaner raw vocal
- New takes are noise-cleaned (light), levelled to a strong voiced-part loudness (up to 12x gain instead of 2.4x) and soft-limited, so the raw voice is already full and clear before any effects.
- Default vocal track volume raised from 1.18 to 1.4.

## Performance while recording and with many tracks
- Autosave (WAV encoding and IndexedDB writes) is held off while recording or playing and runs when audio stops.
- Audio context uses a balanced buffer instead of the smallest, which cuts crackles under load.
- Live reverb uses a shorter impulse response (about 40% less convolution work per track); exports still use the full-length reverb.
- Waveforms no longer redraw on unrelated screen updates; the playhead loop avoids a layout read on every frame.
- Noise reduction after a take yields to the UI more often.

## Beats and voice tracks
- Beats added with Add Beat are treated as beats: all voice effects start bypassed (the old default high-pass was cutting beat bass), voice presets are refused on them, and Reset returns them to bypassed. All controls stay editable by hand.
- First recording goes to "Voice 1". "Add voice track" (bottom of the track list) creates an empty, armed Voice 2, 3... ready to record onto; recording with one armed fills that track instead of making a new one.

## Beat docked to bottom
- The beat track now sits at the bottom of the track space, just above the toolbar; voice tracks and "Add voice track" stack above it.

## Auto Tune strength slider
- "Apply Auto Tune" is replaced by a horizontal Auto Tune strength slider (0 = off). Releasing the slider re-tunes automatically after a short pause.
- Tuning is non-destructive: each clip keeps its untouched take, so every change re-tunes from the original and 0 restores it. New takes start at 24%, the light correction they already received. The original is kept in memory for the session and is not saved with the project, so after reopening the project the current tuning becomes the new baseline.
- Removed the duplicate "Correction amount" slider from the Pitch panel.

## Warmer, less raw new vocals
- New vocal tracks start with a Bass Boost "Warmth" stage on (about +5 dB low shelf), a slightly lower rumble cut so the added low end survives, a little more room reverb (amount 26, mix 17) and Auto Tune at 38% with a 110 ms retune speed. All of it remains adjustable per track.

## Add voice track placement
- "Add voice track" now sits directly above the beat; new voice tracks are still added at the top of the stack.

## Studio-style automatic clean-up
- New takes go through: stronger noise reduction (0.6), DC-offset removal, a smooth expander that quietens room/breath noise between phrases (threshold learned from the take), loudness levelling, soft peak limiting, then light Auto Tune.
- New vocal tracks also start with a soft De-esser on to tame harsh "S" sounds.

## Less sensitive, smaller clip menu
- The clip menu opens only on a real tap: under 350 ms, finger moved 10 px or less, and the timeline did not scroll during the press. Scrolling the timeline now closes an open menu.
- Clip drag threshold raised from 5 px to 10 px.
- Menu is about 30% narrower with shorter rows and smaller text and icons.

## Stronger Auto Tune
- Strength now follows a curve instead of a straight line: 38% pulls notes about 65% of the way to the key, 60% about 87%, 100% snaps fully. Every slider position is noticeably stronger than before.
- Pitch tracking accepts more borderline frames (confidence 0.42 instead of 0.5) so fewer notes are skipped, and the corrected audio is mixed in more fully.
- New takes are tuned at 62% with an 80 ms retune speed (was 38% / 110 ms), and the slider starts at 62%.

## Auto Tune styles incl. Hard Tune
- Auto Tune block has three one-tap styles: Natural (40% / 150 ms), Studio (62% / 80 ms) and Hard Tune (100% / 5 ms, the instant note-snapping sound). Each re-tunes from the untouched take; the key and scale still come from the Key settings (default C Major).
