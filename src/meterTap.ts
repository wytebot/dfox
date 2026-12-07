/**
 * Real-time meter tap for the master output.
 *
 *   master bus output -> ChannelSplitter -+-> AnalyserNode L / R            (peak, RMS, correlation, spectrum)
 *                                         +-> K-weighting (shelf + HPF) -> AnalyserNode L / R   (LUFS-M / LUFS-S)
 *
 * Nothing here touches React: the UI loop calls update() from requestAnimationFrame and reads `state`, a plain
 * mutable object, so playback never competes with re-renders. The tap is only wired into the graph while
 * `setEnabled(true)`, so a closed meter panel costs nothing.
 */
import Meyda from 'meyda';
import {
  BlockStats, ClipLatch, CorrelationMeter, LoudnessMeter, PeakMeter, RmsMeter, TONAL_BANDS,
  bandLevels, blockStats, clamp, hannAmplitudeScale, logBars, newBlockStats, smoothBars, FLOOR_DB,
} from './metering';

export const FFT = 2048;
export const SPECTRUM_BARS = 48;
export const SPECTRUM_MIN_HZ = 30;
export const SPECTRUM_MAX_HZ = 18000;

export interface MeterState {
  /** per channel [L, R], dBFS */
  peakDb: [number, number];
  holdDb: [number, number];
  rmsDb: [number, number];
  clip: [boolean, boolean];
  /** -1 .. +1 */
  correlation: number;
  /** LUFS, -Infinity when silent */
  lufsM: number;
  lufsS: number;
  /** limiter gain reduction in dB (>= 0) */
  grDb: number;
  /** spectrum bars, dBFS */
  spectrum: Float32Array;
  /** TONAL_BANDS energy, dB */
  bands: Float32Array;
  /** true when the native (Oboe) engine is playing: only peak is available */
  native: boolean;
  /** true when the spectrum came from Meyda (false = AnalyserNode fallback) */
  meyda: boolean;
}

export interface MeterSources {
  /** Native engine peak (0..1) when it owns playback, else undefined. */
  nativeLevel(): number | undefined;
  /** Limiter gain reduction in dB. */
  limiterGrDb(): number;
}

export class MeterTap {
  readonly state: MeterState = {
    peakDb: [FLOOR_DB, FLOOR_DB], holdDb: [FLOOR_DB, FLOOR_DB], rmsDb: [FLOOR_DB, FLOOR_DB], clip: [false, false],
    correlation: 0, lufsM: -Infinity, lufsS: -Infinity, grDb: 0,
    spectrum: new Float32Array(SPECTRUM_BARS).fill(FLOOR_DB), bands: new Float32Array(TONAL_BANDS.length).fill(FLOOR_DB),
    native: false, meyda: true,
  };

  private readonly ctx: BaseAudioContext;
  private readonly source: AudioNode;
  private readonly src: MeterSources;
  private readonly split: ChannelSplitterNode;
  private readonly an: [AnalyserNode, AnalyserNode];
  private readonly kan: [AnalyserNode, AnalyserNode];
  private readonly nodes: AudioNode[] = [];
  private enabled = false;

  private readonly l: Float32Array<ArrayBuffer> = new Float32Array(FFT);
  private readonly r: Float32Array<ArrayBuffer> = new Float32Array(FFT);
  private readonly kl: Float32Array<ArrayBuffer> = new Float32Array(FFT);
  private readonly kr: Float32Array<ArrayBuffer> = new Float32Array(FFT);
  private readonly mono: Float32Array<ArrayBuffer> = new Float32Array(FFT);
  private readonly dbBins: Float32Array<ArrayBuffer>;
  private readonly ampBins: Float32Array = new Float32Array(FFT / 2);
  private readonly rawBars = new Float32Array(SPECTRUM_BARS);
  private readonly rawBands = new Float32Array(TONAL_BANDS.length);
  private readonly stats: BlockStats = newBlockStats();

  private readonly peak = [new PeakMeter(), new PeakMeter()];
  private readonly rms = [new RmsMeter(), new RmsMeter()];
  private readonly clip = [new ClipLatch(), new ClipLatch()];
  private readonly corr = new CorrelationMeter();
  private readonly loud = new LoudnessMeter();
  private last = 0;
  private lastSpectrum = 0;
  /** Fires once when a channel first clips after a reset (hook for haptics / toast). */
  onClip?: () => void;

  constructor(ctx: BaseAudioContext, source: AudioNode, sources: MeterSources) {
    this.ctx = ctx;
    this.source = source;
    this.src = sources;
    this.split = ctx.createChannelSplitter(2);
    const mk = (): AnalyserNode => {
      const a = ctx.createAnalyser();
      a.fftSize = FFT;
      a.smoothingTimeConstant = 0;
      this.nodes.push(a);
      return a;
    };
    this.an = [mk(), mk()];
    this.kan = [mk(), mk()];
    this.dbBins = new Float32Array(this.an[0].frequencyBinCount);
    for (let c = 0; c < 2; c++) {
      this.split.connect(this.an[c], c);
      // BS.1770 K-weighting: +4 dB high shelf @ 1681.97 Hz, then 38.14 Hz high-pass (Q 0.5003)
      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.value = 1681.974;
      shelf.gain.value = 3.99984385;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 38.13547;
      hp.Q.value = 0.5003;
      this.split.connect(shelf, c);
      shelf.connect(hp);
      hp.connect(this.kan[c]);
      this.nodes.push(shelf, hp);
    }
  }

