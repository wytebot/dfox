# DFox integration status — Part 1 item 6 onward

This archive is the integrated project tree, not a patch-only overlay. The Part 1 item 6 onward patch has been merged into the supplied Part 1 items 1–5 project.

## Integrated in `src/`
- Vocal chest/body shaping centred at 130 Hz with low-mid mud control in both the realtime vocal effect path and the non-destructive polish path.
- Harmonic low-end synthesis for small-speaker translation; vocal widening keeps the lead centred and creates a high-passed side signal rather than a fixed Haas offset.
- Instrumental pocket EQ is applied when vocal and beat tracks coexist in both live playback and offline render.
- Master bus soft clipper, glue, EQ, limiter and five selectable mastering profiles; offline loudness targeting and true-peak guard are retained.
- New vocal-track defaults, beat key detection, clean-take denoise bypass/adaptive denoise, and background non-destructive polish/mic-match/tune pipeline.
- The existing Studio and Review implementations from the merged patch: Lyrics/Studio mode, timeline and live lane, clip actions, FX packs/nodes, review/mastering selector, local save and export.
- Vite's `src/` tree is the only application source tree. Duplicate root-level source copies have been removed; root-level docs/config/native assets remain.

## Automated checks run
The following test groups passed in the supplied environment:
- `tests/test-limiter.cjs`
- `tests/test-master-render.cjs`
- `tests/test-metering.cjs`
- `tests/test-new-effects.cjs`
- `tests/test-live-tune.cjs` (including live/offline parity)
- `tests/test-automation.cjs`
- `tests/test-autochain-tune.cjs`

## Not yet release-verified
The environment could not complete `npm install` before timeout, so React/Vite dependencies were unavailable. Therefore `npm run typecheck` and `npm run build` could not be validly completed. A global `tsc` invocation without installed project dependencies emits missing React/lucide/Vite type errors; those are environment/dependency errors and are not represented as a passing project typecheck.

The supplied UI scope still needs the remaining exact-spec wiring and device QA before release:
1. Studio Settings bottom sheet with persisted grid/snap, metronome generator, safe-mode override and latency calibration.
2. Actual live combined-EQ response graph (not just EQ preset controls).
3. Real percentage-based Processing modal with cancellation tied to the active render/encode task.
4. Android Oboe/Capacitor recording, monitor latency, share-sheet and export tests on physical devices.

Do not treat the app as production-ready until those items and a clean dependency-backed build pass.
