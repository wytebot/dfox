/**
 * Onion live Auto Tune: streaming pitch correction for the input monitor.
 *
 * One file, two uses (same pattern as dfox-limiter.worklet.js):
 *   - registered as the AudioWorkletProcessor 'dfox-tuner' (live microphone monitoring);
 *   - the pure `LiveTuner` class is exported for Node unit tests (tests/test-live-tune.cjs).
 *
 * The offline worker (src/audio.worker.ts) sees the whole take, so it can smooth the correction forwards AND backwards
 * and place PSOLA grains around pitch marks it found ahead of time. A live signal gives you neither, so this is a causal
 * re-design that keeps the same musical decisions:
 *
 *   Detect   YIN (same CMND estimator, octave guards and 0.30 confidence gate as the worker) on the last ~37 ms,
 *            re-run every 10 ms. Isolated spikes are rejected with a causal 5-frame median (octave jumps > 5 st).
 *   Decide   nearest note of the project's key/scale (a little hysteresis so vibrato on a note boundary does not flip),
 *            strength curve identical to the worker: 1 - (1 - s)^4 (extreme correction).
 *   Smooth   one-pole retune filter on the correction in cents. A voiced onset starts on the full correction (as offline);
 *            unvoiced stretches (breath, consonants, silence) are left untouched and the correction relaxes to zero.
 *   Shift    a period-synchronous delay-line shifter: the read head runs at `ratio` x the write head, so the delay drifts;
 *            when it leaves its window it jumps by a whole number of *source periods* (refined by a short cross-correlation
 *            search) under a short cross-fade. A jump of exactly one period lands on the same waveform phase, which is
 *            what TD-PSOLA does, without needing look-ahead pitch marks.
 *
 * Known limits (honest list, see DFOX-LIVE-TUNE.md): corrections are limited to +-3 semitones; formants move with the pitch
 * (inaudible for the small corrections Auto Tune makes, audible on large ones); the live path has ~10-25 ms of latency
 * (reported by the stats message) and no zero-phase smoothing, so it is a monitor, not the final render. The recorded take
 * is still the dry mic and the offline Auto Tune remains the authoritative result.
 */
