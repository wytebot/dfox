# DFox studio interface and workflow upgrade

## Included
- Removed the compulsory Google sign-in gate from app entry. Google sign-in is requested only when the user enters premium checkout.
- Reworked the studio tools from a horizontal chip row into a vertical, labelled tool list.
- Replaced the single-effect tab view with individual effect cards. Each card has its own bypass switch, presets, reset, controls and a play/stop preview that leaves the card open.
- Added delay-time and feedback controls to Echo / Delay, plus Slapback, dotted-quarter, ping-pong and triplet delay presets.
- Added Flanger, Phaser and Tremolo effects.
- Expanded the selected track's volume range to 200% and retained pan and timing nudge controls.
- Track tap/long-press opens the track action card. Actions include volume/FX, timing, split, merge selection, copy, paste, duplicate, rename, move up/down, save settings and delete.
- Tracks can be reordered with drag-and-drop; move up/down actions are also available for touch-friendly reordering.
- Split creates two separate track rows. Multiple tracks can be selected for merge; merge renders the selected audio with their current processing into a new track.
- Recording is armed by selecting a track first. A new recording is layered into that selected track's audio; when no tracks exist, recording creates the first vocal track.
- Added pitch amount and strength controls, plus project-level musical key and scale selectors (saved locally and in project archives).

## Auto Tune status (current source)
The app now has a separate note-aware Auto Tune render path in `src/audio.worker.ts`: YIN-style F0 estimation, confidence gating, key/scale note targeting, retune-speed smoothing and PSOLA rendering. It runs in a persistent Web Worker and is applied destructively to clips in the selected vocal track. The ordinary Pitch effect remains a playback-rate semitone shifter and is not the Auto Tune feature. This is an advanced prototype, not yet validated as commercial-grade: real-vocal listening tests and Android device testing are still required.

## Validation
- TypeScript syntax transpilation passed for the app source.
- `audio.ts`, `lib.ts` and `storage.ts` passed a direct TypeScript check.
- The application-wide type check passed with temporary ambient declarations for dependencies, with strict null checking enabled.
- A full `npm run build` could not be completed in this environment because npm registry requests failed with DNS `EAI_AGAIN`, so dependencies could not be installed here. Run `npm install` and `npm run build` in the deployment environment before publishing.
