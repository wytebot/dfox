/**
 * Per-take mic matching. Measures the spectral balance of a take across octave bands and applies
 * a gentle peaking-EQ correction toward a target vocal balance (limited to +/-3.5 dB per band).
 * Works on any input: the correction is derived from each take, so it adapts to each phone's mic.
 * TARGET_DB is an editable starting point, not a measured professional reference: modern studio vocal contour
 * (warm chest at 100 Hz, scooped 200-400 Hz boxiness, forward presence at 3.2 kHz, open air at 12.8 kHz).
 */
import {peakingCoefficients, type Biquad} from './plugins';

export const BANDS = [100, 200, 400, 800, 1600, 3200, 6400, 12800];
export const TARGET_DB = [0.5, -1.5, -2.5, -0.5, 0.5, 2.0, 1.0, 0.5];
const MAX_CORRECTION_DB = 3.5;
/** Air lift (12.8 kHz) is allowed only on clean takes: noise floor below this (dB) so hiss is never boosted. */
export const CLEAN_NOISE_DB = -50;
const MAX_AIR_LIFT_DB = 1.5;
const STRENGTH = 0.65;
const Q = 1.4;

export function fftInPlace(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let j = 0; j < len / 2; j++) {
        const a = i + j, b = a + len / 2;
        const vr = re[b] * cr - im[b] * ci, vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr; im[b] = im[a] - vi;
        re[a] += vr; im[a] += vi;
        const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
      }
    }
  }
}

/** Average power per band in dB over voiced frames. Null if the take has no voiced frames. */
export function bandLevelsDb(x: Float32Array, sr: number, gateRms = 0.003): number[] | null {
  const N = 4096, hop = 2048;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const power = new Float64Array(BANDS.length);
  const re = new Float64Array(N), im = new Float64Array(N);
  let frames = 0;
  for (let o = 0; o + N <= x.length; o += hop) {
    let e = 0;
    for (let i = 0; i < N; i++) e += x[o + i] * x[o + i];
    if (Math.sqrt(e / N) < gateRms) continue;
    for (let i = 0; i < N; i++) { re[i] = x[o + i] * win[i]; im[i] = 0; }
    fftInPlace(re, im);
    for (let b = 0; b < BANDS.length; b++) {
      const kLo = Math.max(1, Math.ceil(BANDS[b] / Math.SQRT2 * N / sr));
      const kHi = Math.min(N / 2 - 1, Math.floor(BANDS[b] * Math.SQRT2 * N / sr));
      let p = 0, c = 0;
      for (let k = kLo; k <= kHi; k++) { p += re[k] * re[k] + im[k] * im[k]; c++; }
      power[b] += c ? p / c : 0;
    }
    frames++;
  }
  if (!frames) return null;
  return Array.from(power, p => 10 * Math.log10(p / frames + 1e-12));
}

const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

/** Per-band gains (dB) that move the take's balance toward TARGET_DB.
 * noiseDb: the take's noise floor (voiceFeatures.noiseDb). Below CLEAN_NOISE_DB the top band may lift up to +1.5 dB. */
export function correctionGains(levels: number[], target: number[] = TARGET_DB, noiseDb?: number): number[] {
  const clean = typeof noiseDb === 'number' && Number.isFinite(noiseDb) && noiseDb < CLEAN_NOISE_DB;
  const mL = avg(levels), mT = avg(target);
  return levels.map((l, i) => {
    const err = (target[i] - mT) - (l - mL);
    const g = Math.max(-MAX_CORRECTION_DB, Math.min(MAX_CORRECTION_DB, err * STRENGTH));
    // Top band (12.8 kHz): cut only on noisy/unknown takes so hiss is not lifted; clean takes get up to +1.5 dB of air.
    return i === BANDS.length - 1 ? Math.min(clean ? MAX_AIR_LIFT_DB : 0, g) : g;
  });
}

function biquad(x: Float32Array, c: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i];
    const out = c.b0 * v + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    y[i] = out; x2 = x1; x1 = v; y2 = y1; y1 = out;
  }
  return y;
}

export function applyBandGains(x: Float32Array, sr: number, gains: number[]): Float32Array {
  let out = x;
  gains.forEach((g, b) => { if (Math.abs(g) > 0.05) out = biquad(out, peakingCoefficients(BANDS[b], Q, g, sr)); });
  return out;
}

/** Match a multichannel take. Returns the input untouched when the correction would be negligible. */
export function matchMic(chans: Float32Array[], sr: number, target: number[] = TARGET_DB, noiseDb?: number): { chans: Float32Array[]; gains: number[] | null } {
  const n = chans[0].length, mono = new Float32Array(n), k = 1 / chans.length;
  for (const c of chans) for (let i = 0; i < n; i++) mono[i] += c[i] * k;
  const levels = bandLevelsDb(mono, sr);
  if (!levels) return { chans, gains: null };
  const gains = correctionGains(levels, target, noiseDb);
  if (Math.max(...gains.map(Math.abs)) < 0.5) return { chans, gains };
  return { chans: chans.map(c => applyBandGains(c, sr, gains)), gains };
}

/** Deviation from the target balance in dB (RMS across bands, after removing the average level). */
export function balanceError(levels: number[], target: number[] = TARGET_DB): number {
  const mL = avg(levels), mT = avg(target);
  return Math.sqrt(levels.reduce((s, l, i) => s + ((l - mL) - (target[i] - mT)) ** 2, 0) / levels.length);
}
