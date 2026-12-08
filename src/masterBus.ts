/**
 * Master bus: Master Mix -> Glue Compressor -> Master EQ -> Lookahead True-Peak Limiter (AudioWorklet).
 *
 * The SAME builder is used by the live graph and the offline export, so what you hear is what you render.
 *  - live:    limiter is the 'dfox-limiter' worklet; a plain DynamicsCompressor stands in until the module has
 *             loaded (or permanently if AudioWorklet is unavailable).
 *  - offline: the chain is built up to the EQ output only; `limitOffline()` then runs the very same worklet over
 *             the rendered buffer (loudness targeting needs to iterate on that stage without re-rendering tracks).
 */

export type MasterEq = { lowDb: number; midDb: number; highDb: number };
export const DEFAULT_MASTER_EQ: MasterEq = { lowDb: 0, midDb: 0, highDb: 0 };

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
function glueCompressor(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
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
  return { input: c, output: trim };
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
  private readonly bands: { hp: BiquadFilterNode; low: BiquadFilterNode; mid: BiquadFilterNode; high: BiquadFilterNode };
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
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 20; // subsonic guard: keeps inaudible energy from eating limiter headroom
    hp.Q.value = 0.707;
    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 110;
    const mid = ctx.createBiquadFilter();
    mid.type = 'peaking';
    mid.frequency.value = 2500;
    mid.Q.value = 0.7;
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 9000;
    this.bands = { hp, low, mid, high };

    this.input.connect(glue.input);
    glue.output.connect(hp);
    hp.connect(low);
    low.connect(mid);
    mid.connect(high);
    high.connect(this.tail);
    this.applyEq(false);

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
    };
    this.applyEq(this.live);
  }

  private applyEq(smooth: boolean): void {
    const t = this.ctx.currentTime;
    const set = (p: AudioParam, v: number): void => {
      if (smooth) {
        p.cancelScheduledValues(t);
        p.setTargetAtTime(v, t, 0.03);
      } else p.value = v;
    };
    set(this.bands.low.gain, this.eq.lowDb);
    set(this.bands.mid.gain, this.eq.midDb);
    set(this.bands.high.gain, this.eq.highDb);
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
