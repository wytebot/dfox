/**
 * Auto chains: the processing order and starting amounts Auto Balance applies, taken from the
 * "smooth studio chain" notes (clean up, tune, compress, sweeten, space). Amounts are the app's own
 * 0-100 strengths. Effects the user has changed by hand are never overwritten.
 *
 * Mapping notes:
 * - The vocal high-pass is a single 12 dB/oct filter at 55 + 0.5 x amount Hz, so amount 21 is about 65 Hz.
 * - EQ low/mid/high cannot be set separately. The app has one EQ amount with a preset shape,
 *   so the notes' tilt is represented by a single brighter EQ amount.
 * - The notes' -1 dB limiter is already the output ceiling (0.89, about -1 dB) in the render path.
 * - Wet effects use the same Strength-to-blend mapping as the panel slider.
 */
import type {EffectKey, EffectState, EqBand} from './audio';

export type ChainStage = 'clean' | 'tune' | 'compress' | 'sweeten' | 'space';
export type ChainStep = {key: EffectKey; stage: ChainStage; amount: number; preset?: string; /** Extra effect settings applied with the step (EQ bands, de-esser frequency / threshold / reduction). */ params?: Partial<EffectState>};
/** Pitch correction is always 100% wet (blending in the untuned voice comb-filters). How natural it sounds is set by
 * strength (55-95 %) and retuneMs (2-60 ms): lower strength / slower retune = more natural, higher / faster = tighter. */
export type AutoChain = {id: string; name: string; tuneMix: 1; strength: number; retuneMs: number; /** Extra vocal level (dB) Auto Balance adds on top of its normal vocal target. */ vocalGainDb: number; /** 0-100: how strongly Auto Balance's leveler pulls every word toward one loudness. */ levelAmount: number; steps: ChainStep[]};

/** Stage order is the order the chain is described in. The audio render order is fixed in audio.ts. */
export const STAGE_ORDER: ChainStage[] = ['clean', 'tune', 'compress', 'sweeten', 'space'];
const WET: EffectKey[] = ['reverb', 'echo', 'chorus', 'stereo', 'saturation'];


/** Extra vocal level added by Auto Balance, in dB (about 1.41x). The -1 dB limiter still catches peaks. */
export const VOCAL_GAIN_DB = 3;

/**
 * Auto-mix vocal EQ (parametric, amount 50 = the gains below exactly):
 * low shelf 160 Hz warmth, 240 Hz boominess cut, 500 Hz mid cut, 5 kHz presence, 8 kHz sibilance trim, 15 kHz air shelf.
 */
const AUTO_EQ_BANDS: EqBand[] = [
  {type: 'lowshelf', freq: 160, q: 0.7, gain: 1.5},
  {type: 'peaking', freq: 240, q: 1.2, gain: -2.5},
  {type: 'peaking', freq: 500, q: 1.0, gain: -4},
  {type: 'peaking', freq: 5000, q: 0.9, gain: 2.5},
  {type: 'peaking', freq: 8000, q: 2.0, gain: -1.5},
  {type: 'highshelf', freq: 15000, q: 0.7, gain: 3},
];
const AUTO_EQ: ChainStep = {key: 'eq', stage: 'sweeten', amount: 50, preset: 'Parametric', params: {bands: AUTO_EQ_BANDS}};
/** Auto-mix compressor: slow leveler then a fast catcher in series, so phrases are balanced and no single word jumps out. */
const LEVELER: ChainStep = {key: 'compressor', stage: 'compress', amount: 72, preset: 'Vocal leveler'};
/** Auto-mix de-esser: listens at 7.5 kHz, starts working at -26 dB, takes at most 4 dB off. */
const AUTO_DEESS: ChainStep = {key: 'deesser', stage: 'sweeten', amount: 50, params: {freqHz: 7500, thresholdDb: -26, reductionDb: 4}};

