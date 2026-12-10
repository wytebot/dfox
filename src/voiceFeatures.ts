/**
 * Per-take voice analysis. Frame features (loudness, zero-crossing rate, spectral flatness,
 * centroid, rolloff) feed three decisions: how much of the take is voice, how loud the noise
 * floor is (which sets the cleanup strength), and a short summary shown to the user.
 * Pure functions: no AudioContext, no npm dependency. Meyda can supply rms and flatness through
 * the FeatureSource hook; anything it does not return is computed here.
 */
import {fftInPlace} from './micMatch';

export const VOICE_FRAME = 2048;
export const VOICE_HOP = 1024;

export type FrameFeatures = {
  sampleRate: number;
  hop: number;
  rms: Float32Array;
  zcr: Float32Array;
  flatness: Float32Array;
  centroid: Float32Array;
  rolloff: Float32Array;
};
export type ExternalFeatures = Partial<Pick<FrameFeatures, 'rms' | 'flatness'>>;
export type FeatureSource = (x: Float32Array, sr: number) => ExternalFeatures | null;

export type TakeReport = {
  voicedPct: number;
  noiseDb: number;
  levelDb: number;
  centroidHz: number;
  rolloffHz: number;
  frames: number;
};

const db = (v: number) => 20 * Math.log10(Math.max(v, 1e-6));
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Frame features computed in-house with a Hann window and the shared FFT. */
export function builtinFeatures(x: Float32Array, sr: number): FrameFeatures {
  const N = VOICE_FRAME, hop = VOICE_HOP, K = N / 2;
  const frames = Math.max(0, Math.floor((x.length - N) / hop) + 1);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  const rms = new Float32Array(frames), zcr = new Float32Array(frames), flatness = new Float32Array(frames);
  const centroid = new Float32Array(frames), rolloff = new Float32Array(frames);
  const re = new Float64Array(N), im = new Float64Array(N), P = new Float64Array(K);
  for (let f = 0; f < frames; f++) {
    const o = f * hop;
    let e = 0, cross = 0;
    for (let i = 0; i < N; i++) {
      const v = x[o + i];
      e += v * v;
      if (i > 0 && ((x[o + i - 1] >= 0) !== (v >= 0))) cross++;
      re[i] = v * win[i]; im[i] = 0;
    }
    rms[f] = Math.sqrt(e / N);
    zcr[f] = cross / (N - 1);
    fftInPlace(re, im);
    let total = 0, logSum = 0, weighted = 0;
    for (let k = 1; k < K; k++) {
      const p = re[k] * re[k] + im[k] * im[k] + 1e-12;
      P[k] = p; total += p; logSum += Math.log(p); weighted += p * (k * sr / N);
    }
    const bins = K - 1;
    flatness[f] = Math.exp(logSum / bins) / (total / bins);
    centroid[f] = weighted / total;
    let acc = 0, roll = 0;
    for (let k = 1; k < K; k++) { acc += P[k]; if (acc >= 0.85 * total) { roll = k * sr / N; break; } }
    rolloff[f] = roll;
  }
  return { sampleRate: sr, hop, rms, zcr, flatness, centroid, rolloff };
}

/** Uses the external source's rms and flatness when they match the frame grid; everything else is in-house. */
export function analyseVoice(x: Float32Array, sr: number, external?: FeatureSource): FrameFeatures {
  const base = builtinFeatures(x, sr);
  const ext = external?.(x, sr) ?? null;
  if (ext?.rms && ext.rms.length === base.rms.length) base.rms = ext.rms;
  if (ext?.flatness && ext.flatness.length === base.flatness.length) base.flatness = ext.flatness;
  return base;
}

/** 1 for frames that look like voice: clearly louder than the quiet frames, low zero-crossing rate, and tonal (not noise-like). */
export function voicedFrames(f: FrameFeatures): Uint8Array {
  const n = f.rms.length, out = new Uint8Array(n);
  const sorted = Array.from(f.rms).sort((a, b) => a - b);
  const loud = sorted[Math.floor(n * 0.9)] || 0;
  const gate = Math.max(0.004, loud * 0.15);
  for (let i = 0; i < n; i++) out[i] = f.rms[i] > gate && f.zcr[i] < 0.2 && f.flatness[i] < 0.35 ? 1 : 0;
  return out;
}

export function summarizeTake(f: FrameFeatures): TakeReport {
  const n = f.rms.length, mask = voicedFrames(f);
  let voiced = 0, c = 0, r = 0;
  const vr: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i]) continue;
    voiced++; vr.push(f.rms[i]); c += f.centroid[i]; r += f.rolloff[i];
  }
  const sorted = Array.from(f.rms).sort((a, b) => a - b);
  const noiseRms = sorted[Math.floor(n * 0.1)] || 1e-6;
  vr.sort((a, b) => a - b);
  const levelRms = vr.length ? vr[Math.floor(vr.length / 2)] : 0;
  return {
    voicedPct: n ? Math.round(voiced / n * 100) : 0,
    noiseDb: Math.round(db(noiseRms) * 10) / 10,
    levelDb: Math.round(db(levelRms) * 10) / 10,
    centroidHz: voiced ? Math.round(c / voiced) : 0,
    rolloffHz: voiced ? Math.round(r / voiced) : 0,
    frames: n,
  };
}

/** Cleanup strength (0-1) from the measured noise floor: -60 dB or quieter gives 0.4, -45 dB or louder gives 0.9. */
export function adaptiveClean(r: TakeReport): number {
  const t = clamp01((r.noiseDb + 60) / 15);
  return Math.round((0.4 + 0.5 * t) * 100) / 100;
}

export function describeTake(r: TakeReport): string {
  const line = `Voice ${r.voicedPct}% · noise ${r.noiseDb} dB · centre ${r.centroidHz} Hz`;
  return r.voicedPct < 15 ? `Little voice detected: move closer to the mic and check the input level. ${line}` : line;
}
