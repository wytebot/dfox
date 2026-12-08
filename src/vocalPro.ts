/**
 * DFox vocal polish stages. All functions take and return plain Float32Array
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
 * Parallel (New York) compression: blend a heavily compressed copy under the dry
 * signal. Quiet detail and consonants come up while the peaks keep their shape,
 * which makes the voice sound fuller and more forward without hard limiting.
 */
export function parallelCompress(ch: Chan, sr: number, amount: number): Chan {
  const m = clamp01(amount) * 0.45;
  if (m <= 0) return copyChannels(ch);
  const n = ch[0].length;
  const thr = dbToLin(-22), ratio = 4;
  const att = Math.exp(-1 / (sr * 0.004)), rel = Math.exp(-1 / (sr * 0.12));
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
  if (ch.length === 1) {
    // Haas-style side signal: 11 ms delayed copy, high-passed (~250 Hz one-pole) so bass/chest stays mono-centred.
    const mid = ch[0], d = Math.max(1, Math.round(sr * 0.011));
    const L = new Float32Array(n), R = new Float32Array(n), k = 0.24 * a;
    const rc = 1 / (2 * Math.PI * 250), dt = 1 / sr, hpA = rc / (rc + dt);
    let hpY = 0, prevX = 0;
    for (let i = 0; i < n; i++) {
      const x = i >= d ? mid[i - d] : 0;
      hpY = hpA * (hpY + x - prevX);
      prevX = x;
      const s = hpY * k;
      L[i] = mid[i] + s;
      R[i] = mid[i] - s;
    }
    return [L, R];
  }
  const [l, r] = ch;
  const L = new Float32Array(n), R = new Float32Array(n), sideGain = 1 + a * 0.7;
  for (let i = 0; i < n; i++) {
    const mid = (l[i] + r[i]) / 2, side = (l[i] - r[i]) / 2 * sideGain;
    L[i] = mid + side;
    R[i] = mid - side;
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
  if (power > 0) ch = parallelCompress(ch, o.sampleRate, power);
  if (power > 0) ch = liftLevel(ch, 0.16 + power * 0.04, 3 + power * 4);
  if (width > 0) ch = widen(ch, o.sampleRate, width);
  return softCeiling(ch, 0.89);
}
