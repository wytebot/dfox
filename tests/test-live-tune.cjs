// Live Auto Tune (AudioWorklet core) tests: plain Node, no browser.
//   tsc --ignoreConfig src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   node tests/test-live-tune.cjs
// Loads public/dfox-tuner.worklet.js directly (its pure LiveTuner class is exported under Node). The offline worker is
// loaded too, for a parity check: live and offline must agree on WHICH note a sung pitch is pulled to.
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'dfox-tuner.worklet.js'), 'utf8');
const mod = { exports: {} };
new Function('module', src)(mod);
const { LiveTuner } = mod.exports;

const SR = 48000;
let fail = 0;
const ok = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!cond) fail++; };
const cents = (a, b) => 1200 * Math.log2(a / b);

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };

/** Sine, optional vibrato (depth in cents, 5.5 Hz) and optional harmonics (voice-like). */
function tone(hz, sec, { vibCents = 0, harmonics = 1, noise = 0, amp = 0.4 } = {}) {
  const n = Math.round(sec * SR), x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const f = hz * Math.pow(2, vibCents * Math.sin(2 * Math.PI * 5.5 * i / SR) / 1200);
    ph += 2 * Math.PI * f / SR;
    let v = 0;
    for (let h = 1; h <= harmonics; h++) v += Math.sin(h * ph) / h;
    x[i] = amp * v / (harmonics > 1 ? 1.5 : 1) + noise * rnd();
  }
  return x;
}

function runTuner(input, params, block = 128) {
  const t = new LiveTuner(SR);
  t.setParams(params);
  const out = new Float32Array(input.length);
  for (let o = 0; o < input.length; o += block) {
    const e = Math.min(input.length, o + block);
    t.process(input.subarray(o, e), out.subarray(o, e), e - o);
  }
  return { out, t };
}

/** Instantaneous frequency of a (near) sinusoid by interpolated upward zero crossings. Returns one Hz value per window. */
function freqTrack(x, from, to, win = Math.round(SR * 0.05)) {
  const res = [];
  for (let s = from; s + win <= to; s += win) {
    const cr = [];
    for (let i = s; i < s + win - 1; i++) if (x[i] <= 0 && x[i + 1] > 0) cr.push(i + (-x[i]) / (x[i + 1] - x[i]));
    if (cr.length >= 3) res.push(SR * (cr.length - 1) / (cr[cr.length - 1] - cr[0]));
  }
  return res;
}
const mean = a => a.reduce((s, v) => s + v, 0) / a.length;
const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(v => (v - m) * (v - m)))); };
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / (b - a)); };

const A_MINOR = { key: 'C', scale: 'Major', strength: 100, retuneSpeedMs: 5 };

