// Metering maths (src/metering.ts). Compile first:
//   tsc --ignoreConfig src/metering.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   node tests/test-metering.cjs
const M = require('/tmp/t/metering.js');
let fail = 0; const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' — ' + d : '')); if (!ok) fail++; };
const SR = 48000, N = 2048;
const sine = (f, a, ph = 0) => Float32Array.from({ length: N }, (_, i) => a * Math.sin(2 * Math.PI * f * i / SR + ph));
const near = (a, b, t) => Math.abs(a - b) <= t;

// blockStats: sine RMS = A/sqrt(2); peak only counted in the "fresh" part
{
  const s = sine(1000, 0.5), st = M.newBlockStats(); M.blockStats(s, s, 0, st);
  check('RMS of 0.5 sine = -9.03 dBFS', near(M.powerToDb(st.msL), -9.03, 0.1), M.powerToDb(st.msL).toFixed(2));
  check('peak = 0.5', near(st.peakL, 0.5, 1e-3));
  const q = new Float32Array(N); q[10] = 0.9; M.blockStats(q, q, N - 100, st);
  check('peak ignores samples before the fresh region', st.peakL === 0);
}
// peak ballistics: instant attack, 20 dB / 1.7 s fall
{
  const p = new M.PeakMeter(); p.update(1, 0.016);
  check('peak attack is instant', p.db === 0);
  for (let t = 0; t < 1.7; t += 0.017) p.update(0, 0.017);
  check('peak falls ~20 dB in 1.7 s', near(p.db, -20, 0.8), p.db.toFixed(2) + ' dB');
  const h = new M.PeakMeter(20 / 1.7, 1.5); h.update(0.8, 0.016); for (let t = 0; t < 1.0; t += 0.016) h.update(0, 0.016);
  check('peak hold stays for the hold time', near(h.hold, 0.8, 1e-9));
  for (let t = 0; t < 4; t += 0.016) h.update(0, 0.016);
  check('peak hold released afterwards', h.hold < 0.2);
}
// RMS meter reaches 99 % of a step in ~300 ms
{
  const r = new M.RmsMeter(); let t = 0; while (r.ms < 0.99 && t < 2) { r.update(1, 0.01); t += 0.01; }
  check('RMS integration ~300 ms to 99 %', t > 0.25 && t < 0.4, (t * 1000).toFixed(0) + ' ms');
}
// clip latch
{
  const c = new M.ClipLatch();
  check('no clip below threshold', c.update(0.99) === false && !c.clipped);
  check('first clip trips once', c.update(1.0) === true && c.clipped);
  check('second clip does not re-trip', c.update(1.0) === false && c.hits === 2);
  c.update(0); check('latched until reset', c.clipped); c.reset(); check('reset clears', !c.clipped && c.hits === 0);
  check('NaN counts as clip', new M.ClipLatch().update(NaN) === true);
}
// correlation
{
  const run = (l, r) => { const c = new M.CorrelationMeter(), st = M.newBlockStats(); for (let i = 0; i < 40; i++) { M.blockStats(l, r, 0, st); c.update(st, 0.016); } return c.value; };
  const a = sine(440, 0.5), inv = a.map(v => -v), other = sine(1234, 0.5, 1);
  check('identical channels -> +1', near(run(a, a), 1, 1e-6));
  check('inverted channels -> -1', near(run(a, inv), -1, 1e-6));
  check('unrelated tones -> ~0', Math.abs(run(a, other)) < 0.15, run(a, other).toFixed(3));
  check('silence -> 0', run(new Float32Array(N), new Float32Array(N)) === 0);
}
// loudness windows
{
  const l = new M.LoudnessMeter(), e = Math.pow(10, (-14 + 0.691) / 10);
  for (let i = 0; i < 300; i++) l.push(e, 0.016);
  check('steady energy -> -14 LUFS (M and S)', near(l.momentary, -14, 0.01) && near(l.shortTerm, -14, 0.01), l.momentary.toFixed(2));
  for (let i = 0; i < 30; i++) l.push(e * 10, 0.016); // last ~0.48 s is 10 dB louder
  check('momentary reacts faster than short-term', l.momentary > l.shortTerm + 3, `M ${l.momentary.toFixed(1)} S ${l.shortTerm.toFixed(1)}`);
  check('silence -> -Infinity', new M.LoudnessMeter().momentary === -Infinity);
}
// spectrum: Hann-windowed DFT of a 1 kHz sine at 0.5 (what Meyda's amplitudeSpectrum returns), bins scaled to sine amplitude
{
  const x = sine(1000, 0.5), amp = new Float32Array(N / 2);
  for (let k = 0; k < N / 2; k++) { let re = 0, im = 0; for (let n = 0; n < N; n++) { const w = 0.5 - 0.5 * Math.cos(2 * Math.PI * n / (N - 1)), v = x[n] * w, a = 2 * Math.PI * k * n / N; re += v * Math.cos(a); im -= v * Math.sin(a); } amp[k] = Math.hypot(re, im) * M.hannAmplitudeScale(N); }
  const bars = new Float32Array(48); M.logBars(amp, SR, N, 30, 18000, bars);
  const top = bars.indexOf(Math.max(...bars)), centreHz = 30 * Math.pow(18000 / 30, (top + 0.5) / 48);
  check('peak bar sits at 1 kHz', centreHz > 800 && centreHz < 1250, centreHz.toFixed(0) + ' Hz');
  check('peak bar reads ~ -6 dBFS (0.5 sine)', near(Math.max(...bars), -6, 1.2), Math.max(...bars).toFixed(2));
  const bands = new Float32Array(M.TONAL_BANDS.length); M.bandLevels(amp, SR, N, bands);
  const loud = bands.indexOf(Math.max(...bands));
  check('tonal balance: 1 kHz lands in "Mid"', M.TONAL_BANDS[loud].name === 'Mid', M.TONAL_BANDS[loud].name);
  check('tonal balance: band power ~ sine power (-9.03 dB)', near(bands[loud], -9.03, 0.6), bands[loud].toFixed(2));
  const cur = new Float32Array(48).fill(-20); M.smoothBars(cur, new Float32Array(48).fill(-90), 0.5, 28);
  check('bars fall at a limited rate', near(cur[0], -34, 0.01), cur[0].toFixed(2));
}
console.log(fail ? `\n${fail} FAILED` : '\nall metering tests passed'); process.exit(fail ? 1 : 0);
