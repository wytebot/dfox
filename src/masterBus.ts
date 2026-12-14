/**
 * Master bus: Master Mix -> Glue Compressor -> Master EQ -> Lookahead True-Peak Limiter (AudioWorklet).
 *
 * The SAME builder is used by the live graph and the offline export, so what you hear is what you render.
 *  - live:    limiter is the 'dfox-limiter' worklet; a plain DynamicsCompressor stands in until the module has
 *             loaded (or permanently if AudioWorklet is unavailable).
 *  - offline: the chain is built up to the EQ output only; `limitOffline()` then runs the very same worklet over
 *             the rendered buffer (loudness targeting needs to iterate on that stage without re-rendering tracks).
 */
import { perfTier } from './perf';

export type MasterEq = {
  lowDb: number; midDb: number; highDb: number;
  lowHz?: number; low2Db?: number; low2Hz?: number;
  midHz?: number; high2Db?: number; high2Hz?: number; highHz?: number;
  softClipDrive?: number; glueAmount?: number;
};
export const DEFAULT_MASTER_EQ: MasterEq = { lowDb: 0, midDb: 0, highDb: 0, lowHz: 110, midHz: 2500, highHz: 9000, low2Db: 0, high2Db: 0, low2Hz: 280, high2Hz: 11000, softClipDrive: 1, glueAmount: .18 };

export type MasteringProfileId = 'Original' | 'Studio Master' | 'Bass Shake' | 'Warm Analog' | 'Radio Crisp' | 'Pro Commercial' | 'Pro Streaming';
/** `pro` profiles can be auditioned free; exporting or sharing them needs Pro (same rule as other Pro processing). */
export type MasteringProfile = { id: MasteringProfileId; description: string; targetLufs: number; ceilingDbTP: number; eq: MasterEq; pro?: boolean };
export const MASTERING_PROFILES: MasteringProfile[] = [
  { id: 'Original', description: 'Transparent glue and a natural dynamic range', targetLufs: -14, ceilingDbTP: -1, eq: { ...DEFAULT_MASTER_EQ } },
  { id: 'Studio Master', description: 'Full bass, clean low mids, clear presence and open air', targetLufs: -10.5, ceilingDbTP: -.8, eq: { lowDb: 5, lowHz: 70, low2Db: -4, low2Hz: 300, midDb: 4, midHz: 3500, highDb: 3.5, highHz: 10000, high2Db: 2, high2Hz: 11000, softClipDrive: 1.25, glueAmount: .5 } },
  { id: 'Bass Shake', description: 'Heavy low-end impact, punchy body and a clean low mid', targetLufs: -9.5, ceilingDbTP: -.8, eq: { lowDb: 7, lowHz: 60, low2Db: -4, low2Hz: 280, midDb: 4.5, midHz: 100, highDb: 2.5, highHz: 11000, high2Db: 2.5, high2Hz: 4000, softClipDrive: 1.55, glueAmount: .58 } },
  { id: 'Warm Analog', description: 'Rounded, full bass with a clean low mid and warm forward tone', targetLufs: -11, ceilingDbTP: -.8, eq: { lowDb: 4, lowHz: 95, low2Db: -3, low2Hz: 300, midDb: 3, midHz: 3500, highDb: -.5, highHz: 14000, softClipDrive: 1.3, glueAmount: .46 } },
  { id: 'Pro Commercial', pro: true, description: 'Loud, full commercial master: deep bass, clean low mids, forward presence and sparkle', targetLufs: -9.5, ceilingDbTP: -1, eq: { lowDb: 6, lowHz: 65, low2Db: -3.5, low2Hz: 300, midDb: 4, midHz: 3000, highDb: 3, highHz: 10000, high2Db: 2, high2Hz: 11500, softClipDrive: 1.4, glueAmount: .55 } },
  { id: 'Pro Streaming', pro: true, description: 'Streaming-level master (-14 LUFS): full bass, clear mids and air with headroom to spare', targetLufs: -14, ceilingDbTP: -1, eq: { lowDb: 3, lowHz: 80, low2Db: -2.5, low2Hz: 300, midDb: 2, midHz: 3500, highDb: 2, highHz: 10000, high2Db: 1, high2Hz: 12000, softClipDrive: 1.1, glueAmount: .4 } },
  { id: 'Radio Crisp', description: 'Strong presence, bright top end and a clean, focused low end', targetLufs: -10, ceilingDbTP: -.8, eq: { lowDb: 2, lowHz: 75, low2Db: -3.5, low2Hz: 300, midDb: 5.5, midHz: 3500, highDb: 4.5, highHz: 11000, high2Db: 2.5, high2Hz: 12000, softClipDrive: 1.2, glueAmount: .42 } },
];

