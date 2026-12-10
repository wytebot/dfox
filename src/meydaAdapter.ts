/**
 * Meyda as a FeatureSource for voiceFeatures.ts. Supplies per-frame rms and spectral flatness
 * on the same 2048/1024 grid. If Meyda is missing or throws, returns null and the in-house
 * features are used, so results stay the same.
 */
import Meyda from 'meyda';
import {VOICE_FRAME, VOICE_HOP, type FeatureSource} from './voiceFeatures';

export const meydaSource: FeatureSource = (x, sr) => {
  try {
    Meyda.sampleRate = sr;
    Meyda.bufferSize = VOICE_FRAME;
    const frames = Math.max(0, Math.floor((x.length - VOICE_FRAME) / VOICE_HOP) + 1);
    const rms = new Float32Array(frames), flatness = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      const o = f * VOICE_HOP;
      const feats = Meyda.extract(['rms', 'spectralFlatness'], x.subarray(o, o + VOICE_FRAME)) as {rms: number; spectralFlatness: number} | null;
      if (!feats || !Number.isFinite(feats.rms) || !Number.isFinite(feats.spectralFlatness)) return null;
      rms[f] = feats.rms; flatness[f] = feats.spectralFlatness;
    }
    return {rms, flatness};
  } catch {
    return null;
  }
};