export const AUTO_CHAINS: AutoChain[] = [
  {
    id: 'smooth-afrobeats', name: 'Smooth Afrobeats', tuneMix: 1, strength: 75, retuneMs: 40, vocalGainDb: VOCAL_GAIN_DB, levelAmount: 85,
    steps: [
      {key: 'highpass', stage: 'clean', amount: 21},
      {key: 'gate', stage: 'clean', amount: 30},
      LEVELER,
      AUTO_EQ,
      AUTO_DEESS,
      {key: 'saturation', stage: 'sweeten', amount: 20},
      {key: 'reverb', stage: 'space', amount: 22},
      {key: 'echo', stage: 'space', amount: 8},
      {key: 'stereo', stage: 'space', amount: 15},
    ],
  },
  {
    id: 'smooth-rnb-gospel', name: 'Smooth R&B / Gospel', tuneMix: 1, strength: 70, retuneMs: 40, vocalGainDb: VOCAL_GAIN_DB, levelAmount: 85,
    steps: [
      {key: 'highpass', stage: 'clean', amount: 21},
      LEVELER,
      AUTO_EQ,
      AUTO_DEESS,
      {key: 'saturation', stage: 'sweeten', amount: 10},
      {key: 'reverb', stage: 'space', amount: 32},
      {key: 'echo', stage: 'space', amount: 12},
    ],
  },
  {
    id: 'smooth-rap-drill', name: 'Smooth Rap / Drill', tuneMix: 1, strength: 55, retuneMs: 20, vocalGainDb: VOCAL_GAIN_DB, levelAmount: 85,
    steps: [
      {key: 'highpass', stage: 'clean', amount: 21},
      LEVELER,
      AUTO_EQ,
      AUTO_DEESS,
      {key: 'reverb', stage: 'space', amount: 8},
      {key: 'echo', stage: 'space', amount: 0},
    ],
  },
  {
    id: 'punchy-bass-vocal', name: 'Punchy Bass Vocal', tuneMix: 1, strength: 80, retuneMs: 25, vocalGainDb: VOCAL_GAIN_DB, levelAmount: 85,
    steps: [
      {key: 'highpass', stage: 'clean', amount: 21},
      {key: 'gate', stage: 'clean', amount: 28},
      LEVELER,
      {key: 'bass', stage: 'sweeten', amount: 58, preset: 'Bass lift'},
      {key: 'transient', stage: 'sweeten', amount: 42, preset: 'Punchy attack'},
      AUTO_EQ,
      AUTO_DEESS,
      {key: 'saturation', stage: 'sweeten', amount: 24},
      {key: 'reverb', stage: 'space', amount: 10},
    ],
  },
];

export const DEFAULT_CHAIN_ID = 'smooth-afrobeats';
export const chainFor = (id: string): AutoChain => AUTO_CHAINS.find(c => c.id === id) ?? AUTO_CHAINS[0];

const wetMix = (v: number) => Math.min(100, Math.max(14, Math.round(v * 1.25 + 6)));

/**
 * Returns the effect state after the chain. Effects in `manual` keep their current state.
 * `adjust` shifts a chain amount by a small offset (for example from the take's brightness).
 * Amount 0 switches an effect off.
 */
export function applyChain(
  base: Record<EffectKey, EffectState>,
  chain: AutoChain,
  manual: readonly EffectKey[],
  adjust: Partial<Record<EffectKey, number>> = {},
): Record<EffectKey, EffectState> {
  const out = {...base};
  for (const step of chain.steps) {
    if (manual.includes(step.key)) continue;
    const cur = base[step.key];
    const amount = Math.max(0, Math.min(100, step.amount + (adjust[step.key] ?? 0)));
    out[step.key] = {
      ...cur,
      enabled: amount > 0,
      amount,
      mix: WET.includes(step.key) ? wetMix(amount) : 100,
      preset: step.preset ?? cur.preset,
      ...(step.params ?? {}),
    };
  }
  return out;
}
