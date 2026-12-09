// Run after compiling src/voiceFeatures.ts, src/micMatch.ts, src/plugins.ts to /tmp/t.
const V = require('/tmp/t/voiceFeatures.js');
const SR = 48000; let fail = 0;
const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' — ' + d : '')); if (!ok) fail++; };
let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const median = a => { const s = Array.from(a).sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const sine = (hz, sec = 1, amp = 0.4) => Float32Array.from({length: Math.round(sec * SR)}, (_, i) => amp * Math.sin(2 * Math.PI * hz * i / SR));

// Frame features on known signals
{
  const f = V.builtinFeatures(sine(1000), SR);
  check('sine centroid ≈ 1 kHz', Math.abs(median(f.centroid) - 1000) < 60, Math.round(median(f.centroid)) + ' Hz');
  check('sine zero-crossing rate ≈ 2·f/sr', Math.abs(median(f.zcr) - 2 * 1000 / SR) < 0.003, median(f.zcr).toFixed(4));
  check('sine rolloff ≈ its frequency', Math.abs(median(f.rolloff) - 1000) < 120, Math.round(median(f.rolloff)) + ' Hz');
  check('pure tone is tonal (flatness < 0.05)', median(f.flatness) < 0.05, median(f.flatness).toFixed(4));
}
{
  const noise = Float32Array.from({length: SR}, () => 0.3 * rnd());
  const f = V.builtinFeatures(noise, SR);
  check('white noise is noise-like (flatness > 0.4)', median(f.flatness) > 0.4, median(f.flatness).toFixed(3));
}

// Voiced detection on a phrased voice-like signal (1 s voice, 1 s silence)
{
  const n = 6 * SR, x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const on = Math.floor(i / SR) % 2 === 0;
    ph += 2 * Math.PI * 170 / SR;
    let s = 0; for (let h = 1; h <= 16; h++) s += Math.sin(h * ph) / Math.pow(h, 1.2);
    x[i] = (on ? 0.1 * s : 0) + 0.002 * rnd();
  }
  const f = V.analyseVoice(x, SR);
  const r = V.summarizeTake(f);
  check('phrased voice reports ~50% voiced (±12)', Math.abs(r.voicedPct - 50) <= 12, r.voicedPct + '%');
  check('silent gaps are quieter than the voice', r.levelDb - r.noiseDb > 20, `${r.levelDb} vs ${r.noiseDb} dB`);
  check('centre frequency is a sensible voice value (synthetic voice has no formants)', r.centroidHz > 150 && r.centroidHz < 4000, r.centroidHz + ' Hz');
}

// Noise measurement: uniform noise of amplitude a has rms a/√3
{
  const a = 0.005, x = Float32Array.from({length: 4 * SR}, () => a * rnd());
  const r = V.summarizeTake(V.builtinFeatures(x, SR));
  const want = 20 * Math.log10(a / Math.sqrt(3));
  check('noise floor measured within 2 dB', Math.abs(r.noiseDb - want) < 2, `${r.noiseDb} dB (want ≈ ${want.toFixed(1)})`);
}

// Adaptive cleanup: quieter takes get lighter cleanup, noisy takes get heavier
{
  const c = db => V.adaptiveClean({noiseDb: db});
  check('very quiet floor gives light cleanup (0.4)', c(-65) === 0.4, c(-65));
  check('loud floor gives heavy cleanup (0.9)', c(-40) === 0.9, c(-40));
  check('cleanup rises with noise', c(-65) < c(-55) && c(-55) < c(-45), `${c(-65)} < ${c(-55)} < ${c(-45)}`);
}

// Warning when little voice is found
{
  const quiet = V.describeTake({voicedPct: 5, noiseDb: -50, levelDb: -30, centroidHz: 900, rolloffHz: 2000, frames: 100});
  check('little voice gets a warning', quiet.startsWith('Little voice detected'));
  const ok = V.describeTake({voicedPct: 70, noiseDb: -55, levelDb: -20, centroidHz: 1500, rolloffHz: 4000, frames: 100});
  check('normal take has no warning', !ok.includes('Little voice'));
}

// External source: used when it matches the frame grid, ignored when it does not
{
  const x = sine(440, 1);
  const base = V.builtinFeatures(x, SR);
  const ext = V.analyseVoice(x, SR, () => ({rms: new Float32Array(base.rms.length).fill(0.123)}));
  check('matching external rms is used', ext.rms[0] === Math.fround(0.123));
  const bad = V.analyseVoice(x, SR, () => ({rms: new Float32Array(3)}));
  check('mismatched external rms is ignored', bad.rms.length === base.rms.length && bad.rms[0] !== 0);
  const none = V.analyseVoice(x, SR, () => null);
  check('null external source falls back to in-house features', none.rms.length === base.rms.length);
}
function db(v) { return 20 * Math.log10(v); }

console.log(fail ? `\n${fail} FAILED` : '\nall voice-feature tests passed');
process.exit(fail ? 1 : 0);
