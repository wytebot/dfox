const v = require('./vocalPro.js');
const SR = 48000; let fail = 0;
const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' — ' + d : '')); if (!ok) fail++; };
const rms = (x, a = 0, b = x.length) => { let e = 0; for (let i = a; i < b; i++) e += x[i] * x[i]; return Math.sqrt(e / (b - a)); };
const db = (r) => 20 * Math.log10(r + 1e-12);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// Phrase: 1s of 220 Hz "voice" (with 2nd harmonic), 1s silence with noise 0.01, repeated 3x (9s total is too long; use 6s).
function phrased(voiceAmp = 0.3, noiseAmp = 0.01, secs = 6) {
  const n = SR * secs, x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR, onPhrase = Math.floor(t) % 2 === 0;
    const voice = onPhrase ? voiceAmp * (Math.sin(2 * Math.PI * 220 * t) + 0.4 * Math.sin(2 * Math.PI * 440 * t)) / 1.4 : 0;
    x[i] = voice + noiseAmp * rnd();
  }
  return x;
}
// Gap region in the middle of a silent second (avoid edges), and a voiced region.
const gap = [SR * 1.45, SR * 1.75], voice = [SR * 0.3, SR * 0.7];

// --- Cleanup ---
const src = phrased();
const cleaned = v.hysteresisClean([src], SR, 18)[0];
const gapBefore = db(rms(src, ...gap)), gapAfter = db(rms(cleaned, ...gap));
check('gate lowers the noise floor between phrases by ≥ 12 dB', gapBefore - gapAfter >= 12, `${(gapBefore - gapAfter).toFixed(1)} dB`);
const voiceDelta = Math.abs(db(rms(cleaned, ...voice)) - db(rms(src, ...voice)));
check('voiced sections are essentially untouched (≤ 0.5 dB change)', voiceDelta <= 0.5, `${voiceDelta.toFixed(2)} dB`);
check('gate output is finite', cleaned.every(Number.isFinite));

// Quiet take with nothing louder than the floor is left alone
const hiss = new Float32Array(SR * 2).map(() => 0.004 * rnd());
const hissOut = v.hysteresisClean([hiss], SR, 18)[0];
check('pure noise take is not modified', Math.abs(db(rms(hissOut)) - db(rms(hiss))) < 0.01);

// DC removal
const dc = new Float32Array(SR).map((_, i) => 0.2 + 0.1 * Math.sin(2 * Math.PI * 300 * i / SR));
const dcOut = v.removeDC([dc])[0];
let mean = 0; for (const s of dcOut) mean += s; mean /= dcOut.length;
check('DC offset removed', Math.abs(mean) < 1e-4, mean.toExponential(2));

// --- Power ---
// Loud section then quiet section (1 s each). Parallel compression should narrow the loud/quiet gap.
function sect(sr){const x=new Float32Array(sr*2);for(let i=0;i<x.length;i++){const amp=i<sr?0.6:0.05;x[i]=amp*(Math.sin(2*Math.PI*200*i/sr)+0.3*Math.sin(2*Math.PI*600*i/sr))/1.3}return x}
const dryS=sect(SR), compS=v.parallelCompress([sect(SR)],SR,1)[0];
const dryGap=db(rms(dryS,0.2*SR,0.4*SR))-db(rms(dryS,1.2*SR,1.4*SR));
const compGap=db(rms(compS,0.2*SR,0.4*SR))-db(rms(compS,1.2*SR,1.4*SR));
check('parallel compression narrows loud/quiet difference by ≥ 1 dB', dryGap-compGap >= 1, `${dryGap.toFixed(1)} → ${compGap.toFixed(1)} dB`);
const maxComp=Math.max(...compS.map(Math.abs));
check('parallel compression stays finite and bounded', Number.isFinite(maxComp)&&maxComp<2, maxComp.toFixed(3));

function voice1(sr){const x=new Float32Array(sr*2);for(let i=0;i<x.length;i++)x[i]=(i%200<100?0.05:0.6)*Math.sin(2*Math.PI*200*i/sr);return x}
const lifted = v.liftLevel([voice1(SR)], 0.16, 6)[0];
const liftGain = db(rms(lifted)) - db(rms(voice1(SR)));
check('level lift respects maxDb (≤ 6 dB)', liftGain <= 6.01, `${liftGain.toFixed(2)} dB`);