export type LimiterConfig = { ceilingDb: number; releaseMs: number; lookaheadMs: number };
/** -1 dBTP is the streaming-safe default; use -0.3 for CD / broadcast-style masters. */
export const DEFAULT_LIMITER: LimiterConfig = { ceilingDb: -0.8, releaseMs: 110, lookaheadMs: 5 };

export type LimiterMeter = { grDb: number; inPeak: number; outPeak: number };

export const LIMITER_MODULE = 'dfox-limiter.worklet.js';
export const LIMITER_PROCESSOR = 'dfox-limiter';

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const dbToGain = (db: number): number => Math.pow(10, db / 20);

/** Resolves against Vite's BASE_URL so it works from `/` in the PWA and from Capacitor's http://localhost/ origin. */
export function workletUrl(file: string): string {
  const base = typeof import.meta.env?.BASE_URL === 'string' ? import.meta.env.BASE_URL : '/';
  return `${base.endsWith('/') ? base : base + '/'}${file}`;
}

/** Mirrors LookaheadLimiter.latency() in the worklet file; export code needs it before any node exists. */
export function limiterLatencySamples(sampleRate: number, lookaheadMs: number): number {
  return Math.max(8, Math.round(sampleRate * clamp(lookaheadMs || 3, 1, 10) / 1000)) + 2;
}

function isLimiterMeter(value: unknown): value is LimiterMeter & { type: 'meter' } {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return v.type === 'meter' && typeof v.grDb === 'number' && typeof v.inPeak === 'number' && typeof v.outPeak === 'number';
}

function limiterNode(ctx: BaseAudioContext, cfg: LimiterConfig): AudioWorkletNode {
  return new AudioWorkletNode(ctx, LIMITER_PROCESSOR, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    channelCount: 2,
    channelCountMode: 'explicit',
    outputChannelCount: [2],
    processorOptions: { ceilingDb: cfg.ceilingDb, releaseMs: cfg.releaseMs, lookaheadMs: cfg.lookaheadMs },
  });
}

/** Chrome's DynamicsCompressor adds automatic make-up gain; cancel it so the glue stage is level-neutral. */
function glueCompressor(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode; compressor: DynamicsCompressorNode; trim: GainNode } {
  const c = ctx.createDynamicsCompressor();
  // gentle ratio, slow attack: lets transients through, hugs the body of the mix
  c.threshold.value = -16;
  c.knee.value = 12;
  c.ratio.value = 2;
  c.attack.value = 0.03;
  c.release.value = 0.25;
  const makeupDb = -0.6 * c.threshold.value * (1 - 1 / c.ratio.value);
  const trim = ctx.createGain();
  trim.gain.value = dbToGain(-makeupDb);
  c.connect(trim);
  return { input: c, output: trim, compressor: c, trim };
}

export class MasterBus {
  readonly input: GainNode;
  readonly output: GainNode;
  /** Deepest gain reduction (dB, >= 0) reported by the limiter worklet. Plain field: read it from rAF, never from React state. */
  grDb = 0;
  /** Latest limiter I/O peaks (linear). */
  limiterInPeak = 0;
  limiterOutPeak = 0;
  limiterActive = false;
  eq: MasterEq;
  limiter: LimiterConfig;

  private readonly ctx: BaseAudioContext;
  private readonly live: boolean;
  private readonly tail: GainNode;
  private readonly glueNode: DynamicsCompressorNode;
  private readonly glueTrim: GainNode;
  private readonly bands: { hp: BiquadFilterNode; low: BiquadFilterNode; low2: BiquadFilterNode; mid: BiquadFilterNode; high2: BiquadFilterNode; high: BiquadFilterNode };
  private readonly clipper: WaveShaperNode;
  private fallback?: DynamicsCompressorNode;
  private node?: AudioWorkletNode;
  private loading?: Promise<boolean>;

