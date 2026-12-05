# DFox audio wiring and quality audit

## Wired in this update

- One shared Web Audio effect-graph builder is used for live playback and offline WAV rendering.
- Playback and WAV export now use the same effect ordering and effect parameters.
- Full-session export respects mute and solo state and applies a final safety compressor/limiter stage.
- Offline rendering includes additional tail time for reverb and delay.
- Reverb impulse generation is deterministic so the same settings produce a repeatable response.
- Existing local projects and imported `.dfox` archives are merged with newly introduced effect defaults for backward compatibility.
- 13 effect modules are available: pitch shift, compressor, EQ, echo/delay, reverb, bass boost, chorus/doubler, noise gate, sibilance control, saturation, peak limiter, stereo width and high-pass filtering.
- 17 preset profiles are included. A static check confirms 17 unique preset parameter chains and no duplicate preset names.

## Important audio-quality boundaries

These are useful starter DSP implementations, not a substitute for a tested professional native audio engine:

- Pitch is semitone shifting, not scale-aware Auto-Tune/pitch correction.
- Sibilance control is a static high-frequency reduction, not a dynamic split-band de-esser.
- Noise gate is not spectral noise reduction or a trained denoiser.
- Choir layers are independent pitch-shifted copies of the source take, not synthesized independent singers or key-aware harmonies.
- Chorus, stereo width, saturation, reverb and delay are lightweight Web Audio implementations and require listening tests on actual vocal material.
- WAV is the implemented full-mix export format. MP3/M4A encoding is not wired in this update.
- Capture still uses MediaRecorder. Native Oboe/AAudio recording and low-latency monitoring are not integrated; zero-latency or dropout-free recording cannot be promised.

## Verification

- `src/audio.ts` strict TypeScript compilation passed using the globally available TypeScript compiler.
- App, audio and storage source transpilation checks passed.
- Static preset/effect audit passed: 13 effect keys, 17 preset profiles, 17 unique preset chains, no duplicate names.
- Full Vite production build and Android build could not be run because npm dependency installation timed out while accessing the npm registry.
- No physical Android device latency, audio dropout, route-switching or export listening test was possible in this environment.

## Follow-up update: global search and track time shift
- Added a global DFox search overlay available from the project library and studio header.
- Search indexes every bundled preset, every registered effect, and navigable app pages (including legal pages). Selecting an effect opens its exact effect tab; selecting a preset applies that preset to the selected track and opens its processing panel; selecting a page navigates to that page.
- Added a quick-access Time shift control in the studio toolbar and a per-track time-shift slider in the Mix panel. Track offsets are saved in project metadata, included in `.dfox` manifests, restored on import, applied during live playback, and included in offline WAV rendering.
- Playback end timing now accounts for delayed track starts.
- Search results are contained in a vertically scrollable panel; effect tabs and the studio toolbar remain horizontally scrollable with overscroll containment.

## Verification limitations
- The global TypeScript check could not complete because npm dependency installation timed out and React, JSZip, and Lucide packages are not present in `node_modules`.
- This update has not been tested on a physical Android device. Time shift is a non-destructive track start offset, not a pitch-preserving time-stretch algorithm.
- Existing effect catalogue remains 13 implemented Web Audio processing stages. A search result only exposes effects actually registered in the app; no placeholder effects were added.

## Saved settings, reset controls and visual assets update

- Added per-project saved track-settings snapshots. A snapshot stores track volume, pan, mute/solo state, pitch offset, timeline offset, and the complete effect state for that track.
- Project Library cards now open a project-specific Saved Settings page. Each saved Beat/Vocal/Choir entry has a Restore action that overwrites the matching track's current settings; the user can reset the track to defaults separately.
- Added Save settings to the studio toolbar and effect sheet, plus Save all tracks from the project settings page.
- Added per-effect Reset controls and per-genre-preset Reset to default controls. Track reset restores the default effect rack and mix values.
- Saved settings persist in local IndexedDB project records and are included in `.dfox` project archives (archive manifest version 2). Older projects without snapshots load with an empty saved-settings list.
- Added 12 locally bundled, original generated photographic studio/music-instrument background assets. Preset cards and effect panels use these images; no remote image requests are required.
- Validation: TypeScript transpile/syntax checks pass for `App.tsx`, `audio.ts`, and `storage.ts`. A full TypeScript/build check could not complete because npm dependency installation timed out; the remaining `tsc` diagnostics are unresolved installed dependencies (`react`, `react/jsx-runtime`, `jszip`, `lucide-react`). No Android device build or runtime audio test was possible in this environment.
