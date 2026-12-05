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