// Master limiter core tests (plain Node, no browser, no install).
//   node tests/test-limiter.cjs
// Loads the AudioWorklet source directly; its pure LookaheadLimiter class is exported under Node.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'dfox-limiter.worklet.js'), 'utf8');
const mod = { exports: {} };
new Function('module', src)(mod);
const { LookaheadLimiter } = mod.exports;

const SR = 48000;
let fail = 0;
const check = (name, ok, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? ' — ' + detail : '')); if (!ok) fail++; };
const db = v => 20 * Math.log10(Math.max(1e-12, v));

// Same 4x Catmull-Rom estimator as src/mastering.ts
function truePeak(chs, from = 0) {
  let peak = 0;
  for (const ch of chs) for (let i = from; i < ch.length; i++) {
    const y0 = ch[Math.max(0, i - 1)], y1 = ch[i], y2 = ch[Math.min(ch.length - 1, i + 1)], y3 = ch[Math.min(ch.length - 1, i + 2)];
    peak = Math.max(peak, Math.abs(y1));
    for (let ph = 1; ph < 4; ph++) {
      const t = ph / 4, a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3, b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3, c = -0.5 * y0 + 0.5 * y2;
      peak = Math.max(peak, Math.abs(((a * t + b) * t + c) * t + y1));
    }
  }
  return peak;
}

// Run through the limiter with a given block size; flush the latency with zeros, drop it from the front.
function run(limiter, chs, block = 128) {
  const n = chs[0].length, lat = limiter.latencySamples, total = n + lat;
  const inp = chs.map(c => { const x = new Float32Array(total); x.set(c); return x; });
  const out = chs.map(() => new Float32Array(total));
  for (let o = 0; o < total; o += block) {
    const len = Math.min(block, total - o);
    limiter.process(inp.map(x => x.subarray(o, o + len)), out.map(x => x.subarray(o, o + len)), len);
  }
  return out.map(x => x.slice(lat));
}
const tone = (f, amp, sec, ph = 0) => { const x = new Float32Array(Math.round(sec * SR)); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * f * i / SR + ph); return x; };

// 1. latency formula matches the instance
{
  const l = new LookaheadLimiter(SR, { lookaheadMs: 3 });
  check('latency formula', LookaheadLimiter.latency(SR, 3) === l.latencySamples, l.latencySamples + ' samples');
  check('latency ~3 ms', Math.abs(l.latencySamples / SR * 1000 - 3) < 0.2, (l.latencySamples / SR * 1000).toFixed(2) + ' ms');
}

// 2. Transparent below the ceiling: bit-exact (after latency compensation)
{
  const l = new LookaheadLimiter(SR, { ceilingDb: -1 });
  const x = tone(440, 0.5, 0.5), [y] = run(l, [x]);
  let maxErr = 0; for (let i = 0; i < x.length; i++) maxErr = Math.max(maxErr, Math.abs(x[i] - y[i]));
  check('below ceiling is unchanged', maxErr < 1e-6, 'max error ' + maxErr.toExponential(2));
}

// 3. Loud sine (+6 dB over full scale) is held under the ceiling, true-peak included
for (const ceilDb of [-0.3, -1]) {
  const l = new LookaheadLimiter(SR, { ceilingDb: ceilDb });
  const x = tone(997, 2.0, 1), [y] = run(l, [x]);
  const tp = truePeak([y], l.L);
  check(`true peak <= ${ceilDb} dBTP (hot sine)`, db(tp) <= ceilDb + 0.02, db(tp).toFixed(3) + ' dBTP');
}

// 4. Inter-sample-peak case: fs/4 sine at 45 degrees has sample peak 0.707*A but true peak A
{
  const l = new LookaheadLimiter(SR, { ceilingDb: -1 });
  const x = tone(SR / 4, 1.4, 0.5, Math.PI / 4), [y] = run(l, [x]);
  const spk = Math.max(...Array.from(y.subarray(l.L)).map(Math.abs)), tp = truePeak([y], l.L);
  check('inter-sample peaks controlled', db(tp) <= -1 + 0.02, `sample ${db(spk).toFixed(2)} dBFS, true ${db(tp).toFixed(3)} dBTP`);
}

