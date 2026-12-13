# Choir Studio: harmony voices as separate, aligned tracks

Select a vocal track -> Choir Studio -> pick **Double / Triple / Quad / +4 ... +8** and **In key** or **Fixed intervals**.

* Each harmony voice is created as its **own track**, placed directly under the source, with the source clip's own `offsetMs`
  and exactly the source's length, so it sits on top of the original. Multi-clip takes keep every clip's position.
* Voice order (first N are used): High 3rd, Low 3rd, High 5th, Octave down, Octave up, Low 5th, High 6th, Top 3rd.
* **In key**: follows the melody note by note inside the project key/scale (PSOLA, keeps vowel colour, keeps vibrato).
  **Fixed intervals**: every note moves by the same number of semitones. Takes with no detectable pitch fall back to a plain shift.
* Voices are rendered mono (pan is the track's pan), reverb comes from the shared reverb send, and long takes automatically get
  fewer voices if the stack would not fit in memory (~200 MB budget).
* Timing: each voice is measured against the original's loudness envelope and nudged into place (`alignToReference`).
  Measured: <= 2 ms on every voice, octave down <= 5 ms.
* Fixes in `audio.worker.ts`: `pitchShift` grains are now centred (was up to ~14 ms late at +-12 st); PSOLA "voice mode" no longer
  leaks the lead's pitch into low voices or re-amplifies gaps (octave down used to come out at the original pitch).

Tests: `npm run test:harmony` (worker) and `tests/test-harmony-engine.cjs` (full path through audio.ts/lib.ts, see its header).