  /** Wire the tap into / out of the graph. Disabled = zero DSP cost. */
  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    try {
      if (on) {
        this.source.connect(this.split);
        this.last = 0;
      } else this.source.disconnect(this.split);
    } catch {
      /* node already disconnected */
    }
  }

  resetClip(): void {
    this.clip[0].reset();
    this.clip[1].reset();
    this.state.clip = [false, false];
  }

  reset(): void {
    this.peak.forEach(p => p.reset());
    this.rms.forEach(r => r.reset());
    this.corr.reset();
    this.loud.reset();
    this.resetClip();
  }

  /** Call once per animation frame with performance.now(). Allocation-free. */
  update(nowMs: number): void {
    const st = this.state;
    const dt = this.last ? clamp((nowMs - this.last) / 1000, 0.001, 0.25) : 0.016;
    this.last = nowMs;
    st.grDb = this.src.limiterGrDb();

    const nativeLevel = this.src.nativeLevel();
    if (nativeLevel !== undefined) {
      // Oboe owns playback: the Web Audio graph is silent, so show the engine's own peak on both channels.
      st.native = true;
      for (let c = 0; c < 2; c++) {
        this.peak[c].update(nativeLevel, dt);
        this.rms[c].update(nativeLevel * nativeLevel * 0.5, dt);
        if (this.clip[c].update(nativeLevel) ) this.onClip?.();
        st.peakDb[c] = this.peak[c].db; st.holdDb[c] = this.peak[c].holdDb; st.rmsDb[c] = this.rms[c].db; st.clip[c] = this.clip[c].clipped;
      }
      st.correlation = 0; st.lufsM = -Infinity; st.lufsS = -Infinity;
      return;
    }
    st.native = false;

    this.an[0].getFloatTimeDomainData(this.l);
    this.an[1].getFloatTimeDomainData(this.r);
    // peak over the samples that arrived since the previous frame (so no peak is counted twice or missed)
    const fresh = clamp(Math.round(dt * this.ctx.sampleRate), 128, FFT);
    const s = blockStats(this.l, this.r, FFT - fresh, this.stats);
    this.peak[0].update(s.peakL, dt);
    this.peak[1].update(s.peakR, dt);
    this.rms[0].update(s.msL, dt);
    this.rms[1].update(s.msR, dt);
    if (this.clip[0].update(s.peakL) || this.clip[1].update(s.peakR)) this.onClip?.();
    this.corr.update(s, dt);
    for (let c = 0; c < 2; c++) {
      st.peakDb[c] = this.peak[c].db;
      st.holdDb[c] = this.peak[c].holdDb;
      st.rmsDb[c] = this.rms[c].db;
      st.clip[c] = this.clip[c].clipped;
    }
    st.correlation = this.corr.value;

    this.kan[0].getFloatTimeDomainData(this.kl);
    this.kan[1].getFloatTimeDomainData(this.kr);
    let e = 0;
    for (let i = 0; i < FFT; i++) e += this.kl[i] * this.kl[i] + this.kr[i] * this.kr[i];
    this.loud.push(e / FFT, dt);
    st.lufsM = this.loud.momentary;
    st.lufsS = this.loud.shortTerm;
  }

  /**
   * Spectrum + tonal balance. Heavier than update() (a 2048-point FFT), so the UI calls it every few frames.
   * Meyda computes the Hann-windowed amplitude spectrum of the L+R mix; if Meyda is missing or throws, the
   * AnalyserNode's own FFT is used and `state.meyda` turns false.
   */
  updateSpectrum(nowMs: number): void {
    const st = this.state;
    if (st.native) return;
    const dt = this.lastSpectrum ? clamp((nowMs - this.lastSpectrum) / 1000, 0.001, 0.5) : 0.05;
    this.lastSpectrum = nowMs;
    const sr = this.ctx.sampleRate;
    for (let i = 0; i < FFT; i++) this.mono[i] = (this.l[i] + this.r[i]) * 0.5;
    let ok = false;
    try {
      Meyda.sampleRate = sr;
      Meyda.bufferSize = FFT;
      const f = Meyda.extract(['amplitudeSpectrum'], this.mono) as { amplitudeSpectrum: ArrayLike<number> } | null;
      if (f && f.amplitudeSpectrum && f.amplitudeSpectrum.length >= FFT / 2) {
        const k = hannAmplitudeScale(FFT);
        for (let i = 0; i < FFT / 2; i++) this.ampBins[i] = f.amplitudeSpectrum[i] * k;
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      this.an[0].getFloatFrequencyData(this.dbBins);
      for (let i = 0; i < this.dbBins.length && i < this.ampBins.length; i++) this.ampBins[i] = Math.pow(10, this.dbBins[i] / 20);
    }
    st.meyda = ok;
    logBars(this.ampBins, sr, FFT, SPECTRUM_MIN_HZ, SPECTRUM_MAX_HZ, this.rawBars);
    smoothBars(st.spectrum, this.rawBars, dt);
    bandLevels(this.ampBins, sr, FFT, this.rawBands);
    smoothBars(st.bands, this.rawBands, dt, 18);
  }

  dispose(): void {
    this.setEnabled(false);
    try {
      this.split.disconnect();
      this.nodes.forEach(n => n.disconnect());
    } catch {
      /* already disconnected */
    }
  }
}

