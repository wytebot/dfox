/**
 * Metering maths: ballistics, clip latch, phase correlation, momentary / short-term loudness, spectrum bars and
 * tonal-balance bands. Pure TypeScript (no AudioContext, no DOM) so it is unit-testable under Node and can run
 * straight from a requestAnimationFrame loop without allocating.
 */

export const FLOOR_DB = -120;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** Linear amplitude -> dBFS (floored). */
export const ampToDb = (lin: number): number => (lin > 1e-6 ? 20 * Math.log10(lin) : FLOOR_DB);
/** Mean-square (power) -> dB (floored). */
export const powerToDb = (ms: number): number => (ms > 1e-12 ? 10 * Math.log10(ms) : FLOOR_DB);
/** dB -> 0..1 meter fraction between `floorDb` and `ceilDb`. */
export const dbToFraction = (db: number, floorDb = -60, ceilDb = 0): number => clamp((db - floorDb) / (ceilDb - floorDb), 0, 1);

/** Per-block statistics of a stereo pair over [from, to). */
export interface BlockStats {
  peakL: number;
  peakR: number;
  /** mean squares (power), not RMS */
  msL: number;
  msR: number;
  /** cross terms for phase correlation: mean(L*L), mean(R*R), mean(L*R) */
  ll: number;
  rr: number;
  lr: number;
}

/** Scratch-object friendly: pass the same `out` every frame to avoid allocations. */
export function blockStats(l: ArrayLike<number>, r: ArrayLike<number>, peakFrom: number, out: BlockStats): BlockStats {
  const n = Math.min(l.length, r.length);
  let sLL = 0, sRR = 0, sLR = 0, pL = 0, pR = 0;
  for (let i = 0; i < n; i++) {
    const a = l[i], b = r[i];
    sLL += a * a;
    sRR += b * b;
    sLR += a * b;
    if (i >= peakFrom) {
      const aa = a < 0 ? -a : a, bb = b < 0 ? -b : b;
      if (aa > pL) pL = aa;
      if (bb > pR) pR = bb;
    }
  }
  const inv = n ? 1 / n : 0;
  out.peakL = pL;
  out.peakR = pR;
  out.msL = sLL * inv;
  out.msR = sRR * inv;
  out.ll = sLL * inv;
  out.rr = sRR * inv;
  out.lr = sLR * inv;
  return out;
}
export const newBlockStats = (): BlockStats => ({ peakL: 0, peakR: 0, msL: 0, msR: 0, ll: 0, rr: 0, lr: 0 });

/**
 * Digital peak meter, IEC 60268-18 style ballistics: instant attack, fall-back of 20 dB in 1.7 s.
 * `hold` keeps the highest recent peak for `holdSec` before it falls the same way.
 */
export class PeakMeter {
  level = 0;
  hold = 0;
  private holdAge = 0;
  constructor(private readonly fallDbPerSec = 20 / 1.7, private readonly holdSec = 1.5) {}
  update(peak: number, dt: number): void {
    const fall = Math.pow(10, (-this.fallDbPerSec * dt) / 20);
    this.level = Math.max(peak, this.level * fall);
    if (peak >= this.hold) {
      this.hold = peak;
      this.holdAge = 0;
    } else {
      this.holdAge += dt;
      if (this.holdAge > this.holdSec) this.hold = Math.max(this.level, this.hold * fall);
    }
  }
  get db(): number { return ampToDb(this.level); }
  get holdDb(): number { return ampToDb(this.hold); }
  reset(): void { this.level = 0; this.hold = 0; this.holdAge = 0; }
}

/** VU-style RMS ballistics: ~300 ms to reach 99 % (one-pole, tau = 65 ms) on mean-square. */
export class RmsMeter {
  ms = 0;
  constructor(private readonly tau = 0.065) {}
  update(meanSquare: number, dt: number): void {
    this.ms += (meanSquare - this.ms) * (1 - Math.exp(-dt / this.tau));
  }
  get db(): number { return powerToDb(this.ms); }
  reset(): void { this.ms = 0; }
}

/** Latching clip indicator: stays lit until reset() (tap the LED), counts the frames that clipped. */
export class ClipLatch {
  clipped = false;
  hits = 0;
  constructor(private readonly threshold = 0.9995) {}
  /** returns true on the frame the latch first trips (use for a one-shot haptic / toast) */
  update(peak: number): boolean {
    if (peak >= this.threshold || peak !== peak) {
      this.hits++;
      const first = !this.clipped;
      this.clipped = true;
      return first;
    }
    return false;
  }
  reset(): void { this.clipped = false; this.hits = 0; }
}

