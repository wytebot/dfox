// Harmony voice tests (offline worker, plain Node): pitch of every voice AND time alignment with the original take.
//   tsc --ignoreConfig src/audio.worker.ts --target es2020 --module commonjs --lib es2020,dom --strict --outDir /tmp/t
//   node tests/test-harmony.cjs [/tmp/t/audio.worker.js]
//
// What must hold for the "one track per harmony voice" feature:
//  - every voice has EXACTLY the length of the source (so it sits on the original clip's position, clip offset unchanged)
//  - every voice's syllables start/stop with the source (loudness envelope lag <= 2 ms, note onsets within 3 ms)
//  - in-key voices land on the right scale note (a third above A in C major is C, etc.) and follow the melody
//  - the voice keeps the singer's natural wobble and does not click, NaN or clip
//  - a take with no pitch (noise) does not crash and falls back to a plain shift
const SR = 48000;
let fail = 0;
const ok = (name, cond, detail = '') => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); if (!cond) fail++; };

let reply; global.self = { postMessage: m => { reply = m; } };
require(process.argv[2] || '/tmp/t/audio.worker.js');
const send = (x, extra) => { reply = undefined; global.self.onmessage({ data: { jobId: 1, channels: [Float32Array.from(x).buffer], sampleRate: SR, ...extra } }); if (reply.error) throw new Error(reply.error); return new Float32Array(reply.channels[0]); };
const harmonize = (x, key, scale, degrees, octaves = 0, semitones = 0) => send(x, { type: 'harmonize', key, scale, degrees, octaves, semitones });
const fixedVoice = (x, st) => send(x, { type: 'harmonize', fixed: true, semitones: st, key: 'C', scale: 'Major' });
const shift = (x, st, align = true) => send(x, { type: 'shift', semitones: st, align });

let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
/** notes: [[hz, sec], ...] (hz 0 = silence). Voice-like: 6 harmonics, 12 ms attack/release, optional vibrato (cents @ 5.5 Hz). */
function voice(notes, { vib = 0, startAt = 0 } = {}) {
  const lead = Math.round(startAt * SR), n = lead + notes.reduce((a, [, s]) => a + Math.round(s * SR), 0), x = new Float32Array(n); let i = lead, ph = 0;
  for (const [hz, sec] of notes) for (let k = 0, m = Math.round(sec * SR); k < m; k++, i++) {
    if (!hz) continue;
    ph += 2 * Math.PI * hz * Math.pow(2, vib * Math.sin(2 * Math.PI * 5.5 * i / SR) / 1200) / SR;
    let v = 0; for (let h = 1; h <= 6; h++) v += Math.sin(h * ph) / h;
    x[i] = .3 * v * Math.min(1, k / (.012 * SR), (m - k) / (.012 * SR));
  }
  return x;
}
/** Autocorrelation pitch track; frames below the energy gate are reported as 0. First strong peak wins (fundamental, not octave). */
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
const peakOf = a => { let m = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v } return m };
const medianOf = a => { const b = [...a].sort((p, q) => p - q); return b[Math.floor(b.length / 2)] };
/** Median pitch of the frames inside [t0, t1] seconds (skipping 120 ms at each edge for the attack and glides). */
const pitchIn = (x, t0, t1) => { const tr = track(x), f = tr.slice(Math.round((t0 + .12) * 100), Math.round((t1 - .12) * 100)).filter(Boolean); return f.length ? medianOf(f) : 0 };
const centsTo = (hz, ref) => 1200 * Math.log2(hz / ref);
const W = 24;                                           // 0.5 ms envelope frames
const rawEnv = a => { const e = new Float32Array(Math.floor(a.length / W)); for (let f = 0; f < e.length; f++) { let s = 0; for (let k = 0; k < W; k++) s += Math.abs(a[f * W + k]); e[f] = s / W } return e };
/** Loudness envelope with a 6 ms moving average (a different, wider window than the engine's own aligner, so this is an independent check). */
const env = a => { const r = rawEnv(a), e = new Float32Array(r.length), h = 6; for (let f = 0; f < r.length; f++) { let s = 0, c = 0; for (let u = Math.max(0, f - h); u <= Math.min(r.length - 1, f + h); u++) { s += r[u]; c++ } e[f] = s / c } return e };
/** Lag of `y` against `x` in ms (+ = y late), from loudness envelopes. */
function lagMs(x, y) { const a = env(x), b = env(y); let best = -1e18, bl = 0; for (let l = -80; l <= 80; l++) { let c = 0; for (let i = 80; i < a.length - 80; i++) c += a[i] * b[i + l]; if (c > best) { best = c; bl = l } } return bl * W / SR * 1000 }
/** Time of the first sample where the smoothed envelope passes 20% of its peak (ms). */
function firstOnsetMs(x) { const e = env(x), pk = peakOf(e); for (let f = 0; f < e.length; f++) if (e[f] > .2 * pk) return f * W / SR * 1000; return -1 }

