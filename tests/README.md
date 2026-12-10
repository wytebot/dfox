# Vocal DSP tests

These run in plain Node (no browser, no npm install needed).

    tsc --ignoreConfig ../src/plugins.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
    node /tmp/t/test-plugins.js        # plugin filter math: gains, centre frequencies, bypass, clamping
    tsc --ignoreConfig ../src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
    node test-tune.js                  # Auto Tune on synthetic tones (run from /tmp/t, next to the compiled worker)

These are synthetic checks. They do not replace listening tests on real vocal recordings.

## Vocal polish and Auto Tune (this round)
    node test-vocalpro.js        # cleanup gate, parallel compression, level lift, stereo width, soft ceiling, full chain
    node test-tune.js            # Auto Tune synthetic pitch checks (run next to compiled worker)
    node ab-tune.js              # old vs new worker smoothness on a glide (metric currently confounded, see notes)
    node psola-octave-repro.js   # KNOWN BUG: upward PSOLA corrections can flicker by an octave
                                 # NOTE: its tracker picks the max-correlation lag, which is often 2x the period, so on pure sines it reports
                                 # "octave errors" even when the audio is correct (a shortest-strong-lag tracker shows 0). Judge by ear / a robust tracker.

## Master bus (limiter + loudness targeting)
    node tests/test-limiter.cjs          # true-peak ceiling, transparency, stereo link, release, block-size independence, NaN safety
    tsc --ignoreConfig src/masterRender.ts src/mastering.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
    node tests/test-master-render.cjs    # LUFS targeting loop with the real limiter core

## Metering
    tsc --ignoreConfig src/metering.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
    node tests/test-metering.cjs         # ballistics, clip latch, correlation, LUFS windows, spectrum bars, tonal bands
    npm run test:dsp                     # compiles and runs all three DSP suites

## Live Auto Tune (AudioWorklet)
    npm run test:livetune        # public/dfox-tuner.worklet.js core + parity with the offline worker

## Native flow (Android engine)
    g++ -std=c++17 -O2 -I native/android/cpp tests/test-native-mix.cpp -o /tmp/test-native-mix && /tmp/test-native-mix
                                         # realtime mixer vs the old algorithm, fader ramps, speed
    node tests/test-native-flow.cjs      # stem upload, hash-key stability, setMix coalescing, take download, back-off (needs src/nativeAudio.ts
                                         # compiled into /tmp/t, or set DFOX_T; stubs @capacitor/core itself)
