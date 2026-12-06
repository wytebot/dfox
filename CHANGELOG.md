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
