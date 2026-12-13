// Vocal leveler (Auto Balance) tests, offline worker in plain Node.
//   tsc --ignoreConfig src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   node tests/test-level-voice.cjs
const SR = 48000;
let fail = 0;
const ok = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!cond) fail++; };
let reply; global.self = { postMessage: m => { reply = m; } };
require(process.argv[2] || '/tmp/t/audio.worker.js');
const run = (x, strength = 85) => { reply = undefined; global.self.onmessage({ data: { jobId: 1, type: 'level', channels: [Float32Array.from(x).buffer], sampleRate: SR, strength } }); if (reply.error) throw new Error(reply.error); return new Float32Array(reply.channels[0]); };
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
const rms = (x, a, b) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return Math.sqrt(e / (b - a)); };
const db = v => 20 * Math.log10(v);
/** segments: [seconds, amplitude]; amplitude 0 = room noise only */
function build(segs, noise = 0.002) {
  const n = segs.reduce((a, [s]) => a + Math.round(s * SR), 0), x = new Float32Array(n), marks = []; let i = 0, ph = 0;
  for (const [sec, amp] of segs) { const m = Math.round(sec * SR), start = i; for (let k = 0; k < m; k++, i++) { ph += 2 * Math.PI * 220 / SR; let v = 0; for (let h = 1; h <= 5; h++) v += Math.sin(h * ph) / h; x[i] = amp * v + noise * rnd(); } marks.push([start, i]); }
  return { x, marks };
}

// 1. loud and quiet phrases are pulled together
{
  const { x, marks } = build([[1, .30], [1, .06], [1, .25], [1, .08], [1, .20]]);
  const y = run(x), trim = ([a, b]) => [a + SR * .15, b - SR * .15];
  const before = marks.map(m => db(rms(x, ...trim(m)))), after = marks.map(m => db(rms(y, ...trim(m))));
  const spread = a => Math.max(...a) - Math.min(...a);
  ok('loudness spread between phrases shrinks a lot', spread(after) < spread(before) * 0.4, `${spread(before).toFixed(1)} dB -> ${spread(after).toFixed(1)} dB`);
  ok('quiet phrase is lifted', after[1] > before[1] + 4, `${before[1].toFixed(1)} -> ${after[1].toFixed(1)} dB`);
  ok('loud phrase is turned down', after[0] < before[0] - 1.5, `${before[0].toFixed(1)} -> ${after[0].toFixed(1)} dB`);
  const overall = db(rms(y, 0, y.length)) - db(rms(x, 0, x.length));
  ok('overall level stays in the same place (within 4 dB)', Math.abs(overall) < 4, `${overall.toFixed(1)} dB`);
  let p = 0; for (const v of y) p = Math.max(p, Math.abs(v)); ok('no NaN and no runaway peaks', Number.isFinite(p) && p < 1.5, `peak ${p.toFixed(2)}`);
}
// 2. words inside one phrase: a sudden loud syllable is tamed, a dip is filled
{
  const { x, marks } = build([[.6, .15], [.12, .45], [.6, .15], [.12, .04], [.6, .15]]);
  const y = run(x), mid = m => [m[0] + (m[1] - m[0]) * .25, m[1] - (m[1] - m[0]) * .25];
  const spikeB = db(rms(x, ...mid(marks[1]))) - db(rms(x, ...mid(marks[0]))), spikeA = db(rms(y, ...mid(marks[1]))) - db(rms(y, ...mid(marks[0])));
  const dipB = db(rms(x, ...mid(marks[3]))) - db(rms(x, ...mid(marks[2]))), dipA = db(rms(y, ...mid(marks[3]))) - db(rms(y, ...mid(marks[2])));
  ok('a syllable that jumps out is brought closer', spikeA < spikeB - 3, `${spikeB.toFixed(1)} -> ${spikeA.toFixed(1)} dB above neighbours`);
  ok('a syllable that drops out is brought closer', dipA > dipB + 3, `${dipB.toFixed(1)} -> ${dipA.toFixed(1)} dB below neighbours`);
}
// 3. room noise between phrases is not boosted
{
  const { x, marks } = build([[1, .25], [1, 0], [1, .25]], .003);
  const y = run(x), q = marks[1], gainDb = db(rms(y, q[0] + SR * .3, q[1] - SR * .3)) - db(rms(x, q[0] + SR * .3, q[1] - SR * .3));
  ok('noise-only gap gets no boost', gainDb < 1, `${gainDb.toFixed(2)} dB`);
}
// 4. an already even voice is left almost alone
{
  const { x } = build([[3, .2]]);
  const y = run(x); let d = 0, e = 0; for (let i = SR * .3; i < x.length - SR * .3; i++) { d += (y[i] - x[i]) ** 2; e += x[i] ** 2 }
  ok('steady voice is nearly untouched', db(Math.sqrt(d / e)) < -20, `${db(Math.sqrt(d / e)).toFixed(1)} dB difference`);
}
// 5. amount 0 = bypass, tiny clip = safe
{
  const { x } = build([[1, .3], [1, .05]]), y = run(x, 0); let same = true; for (let i = 0; i < x.length; i++) if (y[i] !== x[i]) { same = false; break }
  ok('amount 0 returns the audio unchanged', same);
  const t = run(new Float32Array(500).fill(.1)); ok('very short clip passes through', t.length === 500);
}
console.log(fail ? `\n${fail} FAILED` : '\nall leveler tests passed'); process.exit(fail ? 1 : 0);
