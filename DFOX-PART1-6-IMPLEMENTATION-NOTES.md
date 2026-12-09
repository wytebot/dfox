# DFox continuation — Part 1 item 6 onward

## Implemented

### Part 1 — Item 6: Bass, beat pocket and mastering
- Reworked the vocal bass processor around 130 Hz chest body and a 315 Hz mud cut instead of large sub-bass boosts.
- Added a parallel low-harmonic path from sub-160 Hz material into the 140–450 Hz band for translation to small speakers.
- Replaced the mono 11 ms Haas lead-vocal widening path with a centered dry signal and subtle high-passed modulated side signal.
- Added a complementary beat pocket at 300 Hz (-2 dB, Q .8) and 3 kHz (-1.8 dB, Q .9) when a vocal/choir and beat are both present. The Web Audio playback path is used for those sessions so Android native playback cannot bypass the pocket.
- Added a pre-limiter soft clipper in the shared MasterBus graph, before the live limiter and in the offline render path.
- Added Original, Studio Master, Bass Shake, Warm Analog and Radio Crisp mastering profiles, with per-profile EQ frequencies, loudness targets and true-peak ceilings.

### Part 1 — Item 7: New-take defaults
- New vocal tracks now start with the specified mic-tone plugins, pitch correction, moderate compression, vocal clarity EQ, small-club reverb, de-essing and transparent peak limiting.
- The background take pass now analyses noise, performs adaptive cleanup, applies subtle non-destructive vocal polish and mic matching, then runs pitch correction at an adaptive strength.
- The original processed-stage source is retained in each clip's `dry` / `unpolished` references for re-tuning and Undo workflows.

### Part 2 — Studio and Review continuation
- Added Lyrics / Studio labeled mode controls; timeline hides in Lyrics mode while the lower FX and transport dock remain.
- Added project-persisted lyric sheets, sheet switching and creation; lyric sheets and cover art are included in `.dfox` archives.
- Made the five FX nodes collapsible/expandable and changed the FX packs into six named categories with one-tap full-chain packs.
- Added local custom vocal preset Save As / load / delete.
- Changed the dock's right action to Next / Review once tracks exist.
- Added the Review screen with editable project title, local cover-art picker, mastering profile audition/re-rendering, waveform-style visual, audio player, Save Project and export actions.
- Added an indeterminate Processing modal while rendering. It intentionally does not display a fabricated percentage because the current render API does not expose progress callbacks.
- Updated OLED-black studio and Review styling.

## Verification

Passed:
- `npm run check:any`
- `npm run test:dsp`
- `npm run test:effects`
- `npm run test:livetune`
- `npm run test:automation`
- Standalone strict compile of `src/masterBus.ts` and `src/vocalPro.ts`.

Not completed in this environment:
- `npm run build` — blocked because Vite is not installed (`vite: not found`).
- Full `npm run typecheck` — dependencies/types are not installed in the extracted project. `npm install` timed out repeatedly in this environment.
- Device end-to-end verification and loudness measurements on real recorded material remain to be done.

## Important implementation note
The requested beat pocket currently routes vocal+beat sessions through Web Audio instead of the Android Oboe native mixer. This ensures the pocket is audible and consistent in playback and offline render, but may increase CPU/buffer load on lower-end Android devices. Validate on the target phones before release.