// 5. Dense program: noise bursts + kick-like transients, stereo, never above ceiling
{
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const n = SR * 2, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const burst = (i % 12000) < 400 ? 3 : 0.4;
    L[i] = burst * rnd(); R[i] = burst * 0.8 * rnd() + 0.3 * Math.sin(i * 0.05);
  }
  const l = new LookaheadLimiter(SR, { ceilingDb: -1 });
  const [yl, yr] = run(l, [L, R]);
  const tp = truePeak([yl, yr], l.L);
  check('dense stereo program <= ceiling', db(tp) <= -1 + 0.02, db(tp).toFixed(3) + ' dBTP');
}

// 6. Channel linking: a hot left channel reduces the right channel by the same amount
{
  const l = new LookaheadLimiter(SR, { ceilingDb: -1 });
  const left = tone(220, 2, 0.5), right = tone(330, 0.1, 0.5);
  const [yl, yr] = run(l, [left, right]);
  const k = Math.round(0.3 * SR);
  let ratioL = 0, ratioR = 0;
  for (let i = k; i < k + 4800; i++) { if (Math.abs(left[i]) > 0.5) ratioL = yl[i] / left[i]; if (Math.abs(right[i]) > 0.05) ratioR = yr[i] / right[i]; }
  check('stereo link keeps image', Math.abs(ratioL - ratioR) < 0.02 && ratioL < 0.9, `L ${ratioL.toFixed(3)} R ${ratioR.toFixed(3)}`);
}

// 7. Block size independent (128 vs 977 vs one block)
{
  const x = tone(150, 1.8, 0.4), y = tone(190, 1.2, 0.4);
  const a = run(new LookaheadLimiter(SR), [x, y], 128), b = run(new LookaheadLimiter(SR), [x, y], 977), c = run(new LookaheadLimiter(SR), [x, y], x.length + 1000);
  let d = 0; for (let i = 0; i < x.length; i++) d = Math.max(d, Math.abs(a[0][i] - b[0][i]), Math.abs(a[1][i] - c[1][i]));
  check('streaming == block processing', d < 1e-7, 'max diff ' + d.toExponential(2));
}

// 8. Release: gain returns to unity after the loud part ends
{
  const l = new LookaheadLimiter(SR, { ceilingDb: -1, releaseMs: 100 });
  const loud = tone(300, 2, 0.2), quiet = tone(300, 0.3, 1.5), x = new Float32Array(loud.length + quiet.length);
  x.set(loud); x.set(quiet, loud.length);
  const [y] = run(l, [x]);
  const tailStart = x.length - 4800; let ratio = 0;
  for (let i = tailStart; i < x.length; i++) if (Math.abs(x[i]) > 0.2) ratio = y[i] / x[i];
  check('releases back to unity', Math.abs(ratio - 1) < 0.01, 'gain ' + ratio.toFixed(4));
}

// 9. NaN / Infinity never propagate
{
  const x = tone(440, 0.5, 0.1); x[100] = NaN; x[200] = Infinity; x[300] = -Infinity;
  const [y] = run(new LookaheadLimiter(SR), [x]);
  check('NaN / Inf sanitised', y.every(Number.isFinite));
}

// 10. Silence in, silence out; short input shorter than the lookahead
{
  const [y] = run(new LookaheadLimiter(SR), [new Float32Array(1000)]);
  check('silence stays silent', y.every(v => v === 0));
  const [s] = run(new LookaheadLimiter(SR), [Float32Array.from([0.1, -0.2, 1.8, -1.9, 0.3])]);
  check('very short input handled', s.length === 5 && s.every(Number.isFinite) && Math.max(...s.map(Math.abs)) <= 0.9);
}

// 11. 44.1 kHz works the same way
{
  const sr = 44100, x = new Float32Array(sr / 2).map((_, i) => 1.7 * Math.sin(2 * Math.PI * 523 * i / sr));
  const l = new LookaheadLimiter(sr, { ceilingDb: -1 });
  const [y] = run(l, [x]);
  check('44.1 kHz <= ceiling', db(truePeak([y], l.L)) <= -1 + 0.02);
}

console.log(fail ? `\n${fail} FAILED` : '\nall limiter tests passed');
process.exit(fail ? 1 : 0);
