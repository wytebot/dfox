/**
 * Onion vocal polish stages. All functions take and return plain Float32Array
 * channels so they can run in a worker or in Node tests, with no AudioContext.
 *
 * Chain (in order): DC removal -> hysteresis clean -> parallel compression ->
 * level lift -> stereo width -> soft ceiling.
 */

export type Chan = Float32Array[];

const clamp01 = (v: number) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
const dbToLin = (db: number) => Math.pow(10, db / 20);

function copyChannels(ch: Chan): Chan {
  return ch.map(c => new Float32Array(c));
}

/** Remove DC offset from every channel. */
export function removeDC(ch: Chan): Chan {
  return ch.map(c => {
    let mean = 0;
    for (let i = 0; i < c.length; i++) mean += c[i];
    mean /= Math.max(1, c.length);
    const out = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) out[i] = c[i] - mean;
    return out;
  });
}

/** Mono envelope = per-sample average of absolute channel values. */
function monoAbs(ch: Chan): Float32Array {
  const n = ch[0].length, out = new Float32Array(n), k = 1 / ch.length;
  for (const c of ch) for (let i = 0; i < n; i++) out[i] += Math.abs(c[i]) * k;
  return out;
}

/**
 * Hysteresis noise gate. The gate opens above `open` and only closes once the
 * envelope falls below `close` (lower) and stays there for a hold time. This
 * stops the gate chattering on breath and room tone, and the hold keeps word
 * tails intact. Between phrases the noise is pulled down by `reduceDb`, not muted,
 * so the room stays natural. Thresholds are learned from the take's noise floor.
 */
export function hysteresisClean(ch: Chan, sr: number, reduceDb = 18): Chan {
  const out = copyChannels(ch);
  const n = ch[0].length;
  const win = Math.max(64, Math.floor(sr * 0.02));
  const rms: number[] = [];
  const mono = monoAbs(ch);
  for (let o = 0; o + win <= n; o += win) {
    let e = 0;
    for (let i = o; i < o + win; i++) e += mono[i] * mono[i];
    rms.push(Math.sqrt(e / win));
  }
  if (!rms.length) return out;
  const sorted = [...rms].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)];
  const loud = sorted[Math.floor(sorted.length * 0.9)];
  const open = Math.max(0.002, floor * 3.2);
  const close = open * 0.6;
  // Nothing clearly louder than the floor: leave the take alone.
  if (loud < open * 2) return out;

  const envAtt = 1 - Math.exp(-1 / (sr * 0.002));
  const envRel = 1 - Math.exp(-1 / (sr * 0.03));
  const gRise = 1 - Math.exp(-1 / (sr * 0.01));
  const gFall = 1 - Math.exp(-1 / (sr * 0.05));
  const closedGain = dbToLin(-Math.abs(reduceDb));
  const hold = Math.floor(sr * 0.12);

  let env = 0, isOpen = false, holdLeft = 0, g = 1;
  const gains = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = mono[i];
    env += (a - env) * (a > env ? envAtt : envRel);
    if (env > open) { isOpen = true; holdLeft = hold; }
    else if (env > close) { holdLeft = hold; }
    else if (holdLeft > 0) { holdLeft--; }
    else { isOpen = false; }
    const target = isOpen ? 1 : closedGain;
    g += (target - g) * (target > g ? gRise : gFall);
    gains[i] = g;
  }
  for (let c = 0; c < ch.length; c++) {
    const x = ch[c], d = out[c];
    for (let i = 0; i < n; i++) d[i] = x[i] * gains[i];
  }
  return out;
}

/**
 * Parallel (New York) compression (10 ms attack so the front of each syllable punches through): blend a heavily compressed copy under the dry
 * signal. Quiet detail and consonants come up while the peaks keep their shape,
 * which makes the voice sound fuller and more forward without hard limiting.
 */
export function parallelCompress(ch: Chan, sr: number, amount: number): Chan {
  const m = clamp01(amount) * 0.45;
  if (m <= 0) return copyChannels(ch);
  const n = ch[0].length;
  const thr = dbToLin(-22), ratio = 4;
  const att = Math.exp(-1 / (sr * 0.010)), rel = Math.exp(-1 / (sr * 0.12));
  const makeup = dbToLin(4 * clamp01(amount));
  const env = monoAbs(ch);
  const gain = new Float32Array(n);
  let g = 1;
  for (let i = 0; i < n; i++) {
    const target = env[i] > thr ? Math.pow(env[i] / thr, 1 / ratio - 1) : 1; // static curve gain
    g = target < g ? target + (g - target) * att : target + (g - target) * rel;
    gain[i] = g * makeup;
  }
  return ch.map((c, k) => {
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = c[i] * ((1 - m) + m * gain[i]);
    return d;
  });
}