  constructor(ctx: BaseAudioContext, live: boolean, eq: MasterEq = DEFAULT_MASTER_EQ, limiter: LimiterConfig = DEFAULT_LIMITER) {
    this.ctx = ctx;
    this.live = live;
    this.eq = { ...eq };
    this.limiter = { ...limiter };
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.tail = ctx.createGain();

    const glue = glueCompressor(ctx);
    this.glueNode = glue.compressor; this.glueTrim = glue.trim;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 20; // subsonic guard: keeps inaudible energy from eating limiter headroom
    hp.Q.value = 0.707;
    const low = ctx.createBiquadFilter(); low.type = 'lowshelf';
    const low2 = ctx.createBiquadFilter(); low2.type = 'peaking'; low2.Q.value = .8;
    const mid = ctx.createBiquadFilter(); mid.type = 'peaking'; mid.Q.value = .7;
    const high2 = ctx.createBiquadFilter(); high2.type = 'peaking'; high2.Q.value = .8;
    const high = ctx.createBiquadFilter(); high.type = 'highshelf';
    this.bands = { hp, low, low2, mid, high2, high };
    this.clipper = ctx.createWaveShaper();
    // Live master clipper: 4x oversampling costs a constant slice of CPU on every phone. Budget phones (e.g. 2 GB Android Go)
    // get none, mid-range 2x; exports (OfflineAudioContext) always render at 4x.
    this.clipper.oversample = (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) ? '4x'
      : perfTier() === 'low' ? 'none' : perfTier() === 'mid' ? '2x' : '4x';
    this.applyClipper();

    this.input.connect(glue.input);
    glue.output.connect(hp);
    hp.connect(low); low.connect(low2); low2.connect(mid); mid.connect(high2); high2.connect(high);
    high.connect(this.clipper);
    this.clipper.connect(this.tail);
    this.applyEq(false);
    this.applyGlue();

    if (live) {
      // Stand-in peak catcher until the worklet limiter is attached (or if it can never load).
      const fb = ctx.createDynamicsCompressor();
      fb.threshold.value = -1.2;
      fb.knee.value = 0;
      fb.ratio.value = 20;
      fb.attack.value = 0.002;
      fb.release.value = 0.12;
      this.fallback = fb;
      this.tail.connect(fb);
      fb.connect(this.output);
    } else {
      this.tail.connect(this.output);
    }
  }

  /** Smooth (zipper-free) master EQ update, gains clamped to +/-9 dB. */
  setEq(next: Partial<MasterEq>): void {
    this.eq = {
      lowDb: clamp(next.lowDb ?? this.eq.lowDb, -9, 9),
      midDb: clamp(next.midDb ?? this.eq.midDb, -9, 9),
      highDb: clamp(next.highDb ?? this.eq.highDb, -9, 9),
      lowHz: clamp(next.lowHz ?? this.eq.lowHz ?? 110, 35, 400),
      low2Db: clamp(next.low2Db ?? this.eq.low2Db ?? 0, -9, 9),
      low2Hz: clamp(next.low2Hz ?? this.eq.low2Hz ?? 280, 80, 800),
      midHz: clamp(next.midHz ?? this.eq.midHz ?? 2500, 500, 8000),
      high2Db: clamp(next.high2Db ?? this.eq.high2Db ?? 0, -9, 9),
      high2Hz: clamp(next.high2Hz ?? this.eq.high2Hz ?? 11000, 4000, 18000),
      highHz: clamp(next.highHz ?? this.eq.highHz ?? 9000, 5000, 18000),
      softClipDrive: clamp(next.softClipDrive ?? this.eq.softClipDrive ?? 1, .5, 2),
      glueAmount: clamp(next.glueAmount ?? this.eq.glueAmount ?? .35, 0, 1),
    };
    this.applyEq(this.live);
    this.applyClipper();
  }

  private applyEq(smooth: boolean): void {
    const t = this.ctx.currentTime;
    const set = (p: AudioParam, v: number): void => {
      if (smooth) {
        p.cancelScheduledValues(t);
        p.setTargetAtTime(v, t, 0.03);
      } else p.value = v;
    };
    set(this.bands.low.frequency, this.eq.lowHz ?? 110);
    set(this.bands.low2.frequency, this.eq.low2Hz ?? 280);
    set(this.bands.mid.frequency, this.eq.midHz ?? 2500);
    set(this.bands.high2.frequency, this.eq.high2Hz ?? 11000);
    set(this.bands.high.frequency, this.eq.highHz ?? 9000);
    set(this.bands.low.gain, this.eq.lowDb);
    set(this.bands.low2.gain, this.eq.low2Db ?? 0);
    set(this.bands.mid.gain, this.eq.midDb);
    set(this.bands.high2.gain, this.eq.high2Db ?? 0);
    set(this.bands.high.gain, this.eq.highDb);
  }

  private applyGlue(): void {
    const amount = this.eq.glueAmount ?? .35, t = this.ctx.currentTime;
    const threshold = -18 + amount * 6, ratio = 1.4 + amount * 2.1;
    const set = (p: AudioParam, value: number): void => {
      if (this.live) { p.cancelScheduledValues(t); p.setTargetAtTime(value, t, .04); }
      else p.value = value;
    };
    set(this.glueNode.threshold, threshold);
    set(this.glueNode.ratio, ratio);
    set(this.glueNode.knee, 12 - amount * 6);
    set(this.glueNode.attack, .03 - amount * .012);
    set(this.glueNode.release, .25 - amount * .10);
    const makeupDb = -.6 * threshold * (1 - 1 / ratio);
    set(this.glueTrim.gain, dbToGain(-makeupDb));
  }

