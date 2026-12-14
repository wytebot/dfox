# DFox interaction QA checklist

## Automated checks completed
- [x] Edited TypeScript/TSX files transpile without syntax diagnostics.
- [x] Fade-in/fade-out envelope scheduling tests: 7 assertions passed.
- [x] Effect graph/preset audit: `npm run test:effects` passed; 101 effect/preset graph combinations checked.
- [x] Effect preset registry has no duplicate names after renaming `voiceBehind` to `Distant voice`.
- [x] Telephone FX-card strength and legacy voice preset migration covered by tests.

## Required physical-device pass (not run in this environment)
- [ ] Android phone: tap every visible button once and verify exactly one response.
- [ ] Android phone: rapid double-tap controls; verify no duplicate recording, export, delete, purchase or navigation action.
- [ ] Android phone: scroll vertically over track rows and horizontally over timeline; verify no accidental clip movement.
- [ ] Android phone: long-press clip/track for merge selection; verify normal tap still opens selection/menu.
- [ ] Android phone: drag both fade handles independently at clip start, middle and end; verify curves and sound agree.
- [ ] Android phone: drag trim handles and clip body; verify fade handles do not steal those gestures.
- [ ] Android phone: test edge auto-scroll, zoom, pinch gestures and pointer cancellation.
- [ ] Android phone: repeat on small and large display sizes, with accessibility font scaling enabled.
- [ ] Browser/PWA: repeat click, keyboard, pointer, drag and touch checks.
- [ ] Audio: compare live preview, native playback, offline export and exported archive after reopen.

Do not mark the app-wide interaction audit complete until every unchecked physical-device item passes on at least one low-end Android phone and one current browser/PWA runtime.