/**
 * Raise the active level toward `targetRms`, limited to `maxDb` of gain so a
 * quiet take is lifted without amplifying the noise floor into a roar.
 */
export function liftLevel(ch: Chan, targetRms = 0.16, maxDb = 6): Chan {
  let e = 0, count = 0;
  const mono = monoAbs(ch);
  for (let i = 0; i < mono.length; i++) {
    if (mono[i] > 0.0005) { e += mono[i] * mono[i]; count++; }
  }
  const rms = count ? Math.sqrt(e / count) : 0;
  if (rms <= 0) return copyChannels(ch);
  const gain = Math.min(dbToLin(maxDb), targetRms / rms);
  return ch.map(c => {
    const d = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) d[i] = c[i] * gain;
    return d;
  });
}

/**
 * Stereo width. For stereo input the side signal is scaled. Mid is never changed,
 * so the mono sum (L+R) is identical before and after: width never costs mono
 * compatibility. For mono input a short-delay "pseudo stereo" side is generated
 * from the mid signal.
 */
export function widen(ch: Chan, sr: number, amount: number): Chan {
  const a = clamp01(amount);
  if (a <= 0) return copyChannels(ch);
  const n = ch[0].length;
  if (ch.length > 1) {
    const [l, r] = ch;
    const L = new Float32Array(n), R = new Float32Array(n), sideGain = 1 + a * 0.55;
    for (let i = 0; i < n; i++) {
      const mid = (l[i] + r[i]) / 2, side = (l[i] - r[i]) / 2 * sideGain;
      L[i] = mid + side; R[i] = mid - side;
    }
    return [L, R];
  }
  // Keep the lead vocal exactly centered. A quiet, high-passed modulated side signal
  // supplies width without the fixed 11 ms Haas offset that can hollow out the center.
  const mid = ch[0], L = new Float32Array(n), R = new Float32Array(n);
  const side = new Float32Array(n);
  const mix = 0.12 + 0.06 * a;
  const minDelay = sr * 0.008, span = sr * 0.010;
  // High-pass first (so the filter state never sees the moving delay), then read it back through a
  // fractionally interpolated, slowly modulated delay. Integer-rounded delays click as they step.
  const hpA = Math.exp(-2 * Math.PI * 400 / sr);
  const hp = new Float32Array(n);
  let low = 0, prev = 0;
  for (let i = 0; i < n; i++) { const x = mid[i]; low = hpA * (low + x - prev); prev = x; hp[i] = low; }
  for (let i = 0; i < n; i++) {
    const delay = minDelay + (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.23 * i / sr)) * span;
    const pos = i - delay;
    let x = 0;
    if (pos >= 0) { const i0 = Math.floor(pos), f = pos - i0; x = hp[i0] * (1 - f) + hp[Math.min(n - 1, i0 + 1)] * f; }
    side[i] = x * mix;
    L[i] = mid[i] + side[i];
    R[i] = mid[i] - side[i];
  }
  return [L, R];
}

/**
 * Soft ceiling: transparent below `knee`, then a tanh curve that approaches
 * `ceiling` but never reaches it. Peaks are tamed without hard clipping.
 */
export function softCeiling(ch: Chan, ceiling = 0.89, knee = 0.72): Chan {
  const span = ceiling - knee;
  return ch.map(c => {
    const d = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) {
      const x = c[i], ax = Math.abs(x);
      if (!Number.isFinite(x)) { d[i] = 0; continue; }
      d[i] = ax <= knee ? x : Math.sign(x) * (knee + span * Math.tanh((ax - knee) / span));
    }
    return d;
  });
}

