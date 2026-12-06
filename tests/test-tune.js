// Stub the worker global, load the compiled worker, and send it synthetic "vocals".
let reply = null;
global.self = { postMessage: (msg) => { reply = msg; } };
require('./audio.worker.js');
const SR = 48000, DUR = 2.0, N = SR * DUR;

// Rough independent pitch check: autocorrelation over the middle second.
function measureHz(x) {
  const seg = x.subarray(N / 4, N / 4 + SR), minL = Math.floor(SR / 500), maxL = Math.floor(SR / 100);
  let best = 0, bestL = minL;
  for (let L = minL; L <= maxL; L++) {
    let s = 0, e1 = 0, e2 = 0;
    for (let i = 0; i + L < seg.length; i++) { s += seg[i] * seg[i + L]; e1 += seg[i] * seg[i]; e2 += seg[i + L] * seg[i + L]; }
    const r = s / Math.sqrt(e1 * e2 + 1e-12);
    if (r > best) { best = r; bestL = L; }
  }
  return SR / bestL;
}
const tone = (hz, noise = 0, vib = 0) => {
  const x = new Float32Array(N); let ph = 0; let seed = 1;
  for (let i = 0; i < N; i++) {
    const f = hz * (1 + vib * Math.sin(2 * Math.PI * 5.5 * i / SR));
    ph += 2 * Math.PI * f / SR;
    seed = (seed * 16807) % 2147483647;
    x[i] = 0.5 * Math.sin(ph) + noise * ((seed / 2147483647) * 2 - 1);
  }
  return x;
};
const cents = (a, b) => 1200 * Math.log2(a / b);
const run = (x, key, scale, strength) => {
  reply = null;
  global.self.onmessage({ data: { type: 'autotune', channels: [x.buffer.slice(0)], sampleRate: SR, key, scale, strength, retuneSpeedMs: 5 } });
  if (!reply || reply.error) throw new Error(reply?.error || 'no reply');
  return new Float32Array(reply.channels[0]);
};
const rows = [];
// C major target: A (220) is in scale; 230 Hz sits between A and A#, should move toward 220 or 233.
const cases = [
  ['220 Hz (A3, in scale)', tone(220), 'C', 'Major', 100, 220],
  ['247 Hz (B3, in scale)', tone(247), 'C', 'Major', 100, 247],
  ['230 Hz, full strength', tone(230), 'C', 'Major', 100, 'nearest C-major'],
  ['230 Hz, strength 0', tone(230), 'C', 'Major', 0, 230],
  ['228 Hz with noise 0.02', tone(228, 0.02), 'C', 'Major', 100, 'nearest C-major'],
  ['220 Hz vibrato ±2%', tone(220, 0, 0.02), 'C', 'Major', 100, 220],
];
// nearest C-major note for a frequency
const cMaj = [0,2,4,5,7,9,11];
const nearestCMaj = (hz) => { const m = 69 + 12 * Math.log2(hz / 440); let best = null, d = 1e9; for (let o = -2; o <= 10; o++) for (const s of cMaj) { const n = o * 12 + s; if (Math.abs(n - m) < d) { d = Math.abs(n - m); best = n; } } return 440 * Math.pow(2, (best - 69) / 12); };
let allOk = true;
for (const [label, x, key, scale, strength, want] of cases) {
  const y = run(x, key, scale, strength);
  const inHz = measureHz(x), outHz = measureHz(y);
  const trueIn = label.includes('228') ? 228 : label.includes('230') ? 230 : inHz; const target = want === 'nearest C-major' ? nearestCMaj(trueIn) : want;
  const err = Math.abs(cents(outHz, target));
  const len = y.length === x.length;
  const ok = err < 25 && len && y.every(Number.isFinite);
  allOk = allOk && ok;
  rows.push(`${ok ? 'PASS' : 'FAIL'} ${label}: in≈${inHz.toFixed(1)} Hz out≈${outHz.toFixed(1)} Hz target≈${target.toFixed(1)} Hz (err ${err.toFixed(1)} c) length_ok=${len}`);
}
console.log(rows.join('\n'));
console.log(allOk ? '\nAuto Tune synthetic checks passed' : '\nSome Auto Tune checks failed');
