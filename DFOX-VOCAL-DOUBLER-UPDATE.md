# DFox Studio — Vocal Doubler update

- Added/retained seven Vocal Doubler presets on the FX page: Original + Original, Original + Telephone, Original + Super High, Original + Baby Voice, Original + Deep Voice, Original + Distant Voice, and Original + Wide Chorus.
- Baby Voice, Deep Voice, Distant Voice, and Wide Chorus are marked Pro. The existing premium export gate remains in place.
- Added a strength control for the active Vocal Doubler preset on the FX page. It controls the generated second-voice layer.
- Changed the doubler mix to be additive: the original lead remains at unity while the generated second voice is blended in. No additional project track is created.
- Presets continue to use the existing per-track FX card state, so the active preset and its strength are saved with the project.

Validation: the FX-card base/shared-effect test passed. The broader effects test was run but reports several pre-existing failures in unrelated preset-name, Telephone, Lo-fi tape, and Vinyl checks; it does not currently provide a clean full-suite pass. A full app build and device listening test were not run in this environment.
