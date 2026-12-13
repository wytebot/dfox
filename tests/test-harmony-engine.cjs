// End-to-end check of the harmony path the studio uses: lib.ts HARMONY_VOICES -> audio.ts harmonyVoiceBuffer -> worker.
// Every shipped voice, in both modes, must come back mono, EXACTLY as long as the take, at the same sample rate, on the right
// pitch, and time-locked to the take (so a track placed at the clip's offset sits on top of the original).
//
//   tsc --ignoreConfig --noCheck src/audio.ts src/lib.ts --target es2020 --module commonjs --moduleResolution node --lib es2020,dom,dom.iterable --skipLibCheck --outDir /tmp/t
//   tsc --ignoreConfig src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   echo '{"type":"commonjs"}' > /tmp/t/package.json; sed -i 's/import\.meta\.env/({})/g; s/import\.meta\.url/"file:\/\/\/x"/g' /tmp/t/*.js
//   node tests/test-harmony-engine.cjs
const Module = require('module'), path = require('path'), fs = require('fs');
const T = process.argv[2] || '/tmp/t';
const orig = Module._resolveFilename;
const stub = path.join(__dirname, 'stub.cjs');
Module._resolveFilename = function (req, ...a) { if (req.startsWith('@capacitor/') || req === 'meyda') return stub; return orig.call(this, req, ...a); };
global.window = global; global.navigator = { userAgent: 'node' };

// A fake Worker that runs the compiled audio.worker.js in-process, asynchronously like a real one.
const SR = 48000;
class FakeWorker {
  constructor() { FakeWorker.last = this; }
  postMessage(msg) { setImmediate(() => { global.self.onmessage({ data: msg }); }); }
}
global.Worker = FakeWorker;
global.self = { postMessage: m => setImmediate(() => FakeWorker.last.onmessage({ data: m })) };
require(path.join(T, 'audio.worker.js'));
const { harmonyVoiceBuffer } = require(path.join(T, 'audio.js'));
const { HARMONY_VOICES, MAX_HARMONY_VOICES, harmonyStackName } = require(path.join(T, 'lib.js'));

let fail = 0;
const ok = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!cond) fail++; };
const ctx = { createBuffer: (c, l, sr) => { const ch = Array.from({ length: c }, () => new Float32Array(l)); return { numberOfChannels: c, length: l, sampleRate: sr, duration: l / sr, getChannelData: i => ch[i], copyToChannel: (d, i) => ch[i].set(d) } } };

function voice(notes, vib = 14) {
  const n = notes.reduce((a, [, s]) => a + Math.round(s * SR), 0), x = new Float32Array(n); let i = 0, ph = 0;
  for (const [hz, sec] of notes) for (let k = 0, m = Math.round(sec * SR); k < m; k++, i++) {
    if (!hz) continue; ph += 2 * Math.PI * hz * Math.pow(2, vib * Math.sin(2 * Math.PI * 5.5 * i / SR) / 1200) / SR;
    let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(h * ph) / h; x[i] = .3 * v * Math.min(1, k / (.012 * SR), (m - k) / (.012 * SR));
  }
  return x;
}
function track(x, lo = 60, hi = 900) {
  const out = [], W = Math.round(.045 * SR), minL = Math.floor(SR / hi), maxL = Math.floor(SR / lo);
  for (let s = 0; s + W + maxL + 2 < x.length; s += Math.round(.01 * SR)) {
    let en = 0; for (let i = 0; i < W; i += 2) en += x[s + i] ** 2; if (en / (W / 2) < 1e-4) { out.push(0); continue; }
    const r = new Float32Array(maxL + 2); let best = -1;
    for (let l = minL; l <= maxL + 1; l++) { let c = 0, e = 0; for (let i = 0; i < W; i += 2) { c += x[s + i] * x[s + i + l]; e += x[s + i + l] ** 2 } r[l] = c / Math.sqrt(e + 1e-9); if (r[l] > best && l <= maxL) best = r[l] }
    let lag = minL; for (let l = minL + 1; l <= maxL; l++) if (r[l] >= 0.9 * best && r[l] >= r[l - 1] && r[l] >= r[l + 1]) { lag = l; break }
    out.push(SR / lag);
  }
  return out;
}
const medianOf = a => { const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)] };
const pitchOf = x => medianOf(track(x).slice(15, -15).filter(Boolean));
const W = 24;
const env = a => { const r = new Float32Array(Math.floor(a.length / W)); for (let f = 0; f < r.length; f++) { let s = 0; for (let k = 0; k < W; k++) s += Math.abs(a[f * W + k]); r[f] = s / W } const e = new Float32Array(r.length); for (let f = 0; f < r.length; f++) { let s = 0, c = 0; for (let u = Math.max(0, f - 6); u <= Math.min(r.length - 1, f + 6); u++) { s += r[u]; c++ } e[f] = s / c } return e };
const lagMs = (x, y) => { const a = env(x), b = env(y); let best = -1e18, bl = 0; for (let l = -80; l <= 80; l++) { let c = 0; for (let i = 80; i < a.length - 80; i++) c += a[i] * b[i + l]; if (c > best) { best = c; bl = l } } return bl * W / SR * 1000 };

