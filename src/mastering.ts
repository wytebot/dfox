/**
 * Small, allocation-conscious BS.1770-style stereo loudness utilities.
 * These functions operate on PCM arrays so they can be unit-tested without
 * an AudioContext and reused by browser and Capacitor export paths.
 */
export type LoudnessReport = {
  integratedLufs: number;
  truePeakDbTP: number;
  samplePeakDbfs: number;
  gatedBlocks: number;
};

const clampDb = (value: number): number => Math.max(-120, Math.min(24, value));
const db = (value: number): number => 20 * Math.log10(Math.max(1e-12, value));

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };
function highPass(sampleRate: number, frequency: number, q: number): Biquad {
  const w = 2 * Math.PI * frequency / sampleRate;
  const c = Math.cos(w), alpha = Math.sin(w) / (2 * q), a0 = 1 + alpha;
  return { b0: (1 + c) / (2 * a0), b1: -(1 + c) / a0, b2: (1 + c) / (2 * a0), a1: -2 * c / a0, a2: (1 - alpha) / a0 };
}
function highShelf(sampleRate: number, frequency: number, gainDb: number): Biquad {
  const A = Math.pow(10, gainDb / 40), w = 2 * Math.PI * frequency / sampleRate;
  const c = Math.cos(w), s = Math.sin(w), alpha = s / Math.SQRT2;
  const root = 2 * Math.sqrt(A) * alpha;
  const a0 = (A + 1) - (A - 1) * c + root;
  return {
    b0: A * ((A + 1) + (A - 1) * c + root) / a0,
    b1: -2 * A * ((A - 1) + (A + 1) * c) / a0,
    b2: A * ((A + 1) + (A - 1) * c - root) / a0,
    a1: 2 * ((A - 1) - (A + 1) * c) / a0,
    a2: ((A + 1) - (A - 1) * c - root) / a0,
  };
}
function filter(input: Float32Array | Float64Array, coefficients: Biquad): Float64Array {
  const output = new Float64Array(input.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = coefficients.b0 * x + coefficients.b1 * x1 + coefficients.b2 * x2 - coefficients.a1 * y1 - coefficients.a2 * y2;
    output[i] = y; x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
  return output;
}

/** Two biquads in series (`second` fed by `first`) in one pass. Same arithmetic in the same order as
 *  filter(filter(x, first), second), but without the full-length intermediate array. */
function filterCascade(input: Float32Array | Float64Array, first: Biquad, second: Biquad): Float64Array {
  const output = new Float64Array(input.length);
  let ax1 = 0, ax2 = 0, ay1 = 0, ay2 = 0; // first stage state
  let bx1 = 0, bx2 = 0, by1 = 0, by2 = 0; // second stage state
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const u = first.b0 * x + first.b1 * ax1 + first.b2 * ax2 - first.a1 * ay1 - first.a2 * ay2;
    ax2 = ax1; ax1 = x; ay2 = ay1; ay1 = u;
    const y = second.b0 * u + second.b1 * bx1 + second.b2 * bx2 - second.a1 * by1 - second.a2 * by2;
    output[i] = y; bx2 = bx1; bx1 = u; by2 = by1; by1 = y;
  }
  return output;
}

/** Estimate 4x true peak using cubic interpolation between adjacent samples. */
function estimateTruePeak(channels: readonly Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const y0 = channel[Math.max(0, i - 1)], y1 = channel[i];
      const y2 = channel[Math.min(channel.length - 1, i + 1)], y3 = channel[Math.min(channel.length - 1, i + 2)];
      peak = Math.max(peak, Math.abs(y1));
      for (let phase = 1; phase < 4; phase++) {
        const t = phase / 4;
        const a = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
        const b = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
        const c = -0.5 * y0 + 0.5 * y2;
        peak = Math.max(peak, Math.abs(((a * t + b) * t + c) * t + y1));
      }
    }
  }
  return peak;
}

/**
 * Measure stereo integrated loudness with K-weighting and absolute/relative
 * gating. This is a practical stereo BS.1770 implementation; it does not
 * claim multichannel surround weighting or a standards-lab certification.
 */
export function measureLoudness(channels: readonly Float32Array[], sampleRate: number): LoudnessReport {
  if (channels.length === 0 || channels.some(channel => channel.length !== channels[0].length) || !Number.isFinite(sampleRate) || sampleRate < 8000) {
    throw new Error('Invalid PCM input for loudness measurement');
  }
  const shelf = highShelf(sampleRate, 1681.974, 4.0);
  const hp = highPass(sampleRate, 38.135, 0.5003);
  const weighted = channels.map(channel => filterCascade(channel, shelf, hp));
  const block = Math.max(1, Math.round(sampleRate * 0.4));
  const hop = Math.max(1, Math.round(sampleRate * 0.1));
  const energies: number[] = [];
  let samplePeak = 0;
  for (const channel of channels) for (let i = 0; i < channel.length; i++) samplePeak = Math.max(samplePeak, Math.abs(channel[i]));
  for (let start = 0; start + block <= weighted[0].length; start += hop) {
    let energy = 0;
    for (const channel of weighted) {
      let sum = 0;
      for (let i = start; i < start + block; i++) sum += channel[i] * channel[i];
      energy += sum / block;
    }
    energies.push(energy);
  }
  const lufsOf = (energy: number): number => -0.691 + 10 * Math.log10(Math.max(1e-20, energy));
  const absolute = energies.filter(energy => lufsOf(energy) >= -70);
  const preliminary = absolute.length ? absolute.reduce((sum, value) => sum + value, 0) / absolute.length : 0;
  const relativeGate = preliminary > 0 ? lufsOf(preliminary) - 10 : -80;
  const gated = absolute.filter(energy => lufsOf(energy) >= relativeGate);
  const integrated = gated.length ? lufsOf(gated.reduce((sum, value) => sum + value, 0) / gated.length) : -Infinity;
  const truePeak = estimateTruePeak(channels);
  return {
    integratedLufs: Number.isFinite(integrated) ? integrated : -Infinity,
    truePeakDbTP: db(truePeak),
    samplePeakDbfs: db(samplePeak),
    gatedBlocks: gated.length,
  };
}

/** Apply one transparent gain value constrained by a target loudness and true-peak ceiling. */
export function loudnessGainDb(report: LoudnessReport, targetLufs: number, ceilingDbTP = -1): number {
  if (!Number.isFinite(report.integratedLufs) || !Number.isFinite(targetLufs)) return 0;
  const requested = targetLufs - report.integratedLufs;
  const peakLimited = ceilingDbTP - report.truePeakDbTP;
  return clampDb(Math.min(requested, peakLimited));
}

export function applyGainDb(channels: readonly Float32Array[], gainDb: number): Float32Array[] {
  const gain = Math.pow(10, clampDb(gainDb) / 20);
  return channels.map(channel => {
    const output = new Float32Array(channel.length);
    for (let i = 0; i < channel.length; i++) output[i] = channel[i] * gain;
    return output;
  });
}