  /** Smooth pre-limiter ceiling at -1.8 dBFS; live and offline share this exact stage. */
  private applyClipper(): void {
    const ceiling = Math.pow(10, -1.8 / 20), drive = this.eq.softClipDrive ?? 1;
    const knee = ceiling * (drive > 1.35 ? .72 : .82), curve = new Float32Array(4096);
    for (let i = 0; i < curve.length; i++) {
      const x = i * 2 / (curve.length - 1) - 1, sign = x < 0 ? -1 : 1, a = Math.abs(x);
      if (a <= knee) curve[i] = x;
      else {
        const t = Math.min(1, (a - knee) / (1 - knee));
        const shaped = t + t * t - t * t * t;
        curve[i] = sign * (knee + (ceiling - knee) * shaped);
      }
    }
    this.clipper.curve = curve;
  }

  setLimiter(next: Partial<LimiterConfig>): void {
    this.limiter = {
      ceilingDb: clamp(next.ceilingDb ?? this.limiter.ceilingDb, -12, 0),
      releaseMs: clamp(next.releaseMs ?? this.limiter.releaseMs, 20, 1500),
      lookaheadMs: this.limiter.lookaheadMs, // fixed at construction (sets latency)
    };
    this.node?.port.postMessage({ type: 'config', ceilingDb: this.limiter.ceilingDb, releaseMs: this.limiter.releaseMs });
  }

  /** Live only. Resolves true once the worklet limiter replaced the stand-in compressor. Safe to call repeatedly. */
  attachLimiter(): Promise<boolean> {
    if (!this.live) return Promise.resolve(false);
    this.loading ??= this.loadLimiter();
    return this.loading;
  }

  private async loadLimiter(): Promise<boolean> {
    if (typeof AudioWorkletNode === 'undefined' || !this.ctx.audioWorklet) return false;
    try {
      await this.ctx.audioWorklet.addModule(workletUrl(LIMITER_MODULE));
      const node = limiterNode(this.ctx, this.limiter);
      node.port.onmessage = (event: MessageEvent<unknown>): void => {
        const d = event.data;
        if (!isLimiterMeter(d)) return;
        this.grDb = d.grDb;
        this.limiterInPeak = d.inPeak;
        this.limiterOutPeak = d.outPeak;
      };
      node.onprocessorerror = (): void => this.detachLimiter();
      // swap the stand-in out; the tail node is the single splice point
      this.tail.disconnect();
      this.tail.connect(node);
      node.connect(this.output);
      this.fallback?.disconnect();
      this.node = node;
      this.limiterActive = true;
      return true;
    } catch {
      this.loading = undefined; // allow a retry (e.g. worklet file not cached yet while offline)
      return false;
    }
  }

  /** If the processor crashes, fall back to the stand-in compressor instead of going silent. */
  private detachLimiter(): void {
    if (!this.fallback) return;
    try {
      this.tail.disconnect();
      this.node?.disconnect();
      this.tail.connect(this.fallback);
      this.fallback.connect(this.output);
    } catch {
      /* graph already torn down */
    }
    this.node = undefined;
    this.limiterActive = false;
    this.grDb = 0;
  }

  dispose(): void {
    try {
      this.input.disconnect();
      this.tail.disconnect();
      this.node?.disconnect();
      this.fallback?.disconnect();
      this.output.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}

/**
 * Offline limiter pass: runs `src` through the same 'dfox-limiter' worklet used live, with `gainDb` applied just
 * before it, and removes the limiter latency so the result lines up sample-for-sample with `src`.
 * Returns null when AudioWorklet is unavailable in an OfflineAudioContext (caller supplies a JS fallback).
 */
export async function limitOffline(src: AudioBuffer, gainDb: number, cfg: LimiterConfig): Promise<AudioBuffer | null> {
  if (typeof AudioWorkletNode === 'undefined' || typeof OfflineAudioContext === 'undefined') return null;
  const rate = src.sampleRate;
  const lat = limiterLatencySamples(rate, cfg.lookaheadMs);
  const off = new OfflineAudioContext(2, src.length + lat, rate);
  if (!off.audioWorklet) return null;
  try {
    await off.audioWorklet.addModule(workletUrl(LIMITER_MODULE));
    const node = limiterNode(off, cfg);
    const source = off.createBufferSource();
    source.buffer = src;
    const gain = off.createGain();
    gain.gain.value = dbToGain(gainDb);
    source.connect(gain);
    gain.connect(node);
    node.connect(off.destination);
    source.start();
    const rendered = await off.startRendering();
    const out = new AudioBuffer({ length: src.length, numberOfChannels: 2, sampleRate: rate });
    for (let c = 0; c < 2; c++) out.getChannelData(c).set(rendered.getChannelData(c).subarray(lat, lat + src.length));
    return out;
  } catch {
    return null;
  }
}
