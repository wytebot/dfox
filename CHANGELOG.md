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

## Stronger compressor, bass, note correction and stereo
- Compressor: lower threshold shift, steeper ratio and more make-up gain at every setting. Auto Balance now uses at least 78 (was 55).
- Bass: shelf boost is about 20% stronger. Auto Balance now uses at least 58 (was 42) with mix 70.
- Note correction: Auto Balance uses full strength (100%) with a faster 8 ms retune (was 85% / 20 ms).
- Stereo: Auto Balance now enables stereo width (at least 70). The width setting now scales the stereo effect; it was ignored before. Width is capped at 2.0.
