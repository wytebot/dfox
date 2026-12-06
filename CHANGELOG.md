## Compact timeline
- No gap between track labels and clips: the white line starts at the left edge and eases to the middle during play/record, then the tracks scroll under it. Tap the ruler to place the line.
- Removed the Add voice track row (still in the track menu, and new takes add a track automatically).
- Shorter track rows.

- Gap fix: clips can be snapped to the label with 'Snap to start' (clip menu / track actions, beats included); dragging within 0.25s of the start snaps to 0.
- Toolbar: new 'Play from beginning' button (skip-back icon) restarts playback from 0:00.
- Toolbar: new Auto Balance button (sparkles). Detects the beat's key, auto-tunes vocals to it, sets tone (EQ/de-esser/compressor) from the voice's brightness, and levels vocal, choir and instrumental so the voice sits clearly on top. One Undo reverts it.
- Mic repair on every take (any device): rebuilds clipped/distorted peaks, removes DC + rumble, adds bass body (more on thin phone mics), tames harsh 3 kHz; warns when the mic is clipping. Bass boost now on by default for voices (Warmth, 42) and set on recorded / Auto Balanced vocals.
- Android compatibility / smooth audio: device-tier detection (perf.ts) → bigger audio buffers + start margin and a lighter LIVE effect chain on weaker phones (export stays full quality); screen wake-lock + audio auto-resume while playing/recording; waveform canvas capped so long clips no longer lag or blank; UI updates throttled on low-end; build targets older Android WebViews (Chrome 70+). Override: localStorage 'dfox.perf' = high|mid|low.
- Playhead (white line): drag the knob/line anywhere, tap the ruler or an empty spot in a track lane to place it. It stays where you put it during play/record (tracks scroll under it). Zoom keeps it in place.
- Deploy safety: 'npm run build' no longer blocked by type errors (use build:strict to typecheck); Settings shows the build time; service worker v3 reloads automatically on a new deploy.

## Clip long-press moves clips
- Long-pressing a clip (about 0.36 s, finger still) lifts it and it follows the finger horizontally; lifting the finger drops it at the new position on the same track.
- Long-press no longer picks clips for merging. Merge is now "Merge with other clips" in the clip menu; then tap clips on that track and use the Merge button.
