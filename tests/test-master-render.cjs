// Loudness-targeting orchestration (src/masterRender.ts) with the real limiter worklet core standing in for the offline pass.
//   tsc --ignoreConfig src/masterRender.ts src/mastering.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   node tests/test-master-render.cjs        (expects compiled output in /tmp/t)
const fs = require('fs'), path = require('path');
const { masterToTarget } = require('/tmp/t/masterRender.js');
const { measureLoudness } = require('/tmp/t/mastering.js');
const mod = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '..', 'public', 'dfox-limiter.worklet.js'), 'utf8'))(mod);
const { LookaheadLimiter } = mod.exports;
const SR = 48000; let fail = 0;
const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' — ' + d : '')); if (!ok) fail++; };
const buf = chs => ({ numberOfChannels: chs.length, length: chs[0].length, sampleRate: SR, getChannelData: i => chs[i] });
function mix(amp, sec = 12) { // chord-ish stereo program with transient peaks
  const n = SR * sec, L = new Float32Array(n), R = new Float32Array(n); let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR, kick = (i % 24000) < 900 ? Math.exp(-(i % 24000) / 250) * 1.8 * Math.sin(2 * Math.PI * 60 * t) : 0;
    const body = 0.5 * Math.sin(2 * Math.PI * 220 * t) + 0.3 * Math.sin(2 * Math.PI * 330 * t) + 0.15 * rnd();
    L[i] = amp * (body + kick); R[i] = amp * (0.9 * body + kick);
  }
  return buf([L, R]);
}
const limitWith = (pre, ceilDb) => async gainDb => {
  const g = Math.pow(10, gainDb / 20), lim = new LookaheadLimiter(SR, { ceilingDb: ceilDb }), lat = lim.latencySamples, n = pre.length;
  const inp = [0, 1].map(c => { const x = new Float32Array(n + lat); for (let i = 0; i < n; i++) x[i] = pre.getChannelData(c)[i] * g; return x; });
  const out = inp.map(() => new Float32Array(n + lat));
  lim.process(inp, out, n + lat);
  return buf(out.map(o => o.slice(lat)));
};
(async () => {
  for (const [name, amp, target] of [['quiet mix -> -14', 0.12, -14], ['hot mix -> -14', 0.9, -14], ['quiet mix -> -9 (hard)', 0.12, -9], ['peaky mix -> -10 (limiter works)', 0.45, -10]]) {
    const pre = mix(amp), res = await masterToTarget(pre, { targetLufs: target, ceilingDbTP: -1 }, limitWith(pre, -1));
    console.log(`   ${name}: before ${res.before.integratedLufs.toFixed(1)} LUFS -> ${res.report.integratedLufs.toFixed(2)} LUFS, ${res.report.truePeakDbTP.toFixed(2)} dBTP, gain ${res.gainDb.toFixed(1)} dB, ${res.passes} passes${res.capped ? ', capped' : ''}`);
    const re = measureLoudness([res.buffer.getChannelData(0), res.buffer.getChannelData(1)], SR);
    check(name + ': true peak <= -1 dBTP', re.truePeakDbTP <= -1 + 0.01, re.truePeakDbTP.toFixed(3));
    if (!res.capped) check(name + ': within 0.5 LU of target', Math.abs(re.integratedLufs - target) <= 0.5, re.integratedLufs.toFixed(2));
    check(name + ': reported == measured', Math.abs(res.report.integratedLufs - re.integratedLufs) < 0.05);
  }
  // no target: ceiling only, no gain
  const pre = mix(0.9), res = await masterToTarget(pre, { ceilingDbTP: -0.3 }, limitWith(pre, -0.3));
  check('no target: gain 0 and ceiling -0.3 held', res.gainDb === 0 && res.report.truePeakDbTP <= -0.3 + 0.01, res.report.truePeakDbTP.toFixed(3));
  // silence is returned untouched
  const sil = buf([new Float32Array(SR), new Float32Array(SR)]), rs = await masterToTarget(sil, { targetLufs: -14, ceilingDbTP: -1 }, async () => sil);
  check('silence: no gain, no crash', rs.gainDb === 0);
  console.log(fail ? `\n${fail} FAILED` : '\nall master-render tests passed'); process.exit(fail ? 1 : 0);
})();
