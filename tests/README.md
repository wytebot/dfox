# Vocal DSP tests

These run in plain Node (no browser, no npm install needed).

    tsc --ignoreConfig ../src/plugins.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
    node /tmp/t/test-plugins.js        # plugin filter math: gains, centre frequencies, bypass, clamping
    tsc --ignoreConfig ../src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
    node test-tune.js                  # Auto Tune on synthetic tones (run from /tmp/t, next to the compiled worker)

These are synthetic checks. They do not replace listening tests on real vocal recordings.
