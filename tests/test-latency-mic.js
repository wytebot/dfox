// Run after compiling src/latency.ts and src/micMatch.ts (and src/plugins.ts) to /tmp/t.
const L = require('/tmp/t/latency.js');
const M = require('/tmp/t/micMatch.js');
const SR = 48000; let fail = 0;
const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' — ' + d : '')); if (!ok) fail++; };
let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// ---- Round-trip estimation ----
function captureWithClicks(trueDelay, captureStart, clickTimes, noise = 0.004, sec = 4) {
  const x = new Float32Array(Math.round(sec * SR));
  for (let i = 0; i < x.length; i++) x[i] = noise * rnd();
  for (const t of clickTimes) {
    const arrive = t + trueDelay + (rnd() * 0.0004); // sub-millisecond jitter
    const i0 = Math.round((arrive - captureStart) * SR);
    for (let k = 0; k < Math.round(0.012 * SR); k++) {
      const j = i0 + k; if (j < 0 || j >= x.length) continue;
      x[j] += 0.8 * Math.sin(2 * Math.PI * 2000 * k / SR) * Math.exp(-k / (0.004 * SR));
    }
  }
  return x;
}
const captureStart = 0.9, clicks = [1.0, 1.5, 2.0, 2.5, 3.0, 3.5];
for (const trueMs of [23, 137, 290]) {
  const x = captureWithClicks(trueMs / 1000, captureStart, clicks);
  const r = L.estimateRoundTrip(x, SR, captureStart, clicks);
  check(`round trip ${trueMs} ms recovered within 1.5 ms`, Math.abs(r.delaySec * 1000 - trueMs) < 1.5, `${(r.delaySec * 1000).toFixed(2)} ms, hits ${r.hits}`);
}
{
  const x = captureWithClicks(0.12, captureStart, clicks);
  let threw = false; try { L.estimateRoundTrip(new Float32Array(SR), SR, captureStart, clicks) } catch { threw = true }
  check('silent capture is rejected (no false timing)', threw);
}
// ---- Mic matching ----
// A voice-like source: harmonic tone with speech-like on/off phrases.
function voice(sec = 6) {
  const n = Math.round(sec * SR), x = new Float32Array(n);
  let lp = 0, ph = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, env = (Math.floor(t * 2.5) % 2 === 0) ? 1 : 0.03;
    const f0 = 170 * (1 + 0.02 * Math.sin(2 * Math.PI * 5.2 * t));
    ph += 2 * Math.PI * f0 / SR;
    let s = 0; for (let h = 1; h <= 24; h++) s += Math.sin(h * ph) / Math.pow(h, 0.9);
    lp = 0.85 * lp + 0.15 * rnd(); // aspiration noise, low-passed
    const r = rnd(), air = r - prev; prev = r; // breath and sibilance above 4 kHz
    x[i] = env * (0.12 * s + 0.04 * lp + 0.012 * air);
  }
  return x;
}
// Mechanism test: the reference is the same voice without a mic colour. Matching a coloured take
// to that reference must undo the colour. (Production uses the editable TARGET_DB instead.)
const phoneColour = [-3, 0, -2, 0, 0, +4, -2, -3];
const reference = M.bandLevelsDb(voice(), SR);
const dirty = M.applyBandGains(voice(), SR, phoneColour);
const before = M.bandLevelsDb(dirty, SR);
const errBefore = M.balanceError(before, reference);
const res = M.matchMic([dirty], SR, reference);
const after = M.bandLevelsDb(res.chans[0], SR);
const errAfter = M.balanceError(after, reference);
check('coloured take moves toward its reference balance by ≥ 50%', errAfter <= errBefore * 0.5, `${errBefore.toFixed(2)} dB → ${errAfter.toFixed(2)} dB`);
check('residual error after matching is under 1.5 dB', errAfter < 1.5, errAfter.toFixed(2));
console.log('   before', before.map(v=>v.toFixed(1)).join(' '), '\n   after ', after.map(v=>v.toFixed(1)).join(' '), '\n   gains ', res.gains.map(v=>v.toFixed(1)).join(' '));
const maxGain = Math.max(...res.gains.map(Math.abs));
check('correction never exceeds ±4 dB per band', maxGain <= 4.0001, maxGain.toFixed(2));
check('corrected output is finite', res.chans[0].every(Number.isFinite));
// Production default is also exercised, so it cannot silently break.
const prod = M.matchMic([dirty], SR);
check('default target path runs and stays bounded', prod.gains && prod.gains.every(g => Math.abs(g) <= 4.0001) && prod.chans[0].every(Number.isFinite));
// New studio contour: warm chest, scooped boxiness, forward presence, open air.
check('TARGET_DB is the modern studio vocal contour', JSON.stringify(M.TARGET_DB) === JSON.stringify([0.5, -1.5, -2.5, -0.5, 0.5, 2.0, 1.0, 0.5]));
// Air lift: a take that is dull at 12.8 kHz gets up to +1.5 dB only when its noise floor is clean.
const dullLevels = M.TARGET_DB.map((v, i) => v + (i === 7 ? -8 : 0));
const gNoisy = M.correctionGains(dullLevels, M.TARGET_DB, -40), gUnknown = M.correctionGains(dullLevels), gClean = M.correctionGains(dullLevels, M.TARGET_DB, -55);
check('noisy / unknown take: air band never boosted', gNoisy[7] <= 0 && gUnknown[7] <= 0, `${gNoisy[7].toFixed(2)} / ${gUnknown[7].toFixed(2)}`);
check('clean take (noise < -50 dB): air lift up to +1.5 dB', gClean[7] > 0.5 && gClean[7] <= 1.5001, gClean[7].toFixed(2));
check('other bands stay within ±3.5 dB', Math.max(...gClean.slice(0, 7).map(Math.abs)) <= 3.5001);
const silent = M.matchMic([new Float32Array(SR)], SR);
check('silence passes through untouched', silent.gains === null);
// Stereo input keeps both channels and their size.
const st = M.matchMic([dirty, dirty.map(v => v * 0.5)], SR);
check('stereo take keeps two channels of equal length', st.chans.length === 2 && st.chans[0].length === dirty.length && st.chans[1].length === dirty.length);

console.log(fail ? `\n${fail} FAILED` : '\nall latency and mic-match tests passed');
process.exit(fail ? 1 : 0);
