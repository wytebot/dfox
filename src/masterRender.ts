/**
 * Loudness targeting for the offline export. Pure orchestration (no AudioContext): the limiter pass is injected,
 * so this runs under plain Node in tests/test-master-render.cjs.
 *
 *   pre-limiter mix -> measure (BS.1770) -> makeup gain -> limiter -> measure -> refine (<= 3 passes)
 *   -> final true-peak guard so the file never exceeds the requested ceiling.
 */
import { LoudnessReport, measureLoudness } from './mastering';

/** The slice of AudioBuffer this module needs, so it is testable without a browser. */
export interface PcmBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

export interface MasterTarget {
  /** Integrated loudness to hit. Omit to just limit to the ceiling without any gain change. */
  targetLufs?: number;
  /** True-peak ceiling in dBTP (-1 streaming-safe, -0.3 for CD / broadcast). */
  ceilingDbTP: number;
}

export interface MasterResult<B extends PcmBuffer> {
  buffer: B;
  /** Loudness / peaks of the delivered buffer. */
  report: LoudnessReport;
  /** Loudness of the mix before makeup gain and limiting. */
  before: LoudnessReport;
  /** Gain pushed into the limiter, in dB. */
  gainDb: number;
  passes: number;
  /** True when the target could not be reached without exceeding the makeup-gain cap. */
  capped: boolean;
}

/** Upper bound on makeup gain: beyond this the limiter would be doing the mixing. */
export const MAX_MAKEUP_DB = 12;
const MIN_GAIN_DB = -24;
const TOLERANCE_LU = 0.25;
const MAX_PASSES = 3;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const channelsOf = (b: PcmBuffer): Float32Array[] => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));

export async function masterToTarget<B extends PcmBuffer>(
  pre: PcmBuffer,
  target: MasterTarget,
  limit: (gainDb: number) => Promise<B>,
): Promise<MasterResult<B>> {
  const before = measureLoudness(channelsOf(pre), pre.sampleRate);
  const wantsTarget = target.targetLufs !== undefined && Number.isFinite(target.targetLufs) && Number.isFinite(before.integratedLufs);

  let gainDb = wantsTarget ? clamp((target.targetLufs as number) - before.integratedLufs, MIN_GAIN_DB, MAX_MAKEUP_DB) : 0;
  let buffer = await limit(gainDb);
  let report = measureLoudness(channelsOf(buffer), buffer.sampleRate);
  let passes = 1;
  let capped = false;

  while (wantsTarget && passes < MAX_PASSES && Number.isFinite(report.integratedLufs)) {
    const error = (target.targetLufs as number) - report.integratedLufs; // + => still too quiet
    if (Math.abs(error) <= TOLERANCE_LU) break;
    const next = clamp(gainDb + error, MIN_GAIN_DB, MAX_MAKEUP_DB);
    if (Math.abs(next - gainDb) < 0.05) {
      capped = error > 0 && next >= MAX_MAKEUP_DB - 1e-6;
      break;
    }
    gainDb = next;
    buffer = await limit(gainDb);
    report = measureLoudness(channelsOf(buffer), buffer.sampleRate);
    passes++;
  }
  if (wantsTarget && report.integratedLufs < (target.targetLufs as number) - TOLERANCE_LU && gainDb >= MAX_MAKEUP_DB - 1e-6) capped = true;

  // Final guard: the limiter targets the ceiling with a small margin, but trim any residue so the file is certain to comply.
  if (report.truePeakDbTP > target.ceilingDbTP + 0.005) {
    const trimDb = target.ceilingDbTP - report.truePeakDbTP;
    const g = Math.pow(10, trimDb / 20);
    for (const ch of channelsOf(buffer)) for (let i = 0; i < ch.length; i++) ch[i] *= g;
    report = {
      ...report,
      integratedLufs: report.integratedLufs + trimDb,
      truePeakDbTP: target.ceilingDbTP,
      samplePeakDbfs: report.samplePeakDbfs + trimDb,
    };
  }
  return { buffer, report, before, gainDb, passes, capped };
}
