// Auto Clean "steady voice" tests (offline worker, plain Node).
//   tsc --ignoreConfig src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   node tests/test-steady-voice.cjs
const SR = 48000;
let fail = 0;
const ok = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!cond) fail++; };
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };

// load the compiled worker with a fake worker global
let reply; global.self = { postMessage: m => { reply = m; } };
require(process.argv[2] || '/tmp/t/audio.worker.js');
const run = (x, strength = 85) => { reply = undefined; global.self.onmessage({ data: { jobId: 1, type: 'steady', channels: [Float32Array.from(x).buffer], sampleRate: SR, strength } }); if (reply.error) throw new Error(reply.error); return new Float32Array(reply.channels[0]); };

/** notes: [[hz, sec], ...]; shakeCents = vibrato depth (5.5 Hz) + random jitter; trem = amplitude wobble depth */
function voice(notes, { shakeCents = 0, jitter = 0, trem = 0 } = {}) {
  const n = notes.reduce((a, [, s]) => a + Math.round(s * SR), 0), x = new Float32Array(n); let i = 0, ph = 0;
  for (const [hz, sec] of notes) for (let k = 0, m = Math.round(sec * SR); k < m; k++, i++) {
    const c = shakeCents * Math.sin(2 * Math.PI * 5.5 * i / SR) + jitter * Math.sin(2 * Math.PI * 23 * i / SR);
    ph += 2 * Math.PI * hz * Math.pow(2, c / 1200) / SR;
    let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(h * ph) / h;
    x[i] = 0.3 * v * (1 + trem * Math.sin(2 * Math.PI * 6.5 * i / SR));
  }
  return x;
}
/** Simple autocorrelation pitch track (cents vs ref), 40 ms frames. */
function track(x, lo = 70, hi = 600) {
  const out = [], W = Math.round(.04 * SR), minL = Math.floor(SR / hi), maxL = Math.floor(SR / lo);
  for (let s = 0; s + 2 * W < x.length; s += Math.round(.01 * SR)) {
    const r = new Float32Array(maxL + 2); let best = -1;
    for (let l = minL; l <= maxL + 1; l++) { let c = 0, e = 0; for (let i = 0; i < W; i += 2) { c += x[s + i] * x[s + i + l]; e += x[s + i + l] ** 2 } r[l] = c / Math.sqrt(e + 1e-9); if (r[l] > best && l <= maxL) best = r[l] }
    // take the FIRST local maximum within 10% of the best, so the fundamental wins over its octave multiples
    let lag = minL; for (let l = minL + 1; l <= maxL; l++) if (r[l] >= 0.9 * best && r[l] >= r[l - 1] && r[l] >= r[l + 1]) { lag = l; break }
    out.push(SR / lag);
  }
  return out;
}
const std = a => { const m = a.reduce((p, q) => p + q, 0) / a.length; return Math.sqrt(a.reduce((p, q) => p + (q - m) ** 2, 0) / a.length) };
const centsOf = (arr, ref) => arr.map(f => 1200 * Math.log2(f / ref));
const rmsEnvStd = x => { const w = Math.round(.01 * SR), e = []; for (let s = 0; s + w < x.length; s += w) { let a = 0; for (let i = s; i < s + w; i++) a += x[i] * x[i]; e.push(Math.sqrt(a / w)) } const m = e.reduce((p, q) => p + q, 0) / e.length; return std(e) / m };

// 1. shaky sustained note: pitch spread must drop clearly
{
  const x = voice([[220, 3]], { shakeCents: 45, jitter: 12 }), y = run(x);
  const a = std(centsOf(track(x).slice(10, -10), 220)), b = std(centsOf(track(y).slice(10, -10), 220));
  ok('shaky pitch gets steadier', b < a * 0.6, `spread ${a.toFixed(1)} -> ${b.toFixed(1)} cents`);
  const mean = centsOf(track(y).slice(10, -10), 220).reduce((p, q) => p + q, 0) / (track(y).length - 20);
  ok('note stays on its pitch', Math.abs(mean) < 12, `mean offset ${mean.toFixed(1)} cents`);
  ok('length preserved, no NaN', y.length === x.length && y.every(Number.isFinite));
}
// 2. real note change is kept, not smeared into a slide
{
  const x = voice([[220, 1.5], [261.63, 1.5]], { shakeCents: 30 }), y = run(x), t = track(y);
  const n1 = centsOf(t.slice(20, 120), 220), n2 = centsOf(t.slice(180, 280), 261.63);
  const m1 = n1.reduce((p, q) => p + q, 0) / n1.length, m2 = n2.reduce((p, q) => p + q, 0) / n2.length;
  ok('first note keeps its pitch', Math.abs(m1) < 15, `${m1.toFixed(1)} cents`);
  ok('second note keeps its pitch', Math.abs(m2) < 15, `${m2.toFixed(1)} cents`);
}
// 3. a clean, steady voice is left (almost) untouched
{
  const x = voice([[196, 2]]), y = run(x); let d = 0, e = 0; for (let i = 0; i < x.length; i++) { d += (x[i] - y[i]) ** 2; e += x[i] ** 2 }
  ok('clean voice nearly unchanged', Math.sqrt(d / e) < 0.12, `rel. diff ${(Math.sqrt(d / e)).toFixed(3)}`);
}
// 4. loudness wobble reduced
{
  const x = voice([[220, 3]], { trem: 0.35 }), y = run(x), a = rmsEnvStd(x.slice(SR / 2, -SR / 2)), b = rmsEnvStd(y.slice(SR / 2, -SR / 2));
  ok('tremolo reduced', b < a * 0.75, `level wobble ${(a * 100).toFixed(1)}% -> ${(b * 100).toFixed(1)}%`);
}
// 5. silence / noise-only stays quiet (no boosting of the noise floor)
{
  const x = new Float32Array(SR * 2); for (let i = 0; i < x.length; i++) x[i] = 0.002 * rnd();
  const y = run(x); let px = 0, py = 0; for (let i = 0; i < x.length; i++) { px = Math.max(px, Math.abs(x[i])); py = Math.max(py, Math.abs(y[i])) }
  ok('noise floor not boosted', py <= px * 1.05 && y.every(Number.isFinite), `${px.toFixed(4)} -> ${py.toFixed(4)}`);
}
// 6. peaks stay sane
{
  const x = voice([[220, 2]], { shakeCents: 40, trem: .4 }), y = run(x); let p = 0; for (const v of y) p = Math.max(p, Math.abs(v));
  ok('no clipping from level steadying', p < 1, `peak ${p.toFixed(2)}`);
}
console.log(fail ? `\n${fail} FAILED` : '\nall steady-voice tests passed'); process.exit(fail ? 1 : 0);