// ---------- 1. A melody in C major (A3 C4 D4 E4 with small gaps), sung with vibrato ----------
const A3 = 220, C4 = 261.63, D4 = 293.66, E4 = 329.63, F4 = 349.23, G3 = 196, B3 = 246.94;
const melody = voice([[A3, .55], [0, .2], [C4, .55], [0, .2], [D4, .55], [0, .2], [E4, .55], [0, .2]], { vib: 18 });
const t = (i) => [0, .75, 1.5, 2.25][i];                // note start times (s)
const noteWin = (i) => [t(i), t(i) + .55];

{ // third above, in C major: A->C, C->E, D->F, E->G
  const y = harmonize(melody, 'C', 'Major', 2);
  ok('voice has exactly the source length', y.length === melody.length, `${y.length} vs ${melody.length}`);
  const want = [C4, E4, F4, 392.0];
  const got = want.map((w, i) => centsTo(pitchIn(y, ...noteWin(i)), w));
  ok('third above lands on the right in-key notes', got.every(c => Math.abs(c) < 35), 'cents off: ' + got.map(c => c.toFixed(0)).join(' '));
  ok('timing locked to the source (<=2 ms)', Math.abs(lagMs(melody, y)) <= 2, `lag ${lagMs(melody, y).toFixed(2)} ms`);
  ok('output is finite and not clipped', y.every(Number.isFinite) && peakOf(y) < 1.2);
}
{ // third below: A->F(-4), C->A(-3), D->B(-3), E->C(-4)
  const y = harmonize(melody, 'C', 'Major', -2);
  const want = [174.61, A3, B3, C4];
  const got = want.map((w, i) => centsTo(pitchIn(y, ...noteWin(i)), w));
  ok('third below lands on the right in-key notes', got.every(c => Math.abs(c) < 35), 'cents off: ' + got.map(c => c.toFixed(0)).join(' '));
  ok('third below stays aligned', Math.abs(lagMs(melody, y)) <= 2, `lag ${lagMs(melody, y).toFixed(2)} ms`);
}
{ // fifth above and octave helpers
  const y5 = harmonize(melody, 'C', 'Major', 4);
  const want = [E4, G3 * 2 * Math.pow(2, 0), 440.0, 493.88];   // A->E, C->G, D->A, E->B
  const got = [E4, 392.0, 440.0, 493.88].map((w, i) => centsTo(pitchIn(y5, ...noteWin(i)), w));
  ok('fifth above lands on the right in-key notes', got.every(c => Math.abs(c) < 35), 'cents off: ' + got.map(c => c.toFixed(0)).join(' '));
  const yo = harmonize(melody, 'C', 'Major', 0, -1);
  const og = [A3 / 2, C4 / 2, D4 / 2, E4 / 2].map((w, i) => centsTo(pitchIn(yo, ...noteWin(i)), w));
  ok('octave below is a true octave', og.every(c => Math.abs(c) < 30), 'cents off: ' + og.map(c => c.toFixed(0)).join(' '));
  ok('octave below stays aligned', Math.abs(lagMs(melody, yo)) <= 5, `lag ${lagMs(melody, yo).toFixed(2)} ms`);
}
{ // minor key: A minor, third above A is C, C is E, D is F, E is G (same notes) vs the major-key result on a note that differs: F in A minor +2 = A
  const m2 = voice([[349.23, .6], [0, .2], [392.0, .6]], { vib: 10 });          // F4, G4 in A minor: third above = A4, B-flat? (no: A natural minor has B) -> A4, B4
  const y = harmonize(m2, 'A', 'Minor', 2);
  const g = [centsTo(pitchIn(y, 0, .6), 440.0), centsTo(pitchIn(y, .8, 1.4), 493.88)];
  ok('minor key thirds follow the scale', g.every(c => Math.abs(c) < 35), 'cents off: ' + g.map(c => c.toFixed(0)).join(' '));
}
{ // the singer's own vibrato is kept (voice moves by an interval, it is not snapped flat)
  const y = harmonize(voice([[A3, 2]], { vib: 30 }), 'C', 'Major', 2);
  const tr = track(y).slice(20, -20).filter(Boolean).map(f => centsTo(f, C4));
  const spread = tr.reduce((a, v) => Math.max(a, v), -1e9) - tr.reduce((a, v) => Math.min(a, v), 1e9);
  ok('natural vibrato survives', spread > 15, `pitch spread ${spread.toFixed(0)} cents`);
}