(function () {
  'use strict';

  var SEMITONES = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 };
  var SCALES = {
    Major: [0, 2, 4, 5, 7, 9, 11],
    Minor: [0, 2, 3, 5, 7, 8, 10],
    'Harmonic Minor': [0, 2, 3, 5, 7, 8, 11],
    'Pentatonic Major': [0, 2, 4, 7, 9],
    'Pentatonic Minor': [0, 3, 5, 7, 10]
  };

  var RING = 16384;           // power of two; the input history AND the shifter's delay line
  var MASK = RING - 1;
  var MIN_HZ = 65, MAX_HZ = 1000, DOWN = 4;
  var CONF_GATE = 0.30;       // same voiced/unvoiced gate as the offline worker (lower = weaker voices still get corrected)
  var XF_MAX = 256;           // longest cross-fade (samples)
  var LO = XF_MAX + 48;       // smallest allowed delay: keeps cross-fade reads and cubic interpolation in the past
  var MAX_RATIO = Math.pow(2, 6 / 12), MIN_RATIO = 1 / MAX_RATIO;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function nearestScaleNote(midi, tonic, steps) {
    var base = Math.floor(midi / 12), best = midi, dist = Infinity, o, k, note, d;
    for (o = base - 1; o <= base + 1; o++) {
      for (k = 0; k < steps.length; k++) {
        note = o * 12 + tonic + steps[k];
        d = Math.abs(note - midi);
        if (d < dist) { dist = d; best = note; }
      }
    }
    return best;
  }

  function median(values) {
    var a = values.slice().sort(function (x, y) { return x - y; });
    return a.length ? a[Math.floor(a.length / 2)] : 0;
  }

  /** @param {number} sampleRate */
  function LiveTuner(sampleRate) {
    this.sr = sampleRate;
    this.buf = new Float32Array(RING);
    this.w = 0;                                   // total samples written

    this.hop = Math.max(128, Math.round(sampleRate * 0.01));
    this.win = Math.max(1024, Math.round(sampleRate * 0.037));
    this.n = Math.floor(this.win / DOWN);
    this.minLag = Math.max(2, Math.floor(sampleRate / (1000 * DOWN)));
    this.maxLag = Math.min(Math.floor(sampleRate / (MIN_HZ * DOWN)), Math.floor(this.n / 2) - 2);
    this.x = new Float32Array(this.n);
    this.cmnd = new Float32Array(this.maxLag + 2);
    this.sinceHop = 0;

    // parameters (setParams)
    this.tonic = 0; this.steps = SCALES.Major; this.strength = 0; this.retuneMs = 55; this.enabled = true;

    // tracking
    this.hist = [0, 0, 0, 0, 0];
    this.wasVoiced = false;
    this.corrCents = 0;
    this.curNote = null;
    this.hz = 0;                                  // last stable pitch (0 = unvoiced)
    this.period = sampleRate / 200;               // last known source period (samples), used for the jump size
    this.ratio = 1; this.ratioTarget = 1; this.shiftRatio = 1;
    this.ratioK = 1 - Math.exp(-1 / (sampleRate * 0.003));

    // shifter
    this.dA = LO + Math.round(sampleRate / 200);  // integer start: ratio 1 is then an exact delayed copy
    this.dB = this.dA; this.fading = false; this.t = 0; this.tStep = 0;
    this.jumps = 0;
  }

  /** @param {{key?:string,scale?:string,strength?:number,retuneSpeedMs?:number,enabled?:boolean}} p */
  LiveTuner.prototype.setParams = function (p) {
    if (!p) return;
    if (typeof p.key === 'string') this.tonic = SEMITONES[p.key] !== undefined ? SEMITONES[p.key] : 0;
    if (typeof p.scale === 'string') this.steps = SCALES[p.scale] || SCALES.Major;
    if (typeof p.strength === 'number' && isFinite(p.strength)) this.strength = clamp(p.strength, 0, 100);
    if (typeof p.retuneSpeedMs === 'number' && isFinite(p.retuneSpeedMs)) this.retuneMs = clamp(p.retuneSpeedMs, 1, 400);
    if (typeof p.enabled === 'boolean') this.enabled = p.enabled;
    // Voice shift (semitones, +/-6): a constant ratio applied on top of the correction.
    if (typeof p.shift === 'number' && isFinite(p.shift)) this.shiftRatio = Math.pow(2, clamp(p.shift, -6, 6) / 12);
  };

  /** Average delay of the output relative to the input, in samples (what the monitor adds). */
  LiveTuner.prototype.latencySamples = function () { return this.dA - 1; };

  LiveTuner.prototype.stats = function () {
    return {
      hz: this.hz,
      voiced: this.hz > 0,
      correctionCents: this.hz > 0 ? this.corrCents : 0,
      latencyMs: (this.dA - 1) / this.sr * 1000
    };
  };

  /** YIN on the last `win` samples. Same estimator as estimatePitch() in src/audio.worker.ts. Returns hz (0 = none) and confidence. */
  LiveTuner.prototype._yin = function () {
    var n = this.n, x = this.x, sr = this.sr, buf = this.buf, cmnd = this.cmnd;
    var minLag = this.minLag, maxLag = this.maxLag;
    if (n < 256 || maxLag <= minLag + 2) return { hz: 0, confidence: 0 };
    var start = this.w - this.win, i, j, mean = 0, v, energy = 0;
    for (i = 0; i < n; i++) {
      v = 0;
      for (j = 0; j < DOWN; j++) v += buf[(start + i * DOWN + j) & MASK];
      x[i] = v / DOWN; mean += x[i];
    }
    mean /= n;
    for (i = 0; i < n; i++) { x[i] -= mean; energy += x[i] * x[i]; }
    if (energy / n < 0.000012) return { hz: 0, confidence: 0 };
    var running = 0, lag, sum, d;
    cmnd[0] = 1;
    for (lag = 1; lag <= maxLag; lag++) {
      sum = 0;
      for (i = 0; i < n - lag; i += 2) { d = x[i] - x[i + lag]; sum += d * d; }
      running += sum;
      cmnd[lag] = running ? sum * lag / running : 1;
    }
    var chosen = -1;
    for (lag = minLag; lag <= maxLag; lag++) {
      if (cmnd[lag] < 0.16) { while (lag + 1 <= maxLag && cmnd[lag + 1] < cmnd[lag]) lag++; chosen = lag; break; }
    }
    if (chosen < 0) {
      var bestV = 0.28;
      for (lag = minLag; lag <= maxLag; lag++) if (cmnd[lag] < bestV) { bestV = cmnd[lag]; chosen = lag; }
    }
    if (chosen < 0) return { hz: 0, confidence: 0 };
    // octave guards (see the comments on the same block in audio.worker.ts)
    var halved = false, hl = chosen / 2, lo1 = Math.max(minLag, Math.floor(0.9 * hl)), hi1 = Math.min(maxLag, Math.ceil(1.1 * hl)), bestH = -1;
    if (hl >= minLag) {
      for (lag = lo1; lag <= hi1; lag++) if (bestH < 0 || cmnd[lag] < cmnd[bestH]) bestH = lag;
      if (bestH > 0 && cmnd[bestH] < cmnd[chosen] + 0.08 && cmnd[bestH] < 0.22) { chosen = bestH; halved = true; }
    }
    if (!halved && 1.1 * 2 * chosen <= maxLag) {
      var lo2 = Math.max(minLag, Math.floor(0.9 * 2 * chosen)), hi2 = Math.ceil(1.1 * 2 * chosen), best2 = -1;
      for (lag = lo2; lag <= hi2; lag++) if (lag <= maxLag && (best2 < 0 || cmnd[lag] < cmnd[best2])) best2 = lag;
      if (best2 > 0 && cmnd[best2] + 0.1 < cmnd[chosen] && cmnd[best2] < 0.22) chosen = best2;
    }
    var a = cmnd[Math.max(minLag, chosen - 1)], b = cmnd[chosen], c = cmnd[Math.min(maxLag, chosen + 1)], den = 2 * (2 * b - a - c);
    var off = Math.abs(den) > 0.000001 ? clamp((c - a) / den, -0.5, 0.5) : 0;
    var hz = sr / (DOWN * (chosen + off)), confidence = clamp(1 - b, 0, 1);
    return hz >= MIN_HZ && hz <= MAX_HZ ? { hz: hz, confidence: confidence } : { hz: 0, confidence: 0 };
  };

  /** One 10 ms analysis step: update the pitch estimate, the correction and the target shift ratio. */
  LiveTuner.prototype._analyse = function () {
    var r = this._yin(), h = this.hist, hopSec = this.hop / this.sr, i;
    h.shift(); h.push(r.hz);
    var f = r.hz && r.confidence >= CONF_GATE ? r.hz : 0;
    if (f) {
      var local = [];
      for (i = 0; i < h.length; i++) if (h[i]) local.push(h[i]);
      if (local.length >= 2) { var med = median(local); if (Math.abs(12 * Math.log2(f / med)) > 5) f = med; }
    }
    if (f) {
      this.hz = f;
      this.period = clamp(this.sr / f, this.sr / MAX_HZ, this.sr / MIN_HZ);
      var cents = 0;
      if (this.enabled && this.strength > 0) {
        var midi = 69 + 12 * Math.log2(f / 440), note = nearestScaleNote(midi, this.tonic, this.steps);
        // hysteresis: stay on the current note until another one is clearly closer
        if (this.curNote !== null && this.curNote !== note && Math.abs(this.curNote - midi) < Math.abs(note - midi) + 0.2) note = this.curNote;
        this.curNote = note;
        var amount = Math.pow(Math.max(0, Math.min(100, this.strength)) / 100, 1.25); // same curve as audio.worker.ts
        cents = (note - midi) * amount * 100;
      } else this.curNote = null;
      var alpha = 1 - Math.exp(-hopSec / (Math.max(2, Math.min(60, this.retuneMs)) / 1000));
      this.corrCents = this.wasVoiced ? this.corrCents + (cents - this.corrCents) * alpha : cents;
      this.wasVoiced = true;
    } else {
      this.hz = 0; this.wasVoiced = false; this.curNote = null;
      this.corrCents *= Math.exp(-hopSec / 0.03);   // relax to "no correction" over ~30 ms
    }
    this.ratioTarget = clamp(Math.pow(2, this.corrCents / 1200) * this.shiftRatio, MIN_RATIO, MAX_RATIO);
  };

  /** Catmull-Rom read of the delay line at `d` samples behind the write head. */
  LiveTuner.prototype._read = function (d) {
    var pos = this.w - d, i0 = Math.floor(pos), f = pos - i0, b = this.buf;
    var cm = b[(i0 - 1) & MASK], c0 = b[i0 & MASK], c1 = b[(i0 + 1) & MASK], c2 = b[(i0 + 2) & MASK];
    var a1 = -0.5 * cm + 1.5 * c0 - 1.5 * c1 + 0.5 * c2, b1 = cm - 2.5 * c0 + 2 * c1 - 0.5 * c2, c = -0.5 * cm + 0.5 * c1;
    return ((a1 * f + b1) * f + c) * f + c0;
  };

  /** If the read delay left its window, jump by whole source periods under a short cross-fade. */
  LiveTuner.prototype._maybeJump = function () {
    var P = this.period, d = this.dA, hi = LO + 2 * P;
    if (d >= LO && d <= hi) return;
    var k = Math.round((LO + P - d) / P);
    if (k === 0) k = d < LO ? 1 : -1;
    var dNew = d + k * P;
    var L = clamp(Math.round(P * 0.5), 64, XF_MAX), m = Math.max(2, Math.round(P * 0.12));
    var buf = this.buf, ro = Math.floor(this.w - d), best = -Infinity, bc = 0, c, j, rn, s, e, a, b, score, dc;
    // refine the jump so the two heads are in phase over the cross-fade (forward-looking window, all in the past)
    for (c = -m; c <= m; c++) {
      dc = dNew + c;
      if (dc < L + 12) continue;
      rn = Math.floor(this.w - dc); s = 0; e = 1e-9;
      for (j = 0; j < L; j += 2) { a = buf[(ro + j) & MASK]; b = buf[(rn + j) & MASK]; s += a * b; e += b * b; }
      score = s / Math.sqrt(e);
      if (score > best) { best = score; bc = c; }
    }
    if (best > 0) dNew += bc;
    this.dB = d; this.dA = dNew; this.fading = true; this.t = 0; this.tStep = 1 / L; this.jumps++;
  };

  /** Mono block in, mono block out (may be the same array). */
  LiveTuner.prototype.process = function (input, output, frames) {
    var buf = this.buf, i, x, y, yB, step;
    for (i = 0; i < frames; i++) {
      x = input[i];
      if (!(x === x) || x > 8 || x < -8) x = 0;      // NaN / absurd values must never enter the feedback-free delay line
      buf[this.w & MASK] = x; this.w++;
      if (++this.sinceHop >= this.hop) { this.sinceHop = 0; this._analyse(); }
      this.ratio += (this.ratioTarget - this.ratio) * this.ratioK;
      step = 1 - this.ratio;
      y = this._read(this.dA);
      if (this.fading) {
        yB = this._read(this.dB);
        y = yB + (y - yB) * this.t;
        this.t += this.tStep; this.dB += step;
        if (this.t >= 1) this.fading = false;
      }
      this.dA += step;
      if (!this.fading) this._maybeJump();
      output[i] = y;
    }
  };

  if (typeof registerProcessor === 'function' && typeof AudioWorkletProcessor === 'function') {
    var STATS_EVERY = 25; // blocks (~67 ms at 48 kHz / 128 frames)
    class DfoxTunerProcessor extends AudioWorkletProcessor {
      constructor() {
        super();
        this.core = new LiveTuner(sampleRate);
        this.alive = true; this.blocks = 0; this.silence = new Float32Array(128);
        this.port.onmessage = (event) => {
          var d = event.data;
          if (!d) return;
          if (d.type === 'params') this.core.setParams(d);
          else if (d.type === 'dispose') this.alive = false;
        };
      }
      process(inputs, outputs) {
        if (!this.alive) return false;
        var out = outputs[0];
        if (!out || !out.length) return true;
        var frames = out[0].length, inp = inputs[0] && inputs[0][0];
        if (!inp || inp.length < frames) { if (this.silence.length < frames) this.silence = new Float32Array(frames); inp = this.silence; }
        this.core.process(inp, out[0], frames);
        for (var c = 1; c < out.length; c++) out[c].set(out[0]);
        if (++this.blocks >= STATS_EVERY) {
          this.blocks = 0;
          var s = this.core.stats();
          this.port.postMessage({ type: 'stats', hz: s.hz, voiced: s.voiced, correctionCents: s.correctionCents, latencyMs: s.latencyMs });
        }
        return true;
      }
    }
    registerProcessor('dfox-tuner', DfoxTunerProcessor);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { LiveTuner: LiveTuner };
})();