/** RBJ biquad tone stage used by the offline vocal polish path. */
type BiquadCoeffs={b0:number;b1:number;b2:number;a1:number;a2:number};
function biquadCoeffs(kind:'highpass'|'peaking'|'lowshelf'|'highshelf',sr:number,freq:number,gainDb=0,q=.707):BiquadCoeffs{
  const A=Math.pow(10,gainDb/40),w=2*Math.PI*Math.min(freq,sr*.45)/sr,c=Math.cos(w),sn=Math.sin(w),alpha=sn/(2*q);
  let b0=1,b1=0,b2=0,a0=1,a1=0,a2=0;
  if(kind==='highpass'){b0=(1+c)/2;b1=-(1+c);b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha}
  else if(kind==='peaking'){b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a1=-2*c;a2=1-alpha/A}
  else {const beta=2*Math.sqrt(A)*alpha;if(kind==='lowshelf'){b0=A*((A+1)-(A-1)*c+beta);b1=2*A*((A-1)-(A+1)*c);b2=A*((A+1)-(A-1)*c-beta);a0=(A+1)+(A-1)*c+beta;a1=-2*((A-1)+(A+1)*c);a2=(A+1)+(A-1)*c-beta}else{b0=A*((A+1)+(A-1)*c+beta);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-beta);a0=(A+1)-(A-1)*c+beta;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-beta}}
  return{b0:b0/a0,b1:b1/a0,b2:b2/a0,a1:a1/a0,a2:a2/a0};
}
function applyBiquad(ch:Chan,sr:number,kind:'highpass'|'peaking'|'lowshelf'|'highshelf',freq:number,gain=0,q=.707):Chan{
  const k=biquadCoeffs(kind,sr,freq,gain,q);
  return ch.map(src=>{const dst=new Float32Array(src.length);let x1=0,x2=0,y1=0,y2=0;for(let i=0;i<src.length;i++){const x=Number.isFinite(src[i])?src[i]:0,y=k.b0*x+k.b1*x1+k.b2*x2-k.a1*y1-k.a2*y2;dst[i]=Number.isFinite(y)?y:0;x2=x1;x1=x;y2=y1;y1=dst[i]}return dst});
}
/** Chest, clarity and air curve; deliberately gentle enough for repeated use. */
function vocalTone(ch:Chan,sr:number):Chan{
  // Spec: one vocal tone pass. HP 80 Hz, chest body +2 dB at 135 Hz, mud cut -3 dB at 300 Hz,
  // phone-mic nasal honk -1.5 dB at 950 Hz, smooth presence +2 dB at 4.8 kHz, air shelf +2.5 dB at 11.5 kHz.
  let out=applyBiquad(ch,sr,'highpass',80,0,.707);
  out=applyBiquad(out,sr,'peaking',135,2,.8);
  out=applyBiquad(out,sr,'peaking',300,-3,1.1);
  out=applyBiquad(out,sr,'peaking',950,-1.5,1.3);
  out=applyBiquad(out,sr,'peaking',4800,2,.9);
  return applyBiquad(out,sr,'highshelf',11500,2.5,.707);
}
/** Low-level even-harmonic-friendly soft saturation with unity small-signal gain. */
function warmSaturate(ch:Chan,drive=1.22):Chan{
  const norm=Math.tanh(drive)/drive;
  return ch.map(src=>{const dst=new Float32Array(src.length);for(let i=0;i<src.length;i++){const x=src[i];dst[i]=Number.isFinite(x)?Math.tanh(x*drive)/norm:0}return dst});
}

export type PolishOptions = {
  /** 0..1 cleanup strength (noise between phrases). */
  clean?: number;
  /** 0..1 power (parallel compression and level). */
  power?: number;
  /** 0..1 stereo width. */
  width?: number;
  sampleRate: number;
};

/**
 * The full vocal polish chain. Mono input with width > 0 is returned as stereo.
 * Output is always finite and peak-limited to the soft ceiling.
 */
export function polishVocal(input: Chan, o: PolishOptions): Chan {
  const clean = clamp01(o.clean ?? 0.7), power = clamp01(o.power ?? 0.6), width = clamp01(o.width ?? 0.6);
  let ch = removeDC(input);
  if (clean > 0) ch = hysteresisClean(ch, o.sampleRate, 6 + clean * 14);
  ch = vocalTone(ch, o.sampleRate);
  if (power > 0) ch = parallelCompress(ch, o.sampleRate, power);
  ch = warmSaturate(ch, 1.12 + power * 0.28);
  if (power > 0) ch = liftLevel(ch, 0.16 + power * 0.04, 3 + power * 4);
  if (width > 0) ch = widen(ch, o.sampleRate, width);
  return softCeiling(ch, 0.89);
}
