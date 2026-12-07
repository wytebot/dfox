# DFox editor update

- Added a Main Studio / Lyrics Studio mode switch.
- Added a compact lyrics writing panel with verse/chorus starter placeholder.
- Added a play/pause control to the editing toolbar.
- Connected Undo and Redo to project-level edit history (up to 40 project snapshots).
- Added pinch-to-zoom scaling for the timeline.
- Made the playhead visible as a straight white line even while stopped.
- Tapping a selected recording again clears its selection.
- Made the effects panel content vertically scrollable and improved compact-screen behavior.
- Standardized active control colors to white by default and blue while active.

## Current limitations

The project still models one audio recording per track. Clip-level copy/paste, clip drag-to-move, trim-handle dragging, clip-only effect processing, split-at-playhead, and long-press multi-clip merge require a clip data model and are not represented as completed features in this update. Auto-tune remains a pitch-shift effect rather than note-detection correction; it is not advertised as full automatic pitch correction.