// --- Stereo ---
const L = new Float32Array(SR), R = new Float32Array(SR);
for (let i = 0; i < SR; i++) { const s = Math.sin(2 * Math.PI * 300 * i / SR); L[i] = s * 0.5; R[i] = s * 0.3 + 0.02 * rnd(); }
const [wl, wr] = v.widen([L, R], SR, 1);
let monoBefore = 0, monoAfter = 0;
for (let i = 0; i < SR; i++) { monoBefore += Math.abs(L[i] + R[i]); monoAfter += Math.abs(wl[i] + wr[i]); }
check('width keeps the mono sum unchanged (L+R)', Math.abs(monoAfter - monoBefore) / monoBefore < 1e-6, `${((monoAfter - monoBefore) / monoBefore * 100).toExponential(1)} %`);
const corr = (a, b) => { let s = 0, ea = 0, eb = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; ea += a[i] * a[i]; eb += b[i] * b[i]; } return s / Math.sqrt(ea * eb); };
const sideMid=(a,b)=>{let m=0,sd=0;for(let i=0;i<a.length;i++){const mi=(a[i]+b[i])/2,si=(a[i]-b[i])/2;m+=mi*mi;sd+=si*si}return sd/m};
const ratio=sideMid(wl,wr)/sideMid(L,R), want=Math.pow(1+0.55,2);
check('width scales side/mid energy by (1+0.55)² at full amount', Math.abs(ratio-want)/want < 0.01, `×${ratio.toFixed(3)} (want ×${want.toFixed(3)})`);

const mono = new Float32Array(SR * 2).map((_, i) => 0.25 * Math.sin(2 * Math.PI * 180 * i / SR) + 0.2 * Math.sin(2 * Math.PI * 1100 * i / SR) + 0.1 * rnd());
const [pl, pr] = v.widen([mono], SR, 1);
check('mono input becomes stereo with width', pl.length === mono.length && pr.length === mono.length);
check('pseudo-stereo from mono has real decorrelation (corr < 0.98; side is deliberately subtle, 0.24·amount)', corr(pl, pr) < 0.98, corr(pl, pr).toFixed(3));
{ // bass / chest must stay mono-centred: the delayed side signal is high-passed (~250 Hz)
  // RMS of the side signal: the delay is slowly modulated, so a fixed-frequency projection would lose coherence at high frequencies.
  const sideAmp = (hz) => { const n = SR, m = new Float32Array(n).map((_, i) => 0.3 * Math.sin(2 * Math.PI * hz * i / SR)); const [a, b] = v.widen([m], SR, 1);
    let e = 0; for (let i = n / 2; i < n; i++) { const sd = (a[i] - b[i]) / 2; e += sd * sd; } return Math.sqrt(e / (n / 2)); };
  const lo = sideAmp(100), hi = sideAmp(2000);
  check('mono widen keeps 100 Hz mostly centred (side @100 Hz < 50% of side @2 kHz)', lo < 0.5 * hi, `${lo.toFixed(4)} vs ${hi.toFixed(4)}`);
}
let sumErr = 0; for (let i = 0; i < mono.length; i++) sumErr = Math.max(sumErr, Math.abs(pl[i] + pr[i] - 2 * mono[i]));
check('pseudo-stereo keeps L+R = 2·mono (mono compatible, delayed side only)', sumErr < 1e-6, sumErr.toExponential(1));
const [nl] = v.widen([L, R], SR, 0);
check('width 0 is a bypass', corr(nl, L) > 0.999);

// --- Ceiling ---
const hot = new Float32Array(1000).map((_, i) => 3 * Math.sin(i / 10));
const capped = v.softCeiling([hot], 0.89)[0];
check('soft ceiling never exceeds 0.89', Math.max(...capped.map(Math.abs)) <= 0.89 + 1e-6, Math.max(...capped.map(Math.abs)).toFixed(4));
const small = new Float32Array([0.1, -0.5, 0.7]);
check('soft ceiling is transparent below the knee', v.softCeiling([small])[0].every((s, i) => s === small[i]));

// --- Full chain ---
const chain = v.polishVocal([phrased(0.3, 0.01)], { sampleRate: SR, clean: 0.8, power: 0.7, width: 0.6 });
check('full chain returns stereo output', chain.length === 2 && chain[0].length === SR * 6);
check('full chain output finite and under ceiling', chain.every(c => c.every(s => Number.isFinite(s) && Math.abs(s) <= 0.89 + 1e-6)));
const chainGap = db(rms(chain[0], ...gap));
check('full chain keeps the gaps quieter than the voice by ≥ 20 dB', db(rms(chain[0], ...voice)) - chainGap >= 20, `${(db(rms(chain[0], ...voice)) - chainGap).toFixed(1)} dB`);

console.log(fail ? `\n${fail} FAILED` : '\nall vocal-pro tests passed');
process.exit(fail ? 1 : 0);