// 1. A flat note is pulled to the nearest scale note. 230 Hz is 71 cents above A3 (220) in C major -> 220 Hz.
{
  const { out } = runTuner(tone(230, 2), A_MINOR);
  const f = freqTrack(out, SR, 2 * SR - 100);
  const c = cents(mean(f), 220);
  ok('230 Hz -> 220 Hz (C major, 100%)', Math.abs(c) < 12, `${mean(f).toFixed(2)} Hz, ${c.toFixed(1)} cents off`);
}
// 2. A sharp note is pulled down, a flat note up (both directions of the shifter).
{
  const up = freqTrack(runTuner(tone(207, 2), A_MINOR).out, SR, 2 * SR - 100);      // 207 Hz is between G#3 (out of scale) and A3: -> 220? nearest in C major is 196(G)/220(A)
  const dn = freqTrack(runTuner(tone(262, 2), A_MINOR).out, SR, 2 * SR - 100);      // 262 Hz is 12 cents above C4 (261.63)
  ok('262 Hz (sharp) -> C4 261.63 Hz', Math.abs(cents(mean(dn), 261.63)) < 10, `${mean(dn).toFixed(2)} Hz`);
  ok('207 Hz (flat of A) -> A3 220 Hz', Math.abs(cents(mean(up), 220)) < 12, `${mean(up).toFixed(2)} Hz`);
}
// 3. Strength scales the correction (same curve as the worker): 50% of 71 cents with the 6th-power curve (1 - (1 - s)^6).
{
  const half = freqTrack(runTuner(tone(230, 2), { ...A_MINOR, strength: 50 }).out, SR, 2 * SR - 100);
  const expected = 71 * (1 - Math.pow(0.5, 6));
  const got = cents(230, mean(half));
  ok('50% strength follows the worker strength curve', Math.abs(got - expected) < 12, `moved ${got.toFixed(1)} c, expected ${expected.toFixed(1)} c`);
}
// 4. Strength 0 (or disabled) is an exact delayed copy: no shift, no artefacts.
{
  const x = tone(233, 1, { harmonics: 6 });
  for (const p of [{ ...A_MINOR, strength: 0 }, { ...A_MINOR, enabled: false }]) {
    const { out, t } = runTuner(x, p);
    const lat = Math.round(t.latencySamples());
    let maxErr = 0;
    for (let i = lat + 10; i < x.length; i++) maxErr = Math.max(maxErr, Math.abs(out[i] - x[i - lat]));
    ok(`off (${p.enabled === false ? 'disabled' : 'strength 0'}) is a bit-exact delayed copy`, maxErr < 1e-6, `latency ${(lat / SR * 1000).toFixed(1)} ms, max err ${maxErr.toExponential(1)}`);
  }
}
// 5. An in-tune note stays put and keeps its level.
{
  const { out } = runTuner(tone(220, 2, { harmonics: 5 }), A_MINOR);
  const f = freqTrack(out, SR, 2 * SR - 100);
  ok('in-tune 220 Hz is not moved', Math.abs(cents(mean(f), 220)) < 5, `${cents(mean(f), 220).toFixed(1)} cents`);
  const g = 20 * Math.log10(rms(out, SR, 2 * SR - 100) / rms(tone(220, 2, { harmonics: 5 }), SR, 2 * SR - 100));
  ok('level is preserved within 1 dB', Math.abs(g) < 1, `${g.toFixed(2)} dB`);
}
// 6. Vibrato around an in-tune note is reduced. Not flattened: a causal detector lags the voice by ~20 ms, a sizeable part of a 5.5 Hz
//    vibrato cycle, so some of it survives (the offline render, which smooths forwards and backwards, flattens it fully).
{
  const x = tone(220, 3, { vibCents: 45 });
  const before = std(freqTrack(x, SR, 3 * SR - 100).map(f => cents(f, 220)));
  const after = std(freqTrack(runTuner(x, A_MINOR).out, SR, 3 * SR - 100).map(f => cents(f, 220)));
  ok('vibrato +-45 c is reduced at 100% / 5 ms (causal limit)', after < before * 0.65, `std ${before.toFixed(1)} -> ${after.toFixed(1)} cents`);
}
// 7. A glide between notes is followed (the correction relaxes onto the new note) and never leaves a hole in the audio.
{
  const n = 3 * SR, x = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) { const f = 220 * Math.pow(2, 4 * Math.min(1, Math.max(0, (i / SR - 1) / 1)) / 12); ph += 2 * Math.PI * f / SR; x[i] = 0.4 * Math.sin(ph); }
  const { out } = runTuner(x, { key: 'C', scale: 'Major', strength: 60, retuneSpeedMs: 40 });
  let minWin = Infinity;
  for (let s = SR; s + 960 < n - 2000; s += 960) minWin = Math.min(minWin, rms(out, s, s + 960));
  ok('glide A3 -> C#4: no dropouts in the output', minWin > 0.18, `quietest 20 ms window rms ${minWin.toFixed(3)} (input ~0.283)`);
}
// 8. Silence stays silent; noise (unvoiced) passes through as a delayed copy and is never pitch-shifted.
{
  const s = runTuner(new Float32Array(SR), A_MINOR).out;
  ok('silence in -> silence out', s.every(v => v === 0));
  const noise = new Float32Array(2 * SR); for (let i = 0; i < noise.length; i++) noise[i] = 0.2 * rnd();
  const { out, t } = runTuner(noise, A_MINOR);
  const lat = Math.round(t.latencySamples()); let worst = 0;
  for (let i = SR; i < noise.length; i++) worst = Math.max(worst, Math.abs(out[i] - noise[i - lat]));
  ok('breath/noise is untouched (delayed copy)', worst < 1e-5, `max err ${worst.toExponential(1)}`);
}
// 9. Output is independent of the host block size (hop timing is counted in samples).
{
  const x = tone(228, 1.5, { harmonics: 4 });
  const a = runTuner(x, A_MINOR, 128).out, b = runTuner(x, A_MINOR, 997).out, c = runTuner(x, A_MINOR, 1).out;
  let d = 0; for (let i = 0; i < x.length; i++) d = Math.max(d, Math.abs(a[i] - b[i]), Math.abs(a[i] - c[i]));
  ok('block-size independent (128 / 997 / 1)', d === 0, `max diff ${d}`);
}
// 10. Hostile input: NaN, Infinity and huge values never reach the output; parameters are clamped.
{
  const x = tone(225, 1); x[1000] = NaN; x[2000] = Infinity; x[3000] = -1e9;
  const { out, t } = runTuner(x, { key: 'nonsense', scale: 'nonsense', strength: 1e9, retuneSpeedMs: -5 });
  ok('NaN / Infinity / huge input -> finite, bounded output', out.every(v => Number.isFinite(v) && Math.abs(v) <= 8));
  ok('bad parameters are clamped', t.strength === 100 && t.retuneMs >= 1);
}
// 11. Latency stays musical (monitoring through headphones): measured average delay for a low and a high voice.
{
  for (const hz of [110, 220, 440]) {
    const { t } = runTuner(tone(hz + hz * 0.03, 1.5), A_MINOR);
    const ms = t.latencySamples() / SR * 1000;
    ok(`latency at ${hz} Hz voice`, ms < 25, `${ms.toFixed(1)} ms (+ the device's own audio latency)`);
  }
}
// 12. Cost: analysis + shifting must stay far below the 128-frame budget (2.67 ms at 48 kHz).
{
  const x = tone(228, 4, { harmonics: 6 }), t = new LiveTuner(SR); t.setParams(A_MINOR);
  const out = new Float32Array(128); let worst = 0, total = 0, blocks = 0;
  for (let o = 0; o + 128 <= x.length; o += 128) {
    const t0 = process.hrtime.bigint(); t.process(x.subarray(o, o + 128), out, 128); const dt = Number(process.hrtime.bigint() - t0) / 1e6;
    if (o > 20000) { worst = Math.max(worst, dt); total += dt; blocks++; }
  }
  ok('CPU: worst block under 1 ms in Node (budget 2.67 ms)', worst < 1, `worst ${worst.toFixed(3)} ms, mean ${(total / blocks).toFixed(3)} ms`);
}
// 13. Parity with the offline worker: same note decision for a spread of pitches (needs the compiled worker).
{
  const wpath = '/tmp/t/audio.worker.js';
  if (!fs.existsSync(wpath)) console.log('SKIP  parity with offline worker (compile src/audio.worker.ts to /tmp/t first)');
  else {
    let reply = null;
    global.self = { postMessage: m => { reply = m; } };
    require(wpath);
    let worst = 0, rows = [];
    for (const hz of [196, 205, 214, 230, 242, 262, 275, 300, 329, 346]) {
      const x = tone(hz, 2);
      reply = null;
      global.self.onmessage({ data: { type: 'autotune', channels: [x.buffer.slice(0)], sampleRate: SR, key: 'C', scale: 'Major', strength: 100, retuneSpeedMs: 5 } });
      const off = freqTrack(new Float32Array(reply.channels[0]), SR, 2 * SR - 100), live = freqTrack(runTuner(x, A_MINOR).out, SR, 2 * SR - 100);
      const d = Math.abs(cents(mean(live), mean(off))); worst = Math.max(worst, d);
      rows.push(`${hz}:${d.toFixed(0)}c`);
    }
    ok('live and offline Auto Tune land on the same pitch (10 test tones)', worst < 25, `worst ${worst.toFixed(1)} cents  [${rows.join(' ')}]`);
  }
}

console.log(fail ? `\n${fail} FAILED` : '\nall live-tune tests passed');
process.exit(fail ? 1 : 0);
