/**
 * Onion vocal plugins.
 *
 * A plugin is a small, self-contained processing stage with a fixed id, a
 * human-readable name, and a `build` function that returns a graph of Web Audio
 * nodes. Plugins are designed to be:
 *   - deterministic: the same amount always yields the same filter coefficients
 *   - testable: the DSP math (RBJ "Audio EQ Cookbook" biquads) is exported as
 *     pure functions so it can be checked without an AudioContext
 *   - safe: every plugin has amount 0 = bypass, and gain changes are capped
 *
 * Plugins are not auto-enabled. `applyVocalPlugins` is the integration point that
 * effect chains call when a track has plugin settings turned on.
 */

export type PluginId = 'mudCut' | 'presence' | 'air';

export type PluginSettings = Partial<Record<PluginId, number>>; // amount 0..1

export type PluginNodes = { input: AudioNode; output: AudioNode };

export type VocalPlugin = {
  id: PluginId;
  name: string;
  description: string;
  /** Build the node graph for an amount in 0..1. */
  build(ctx: BaseAudioContext, amount: number): PluginNodes;
  /** Pure response of the filter at `hz` for the given amount, in dB (used by tests and UI meters). */
  responseDb(amount: number, hz: number, sampleRate: number): number;
};

/* ------------------------------------------------------------------ */
/* RBJ biquad coefficients (Robert Bristow-Johnson, Audio EQ Cookbook) */
/* ------------------------------------------------------------------ */

export type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

/** Peaking EQ. `gainDb` is the boost (+) or cut (-) at `f0`. */
export function peakingCoefficients(f0: number, q: number, gainDb: number, sampleRate: number): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosW) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

/** High shelf with shelf slope `s` (1 = steepest without overshoot). */
export function highShelfCoefficients(f0: number, s: number, gainDb: number, sampleRate: number): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosW = Math.cos(w0);
  const alpha = (Math.sin(w0) / 2) * Math.sqrt((A + 1 / A) * (1 / s - 1) + 2);
  const sqrtA2alpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cosW + sqrtA2alpha;
  return {
    b0: (A * (A + 1 + (A - 1) * cosW + sqrtA2alpha)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cosW)) / a0,
    b2: (A * (A + 1 + (A - 1) * cosW - sqrtA2alpha)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cosW)) / a0,
    a2: (A + 1 - (A - 1) * cosW - sqrtA2alpha) / a0,
  };
}

/** Magnitude of a biquad at frequency `hz`, in dB. */
export function biquadResponseDb(c: Biquad, hz: number, sampleRate: number): number {
  const w = (2 * Math.PI * hz) / sampleRate;
  const cr = Math.cos(w), ci = -Math.sin(w);
  const c2r = Math.cos(2 * w), c2i = -Math.sin(2 * w);
  const nr = c.b0 + c.b1 * cr + c.b2 * c2r;
  const ni = c.b1 * ci + c.b2 * c2i;
  const dr = 1 + c.a1 * cr + c.a2 * c2r;
  const di = c.a1 * ci + c.a2 * c2i;
  const mag = Math.sqrt(nr * nr + ni * ni) / Math.sqrt(dr * dr + di * di);
  return 20 * Math.log10(mag);
}

/* ------------------------------------------------------------------ */
/* Plugins                                                              */
/* ------------------------------------------------------------------ */

/** Maximum boost/cut any plugin may apply at amount 1. Keeps plugins tasteful. */
const MAX_DB = 3;

function biquadPlugin(
  id: PluginId,
  name: string,
  description: string,
  makeCoefficients: (amount: number, sampleRate: number) => Biquad,
  makeNode: (ctx: BaseAudioContext, amount: number) => BiquadFilterNode,
): VocalPlugin {
  return {
    id,
    name,
    description,
    build(ctx, amount) {
      const input = ctx.createGain();
      const output = ctx.createGain();
      const node = makeNode(ctx, clampAmount(amount));
      input.connect(node);
      node.connect(output);
      return { input, output };
    },
    responseDb(amount, hz, sampleRate) {
      return biquadResponseDb(makeCoefficients(clampAmount(amount), sampleRate), hz, sampleRate);
    },
  };
}

const clampAmount = (a: number) => Math.max(0, Math.min(1, Number.isFinite(a) ? a : 0));

/** Mud cut: a gentle peaking cut around 280 Hz, where close-mic vocals often build up boxiness. */
export const mudCut = biquadPlugin(
  'mudCut',
  'Mud cut',
  'Removes boxy build-up around 280 Hz (up to -3 dB).',
  (a, sr) => peakingCoefficients(280, 1.1, -MAX_DB * a, sr),
  (ctx, a) => {
    const n = ctx.createBiquadFilter();
    n.type = 'peaking';
    n.frequency.value = 280;
    n.Q.value = 1.1;
    n.gain.value = -MAX_DB * a;
    return n;
  },
);

/** Presence: a broad lift at 3.2 kHz for vocal intelligibility in a mix (up to +3 dB). */
export const presence = biquadPlugin(
  'presence',
  'Presence',
  'Adds forward clarity around 3.2 kHz (up to +3 dB).',
  (a, sr) => peakingCoefficients(3200, 0.9, MAX_DB * a, sr),
  (ctx, a) => {
    const n = ctx.createBiquadFilter();
    n.type = 'peaking';
    n.frequency.value = 3200;
    n.Q.value = 0.9;
    n.gain.value = MAX_DB * a;
    return n;
  },
);

/** Air: a high shelf from 11 kHz for sheen and openness (up to +3 dB). */
export const air = biquadPlugin(
  'air',
  'Air',
  'Adds sheen above 11 kHz (up to +3 dB).',
  (a, sr) => highShelfCoefficients(11000, 1, MAX_DB * a, sr),
  (ctx, a) => {
    const n = ctx.createBiquadFilter();
    n.type = 'highshelf';
    n.frequency.value = 11000;
    n.Q.value = 0.707;
    n.gain.value = MAX_DB * a;
    return n;
  },
);

export const VOCAL_PLUGINS: readonly VocalPlugin[] = [mudCut, presence, air];

export function getPlugin(id: PluginId): VocalPlugin {
  const p = VOCAL_PLUGINS.find(x => x.id === id);
  if (!p) throw new Error(`Unknown vocal plugin: ${id}`);
  return p;
}

/**
 * Chain the enabled plugins in a fixed order (mud cut → presence → air) after `source`.
 * Plugins with amount 0 are skipped entirely, so a fully bypassed set adds no nodes.
 * Returns the last node of the chain; the caller connects it onward.
 */
export function applyVocalPlugins(ctx: BaseAudioContext, source: AudioNode, settings: PluginSettings): AudioNode {
  let last: AudioNode = source;
  for (const p of VOCAL_PLUGINS) {
    const amount = clampAmount(settings[p.id] ?? 0);
    if (amount <= 0) continue;
    const nodes = p.build(ctx, amount);
    last.connect(nodes.input);
    last = nodes.output;
  }
  return last;
}