(async () => {
  // table sanity
  ok('voice table: unique ids, pans in range, volumes sane', new Set(HARMONY_VOICES.map(v => v.id)).size === HARMONY_VOICES.length && HARMONY_VOICES.every(v => Math.abs(v.pan) <= 1 && v.volume > 0 && v.volume <= 1));
  ok('voice table: MAX_HARMONY_VOICES matches', MAX_HARMONY_VOICES === HARMONY_VOICES.length && MAX_HARMONY_VOICES >= 5);
  ok('stack names', harmonyStackName(1) === 'Double' && harmonyStackName(2) === 'Triple' && harmonyStackName(3) === 'Quad' && /5/.test(harmonyStackName(4)));
  ok('voices alternate sides so the stack is wide', HARMONY_VOICES.slice(0, 4).filter(v => v.pan < 0).length === 2);

  // A stereo take: 1 s of silence, then three A3 notes with gaps (a long flat note has no edges to measure timing against). L and R differ in level; the voice must still be one clean mono voice.
  const lead = new Float32Array(SR), body = voice([[220, .5], [0, .25], [220, .5], [0, .25], [220, .5]]), n = lead.length + body.length, L = new Float32Array(n), R = new Float32Array(n);
  L.set(body, lead.length); for (let i = 0; i < n; i++) R[i] = L[i] * .5;
  const src = { numberOfChannels: 2, length: n, sampleRate: SR, duration: n / SR, getChannelData: i => i ? R : L };
  const mono = new Float32Array(n); for (let i = 0; i < n; i++) mono[i] = (L[i] + R[i]) / 2;

  // the A3 note under each voice, in C major, worked out by hand
  const expectKey = { high3: 261.63, low3: 174.61, high5: 329.63, 'oct-down': 110, 'oct-up': 440, low5: 146.83, high6: 349.23, top3: 523.25 };
  for (const mode of ['key', 'fixed']) for (const v of HARMONY_VOICES) {
    const spec = mode === 'key' ? { mode, key: 'C', scale: 'Major', degrees: v.degrees, octaves: v.octaves, semitones: v.semitones } : { mode, semitones: v.semitones };
    const out = await harmonyVoiceBuffer(ctx, src, spec), y = out.getChannelData(0);
    const want = mode === 'key' ? expectKey[v.id] : 220 * Math.pow(2, v.semitones / 12), cents = 1200 * Math.log2(pitchOf(y) / want), lag = lagMs(mono, y);
    ok(`${mode.padEnd(5)} ${v.name.padEnd(11)} mono, same length+rate, on pitch, time-locked`,
      out.numberOfChannels === 1 && out.length === n && out.sampleRate === SR && Math.abs(cents) < 35 && Math.abs(lag) <= (v.octaves < 0 ? 5 : 2) && y.every(Number.isFinite),
      `${cents.toFixed(0)} cents, lag ${lag.toFixed(2)} ms`);
  }
  // the 5 leading seconds of silence must stay silent: nothing may bleed in front of the take
  const first = await harmonyVoiceBuffer(ctx, src, { mode: 'key', key: 'C', scale: 'Major', degrees: 2, octaves: 0, semitones: 4 });
  let pre = 0; const fy = first.getChannelData(0); for (let i = 0; i < lead.length - 480; i++) pre = Math.max(pre, Math.abs(fy[i]));
  ok('nothing is rendered ahead of the original take (silent lead-in stays silent)', pre < 1e-3, `peak ${pre.toExponential(1)}`);

  // a take with no pitch (noise) still returns a same-length voice instead of failing
  const noise = new Float32Array(SR); let sd = 3; for (let i = 0; i < SR; i++) { sd = (sd * 16807) % 2147483647; noise[i] = .08 * (sd / 2147483647 * 2 - 1) }
  const nb = await harmonyVoiceBuffer(ctx, { numberOfChannels: 1, length: SR, sampleRate: SR, duration: 1, getChannelData: () => noise }, { mode: 'key', key: 'C', scale: 'Major', degrees: 2, octaves: 0, semitones: 4 });
  ok('unpitched take falls back gracefully', nb.length === SR && nb.getChannelData(0).every(Number.isFinite));

  console.log(fail ? `\n${fail} FAILED` : '\nall harmony engine tests passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERROR', e); process.exit(2); });