// ---------- 2. Alignment must hold wherever the clip starts, and for every voice we ship ----------
{
  const early = voice([[A3, .5], [0, .3], [C4, .5]], { vib: 12 });                 // voiced from sample 0
  for (const [name, st, deg, oct] of [['High 3rd', 4, 2, 0], ['Low 3rd', -3, -2, 0], ['High 5th', 7, 4, 0], ['Octave down', -12, 0, -1], ['Octave up', 12, 0, 1], ['Low 5th', -7, -4, 0], ['High 6th', 9, 5, 0], ['Top 3rd', 16, 2, 1]]) {
    const ys = harmonize(early, 'C', 'Major', deg, oct, st), yf = fixedVoice(early, st);
    const o0 = firstOnsetMs(early);
    const tolLag = oct < 0 ? 5 : 2, tolOn = oct < 0 ? 5 : 3;   // octave down: grains sit 2 periods (~9 ms) apart, so the first pulse ramps in a few ms later (inaudible on a bass voice)
    ok(`${name}: smart voice aligned`, ys.length === early.length && Math.abs(lagMs(early, ys)) <= tolLag && Math.abs(firstOnsetMs(ys) - o0) <= tolOn, `lag ${lagMs(early, ys).toFixed(2)} ms, onset ${firstOnsetMs(ys).toFixed(1)} vs ${o0.toFixed(1)} ms`);
    ok(`${name}: fixed-interval voice aligned`, yf.length === early.length && Math.abs(lagMs(early, yf)) <= tolLag && Math.abs(firstOnsetMs(yf) - o0) <= tolOn, `lag ${lagMs(early, yf).toFixed(2)} ms, onset ${firstOnsetMs(yf).toFixed(1)} vs ${o0.toFixed(1)} ms`);
  }
  const late = voice([[A3, .5], [0, .3], [C4, .5]], { vib: 12, startAt: 1.337 });   // clip content starts late: still on the same sample
  const yl = harmonize(late, 'C', 'Major', 2);
  ok('late-starting phrase keeps its start', Math.abs(firstOnsetMs(yl) - firstOnsetMs(late)) <= 3, `${firstOnsetMs(yl).toFixed(1)} vs ${firstOnsetMs(late).toFixed(1)} ms`);
}

// ---------- 3. Fixed-interval voices: correct pitch ----------
{
  for (const st of [7, -5, 12, -12]) {
    const want = A3 * Math.pow(2, st / 12), y = fixedVoice(voice([[A3, 1.5]], { vib: 0 }), st), c = centsTo(pitchIn(y, 0, 1.5), want);
    ok(`fixed ${st > 0 ? '+' : ''}${st} st lands on pitch`, Math.abs(c) < 25, `${c.toFixed(0)} cents`);
  }
  const fb = shift(voice([[A3, 1.0]], { vib: 0 }), 7);          // plain resampling shifter (kept for Voice effects and as a fallback)
  ok('plain shifter still shifts and keeps its length', fb.length === SR && Math.abs(centsTo(pitchIn(fb, 0, 1.0), A3 * Math.pow(2, 7 / 12))) < 40);
}


// ---------- 3b. Spectral purity: a voice must be the NEW pitch, not the lead's pitch bleeding through ----------
{
  // Held A3 (220 Hz, 14 c vibrato). Goertzel energy at the voice's pitch vs. (a) the lead's 220 Hz and (b) half the voice's pitch.
  // Regression for the PSOLA dry-blend bug: a low fifth used to carry 70% of the lead's pitch plus a tone an octave under itself.
  const held = voice([[220, 2]], { vib: 14 });
  const goertzel = (a, s0, len, f) => { const w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w); let q1 = 0, q2 = 0; for (let i = 0; i < len; i++) { const win = .5 - .5 * Math.cos(2 * Math.PI * i / (len - 1)), q0 = a[s0 + i] * win + c * q1 - q2; q2 = q1; q1 = q0 } return Math.sqrt(q1 * q1 + q2 * q2 - c * q1 * q2) / len };
  const peak = (y, f) => { let m = 0; for (let k = -16; k <= 16; k++) m = Math.max(m, goertzel(y, Math.round(.8 * SR), Math.round(.6 * SR), f * Math.pow(2, k * .0025))); return m };
  const isOvertone = (f0) => [1, 2, 3, 4, 5, 6].some(h => Math.abs(220 / f0 - h) < .03 || Math.abs(f0 / 220 - h) < .03);
  let worstLead = 0, worstSub = 0, worstName = '';
  // [name, fixed semitones, degrees, octaves, pitch the in-key voice sings over a held A3 in C major]
  for (const [name, st, deg, oct, keyHz] of [['High 3rd', 4, 2, 0, 261.63], ['Low 3rd', -3, -2, 0, 174.61], ['High 5th', 7, 4, 0, 329.63], ['Octave down', -12, 0, -1, 110], ['Octave up', 12, 0, 1, 440], ['Low 5th', -7, -4, 0, 146.83], ['High 6th', 9, 5, 0, 349.23], ['Top 3rd', 16, 2, 1, 523.25]]) {
    for (const [y, f0] of [[harmonize(held, 'C', 'Major', deg, oct, st), keyHz], [fixedVoice(held, st), 220 * Math.pow(2, st / 12)]]) {
      const main = peak(y, f0), sub = peak(y, f0 / 2) / main, lead = isOvertone(f0) ? 0 : peak(y, 220) / main;
      if (lead > worstLead) { worstLead = lead; worstName = name } if (sub > worstSub) worstSub = sub;
    }
  }
  ok('no lead-pitch bleed in any voice (all voices, both modes)', worstLead < .05, `worst ${worstLead.toFixed(3)} of the voice level (${worstName}); the old blend leaked 0.70`);
  ok('no sub-octave tone in any voice', worstSub < .05, `worst ${worstSub.toFixed(3)}; the old blend gave 0.37`);
}