/** Stereo phase correlation, -1 (out of phase) .. 0 (uncorrelated) .. +1 (mono), smoothed over ~300 ms. */
export class CorrelationMeter {
  private ll = 0;
  private rr = 0;
  private lr = 0;
  constructor(private readonly tau = 0.3) {}
  update(s: Pick<BlockStats, 'll' | 'rr' | 'lr'>, dt: number): void {
    const k = 1 - Math.exp(-dt / this.tau);
    this.ll += (s.ll - this.ll) * k;
    this.rr += (s.rr - this.rr) * k;
    this.lr += (s.lr - this.lr) * k;
  }
  get value(): number {
    const d = Math.sqrt(this.ll * this.rr);
    return d < 1e-10 ? 0 : clamp(this.lr / d, -1, 1);
  }
  reset(): void { this.ll = this.rr = this.lr = 0; }
}

/**
 * Momentary (400 ms) and short-term (3 s) loudness from K-weighted mean-square energy (sum over channels),
 * BS.1770: LUFS = -0.691 + 10 log10(energy). Windows are time-weighted so uneven frame rates stay correct.
 */
export class LoudnessMeter {
  private e: number[] = [];
  private d: number[] = [];
  private total = 0;
  push(energy: number, dt: number): void {
    this.e.push(energy);
    this.d.push(dt);
    this.total += dt;
    while (this.d.length > 1 && this.total - this.d[0] >= 3) {
      this.total -= this.d[0];
      this.e.shift();
      this.d.shift();
    }
  }
  private window(seconds: number): number {
    let t = 0, sum = 0;
    for (let i = this.e.length - 1; i >= 0 && t < seconds; i--) {
      const w = Math.min(this.d[i], seconds - t);
      sum += this.e[i] * w;
      t += w;
    }
    return t > 0 ? sum / t : 0;
  }
  private lufs(energy: number): number { return energy > 1e-10 ? -0.691 + 10 * Math.log10(energy) : -Infinity; }
  get momentary(): number { return this.lufs(this.window(0.4)); }
  get shortTerm(): number { return this.lufs(this.window(3)); }
  reset(): void { this.e.length = 0; this.d.length = 0; this.total = 0; }
}

/* ---------------- spectrum / tonal balance ---------------- */

export interface TonalBand { name: string; lo: number; hi: number }
export const TONAL_BANDS: readonly TonalBand[] = [
  { name: 'Sub', lo: 20, hi: 60 },
  { name: 'Bass', lo: 60, hi: 250 },
  { name: 'Low mid', lo: 250, hi: 500 },
  { name: 'Mid', lo: 500, hi: 2000 },
  { name: 'Hi mid', lo: 2000, hi: 4000 },
  { name: 'Presence', lo: 4000, hi: 8000 },
  { name: 'Air', lo: 8000, hi: 16000 },
];

/** Scale that turns a Hann-windowed |FFT| (as Meyda returns it) into sine amplitude: a full-scale sine reads 1.0. */
export const hannAmplitudeScale = (fftSize: number): number => 4 / fftSize;

/** Equivalent noise bandwidth of a Hann window in bins: summed bin power over-reads by this factor. */
export const HANN_ENBW = 1.5;

/**
 * Band power in dB (power-sum of bins, sine amplitude A contributes A^2/2) per TONAL_BANDS entry.
 * `amp` is an amplitude spectrum already scaled so a full-scale sine is 1.0 (see hannAmplitudeScale).
 */
export function bandLevels(amp: ArrayLike<number>, sampleRate: number, fftSize: number, out: Float32Array): Float32Array {
  const binHz = sampleRate / fftSize;
  for (let b = 0; b < TONAL_BANDS.length; b++) {
    const lo = Math.max(1, Math.floor(TONAL_BANDS[b].lo / binHz)), hi = Math.min(amp.length - 1, Math.ceil(TONAL_BANDS[b].hi / binHz));
    let p = 0;
    for (let i = lo; i <= hi; i++) p += amp[i] * amp[i] * 0.5;
    out[b] = powerToDb(p / HANN_ENBW);
  }
  return out;
}

/** Log-spaced spectrum bars (dBFS of the loudest bin under each bar). `out.length` bars between fMin and fMax. */
export function logBars(amp: ArrayLike<number>, sampleRate: number, fftSize: number, fMin: number, fMax: number, out: Float32Array): Float32Array {
  const binHz = sampleRate / fftSize, bars = out.length, ratio = Math.pow(fMax / fMin, 1 / bars);
  let f0 = fMin;
  for (let i = 0; i < bars; i++) {
    const f1 = f0 * ratio;
    const a = Math.max(1, Math.floor(f0 / binHz)), b = Math.min(amp.length - 1, Math.max(a, Math.ceil(f1 / binHz) - 1));
    let m = 0;
    for (let k = a; k <= b; k++) if (amp[k] > m) m = amp[k];
    out[i] = ampToDb(m);
    f0 = f1;
  }
  return out;
}

/** Fast attack / slow fall smoothing for spectrum bars (fall in dB per second). */
export function smoothBars(current: Float32Array, next: Float32Array, dt: number, fallDbPerSec = 28): void {
  const fall = fallDbPerSec * dt;
  for (let i = 0; i < current.length; i++) current[i] = next[i] > current[i] ? next[i] : Math.max(next[i], current[i] - fall);
}