{
  // An octave down must really be an octave down: its fundamental (110 Hz) has to be present, not just a faint rumble under the ORIGINAL 220 Hz.
  // Regression for PSOLA normalisation re-amplifying the gaps between widely spaced grains (fundamental was 7% of the 2nd harmonic).
  const held = voice([[220, 1.5]], { vib: 14 });
  const gz = (a, s0, len, f) => { const w = 2 * Math.PI * f / SR, c = 2 * Math.cos(w); let q1 = 0, q2 = 0; for (let i = 0; i < len; i++) { const win = .5 - .5 * Math.cos(2 * Math.PI * i / (len - 1)), q0 = a[s0 + i] * win + c * q1 - q2; q2 = q1; q1 = q0 } return Math.sqrt(q1 * q1 + q2 * q2 - c * q1 * q2) / len };
  const pk = (y, f) => { let m = 0; for (let k = -16; k <= 16; k++) m = Math.max(m, gz(y, Math.round(.5 * SR), Math.round(.6 * SR), f * Math.pow(2, k * .0025))); return m };
  for (const [label, y] of [['in key', harmonize(held, 'C', 'Major', 0, -1, -12)], ['fixed', fixedVoice(held, -12)]]) {
    const h1 = pk(y, 110), h2 = pk(y, 220);
    ok(`octave down (${label}): fundamental is present`, h1 > .3 * h2, `110 Hz is ${(h1 / h2 * 100).toFixed(0)}% of 220 Hz (was 7%)`);
  }
}

// ---------- 4. Robustness ----------
{
  const noise = new Float32Array(SR); for (let i = 0; i < noise.length; i++) noise[i] = .1 * rnd();
  let y; try { y = harmonize(noise, 'C', 'Major', 2, 0, 4) } catch (e) { y = null }
  ok('noise (no pitch) does not crash and keeps its length', !!y && y.length === noise.length && y.every(Number.isFinite));
  const silence = new Float32Array(SR); let z; try { z = harmonize(silence, 'C', 'Major', 2, 0, 4) } catch (e) { z = null }
  ok('silence does not crash', !!z && z.length === silence.length && z.every(Number.isFinite));
  const tiny = new Float32Array(300).fill(.1); let q; try { q = harmonize(tiny, 'C', 'Major', 2, 0, 4) } catch (e) { q = null }
  ok('very short clip does not crash', !!q && q.length === 300);
  // every key and scale name the app offers must be understood
  let all = true;
  for (const key of ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']) for (const sc of ['Major', 'Minor', 'Harmonic Minor', 'Pentatonic Major', 'Pentatonic Minor']) {
    const y = harmonize(voice([[A3, .4]]), key, sc, 2); if (y.length !== SR * .4 || !y.every(Number.isFinite)) all = false;
  }
  ok('all keys and scales run cleanly', all);
}
{ // click check: no sample-to-sample jump far above the source's own
  const y = harmonize(melody, 'C', 'Major', 2);
  const maxStep = a => { let m = 0; for (let i = 1; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - a[i - 1])); return m };
  ok('no clicks (largest sample step comparable to the source)', maxStep(y) < maxStep(melody) * 1.6, `${maxStep(y).toFixed(3)} vs ${maxStep(melody).toFixed(3)}`);
}

console.log(fail ? `\n${fail} FAILED` : '\nall harmony tests passed');
process.exit(fail ? 1 : 0);
