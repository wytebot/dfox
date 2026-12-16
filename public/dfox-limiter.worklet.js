/**
 * Onion master limiter: brickwall look-ahead limiter with 4x inter-sample (true-peak) detection.
 *
 * One file, two uses:
 *   - registered as the AudioWorkletProcessor 'dfox-limiter' (live master bus AND the offline export pass);
 *   - the pure `LookaheadLimiter` class is exported for Node unit tests (tests/test-limiter.js).
 *
 * Algorithm (per sample, all channels linked so the stereo image never shifts):
 *   1. Detect: Catmull-Rom 4x interpolation of the segments on both sides of each sample (same estimator as
 *      src/mastering.ts), so inter-sample peaks that would clip a DAC are caught.
 *   2. Required gain req[k] = ceiling / peak(k)  (1 when below the ceiling).
 *   3. Sliding minimum of req over the look-ahead window (monotonic deque, O(1) per sample).
 *   4. Causal box average of that minimum over the same window -> a smooth attack ramp that is still guaranteed
 *      to be <= req[k] at the moment sample k leaves the delay line.
 *   5. Program-dependent release: small gain reduction recovers fast (transient material), deep or sustained
 *      reduction recovers slowly (no pumping).
 * Latency = lookahead + 2 samples (see latencySamples()).
 */
(function () {
  'use strict';

  var CEILING_MARGIN = 0.995; // ~0.04 dB safety so the cubic estimate never lands a hair above the ceiling
  var REL_STEPS = 32;

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function dbToLin(db) { return Math.pow(10, db / 20); }

  /** Max |value| at t = .25, .5, .75 on the segment p1 -> p2 (Catmull-Rom, matches src/mastering.ts). */
  function segmentPeak(p0, p1, p2, p3) {
    var a = -0.5 * p0 + 1.5 * p1 - 1.5 * p2 + 0.5 * p3;
    var b = p0 - 2.5 * p1 + 2 * p2 - 0.5 * p3;
    var c = -0.5 * p0 + 0.5 * p2;
    var m = 0, t, v;
    for (t = 0.25; t < 1; t += 0.25) {
      v = ((a * t + b) * t + c) * t + p1;
      if (v < 0) v = -v;
      if (v > m) m = v;
    }
    return m;
  }

  function LookaheadLimiter(sampleRate, opts) {
    opts = opts || {};
    this.sr = sampleRate;
    this.channels = opts.channels || 2;
    this.lookaheadMs = clamp(opts.lookaheadMs || 3, 1, 10);
    this.L = Math.max(8, Math.round(sampleRate * this.lookaheadMs / 1000));
    this.latencySamples = this.L + 2;
    this.D = this.L + 3; // delay / req / deque ring size
    this.ceilingDb = -1;
    this.ceiling = dbToLin(-1) * CEILING_MARGIN;
    this.releaseMs = 120;
    this.relTable = new Float64Array(REL_STEPS);
    this.setCeilingDb(opts.ceilingDb === undefined ? -1 : opts.ceilingDb);
    this.setReleaseMs(opts.releaseMs || 120);
    this.bypass = false;
    this.reset();
  }

  LookaheadLimiter.prototype.reset = function () {
    var c, D = this.D;
    this.dly = [];
    this.hist = [];
    for (c = 0; c < this.channels; c++) { this.dly.push(new Float64Array(D)); this.hist.push(new Float64Array(4)); }
    this.req = new Float64Array(D);
    this.dq = new Float64Array(D);
    this.head = 0; this.tail = 0;
    this.mnRing = new Float64Array(this.L + 1);
    this.sum = 0;
    this.n = 0;      // frames consumed
    this.g = 1;      // smoothed gain
    this.minGain = 1; // lowest gain since the last takeMeter()
  };

  LookaheadLimiter.prototype.setCeilingDb = function (db) {
    this.ceilingDb = clamp(db, -24, 0);
    this.ceiling = dbToLin(this.ceilingDb) * CEILING_MARGIN;
  };

  LookaheadLimiter.prototype.setReleaseMs = function (ms) {
    this.releaseMs = clamp(ms, 20, 1500);
    // Release coefficient per depth step: shallow reduction -> 0.5x base, deep (>= ~6 dB) -> 2x base.
    for (var i = 0; i < REL_STEPS; i++) {
      var depth = i / (REL_STEPS - 1);
      var relMs = this.releaseMs * (0.5 + depth * 1.5);
      this.relTable[i] = 1 - Math.exp(-1 / (this.sr * relMs / 1000));
    }
  };

  /** Returns the deepest gain (linear, <= 1) since the previous call and resets it. */
  LookaheadLimiter.prototype.takeMeter = function () {
    var m = this.minGain; this.minGain = 1; return m;
  };

  /**
   * @param {Float32Array[]} inCh   input channels (missing channels are treated as silence)
   * @param {Float32Array[]} outCh  output channels (same frame count)
   * @param {number} frames
   */
  LookaheadLimiter.prototype.process = function (inCh, outCh, frames) {
    var C = this.channels, L = this.L, D = this.D, ceil = this.ceiling;
    var dly = this.dly, hist = this.hist, req = this.req, dq = this.dq, mnRing = this.mnRing, relTable = this.relTable;
    var i, c, x, h, n, k, m, peak, p, rq, mn, sm, slot, old, step, depth, coef;
    for (i = 0; i < frames; i++) {
      n = this.n;
      peak = 0;
      for (c = 0; c < C; c++) {
        x = inCh[c] ? inCh[c][i] : 0;
        if (x !== x || x === Infinity || x === -Infinity) x = 0; // NaN / Inf guard
        dly[c][n % D] = x;
        h = hist[c];
        // history before this sample: h[0..3] = x[n-4..n-1]; centre sample is x[n-2] = h[2]
        if (n >= 2) {
          p = h[2] < 0 ? -h[2] : h[2];
          if (p > peak) peak = p;
          p = segmentPeak(h[0], h[1], h[2], h[3]); if (p > peak) peak = p;   // segment x[n-3] -> x[n-2]
          p = segmentPeak(h[1], h[2], h[3], x);    if (p > peak) peak = p;   // segment x[n-2] -> x[n-1]
        }
        h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; h[3] = x;
      }
      k = n - 2;                 // index whose requirement was just determined
      m = k - L;                 // index leaving the delay line now
      if (k >= 0) {
        rq = peak > ceil ? ceil / peak : 1;
        req[k % D] = rq;
        // pop stale front (index < m), then push k keeping req non-decreasing from front to back
        while (this.tail > this.head && dq[this.head % D] < m) this.head++;
        while (this.tail > this.head && req[dq[(this.tail - 1) % D] % D] >= rq) this.tail--;
        dq[this.tail % D] = k; this.tail++;
        if (m >= 0) {
          mn = req[dq[this.head % D] % D];
          slot = m % (L + 1);
          old = mnRing[slot];
          mnRing[slot] = mn;
          this.sum += mn - old;
          sm = this.sum / (m + 1 < L + 1 ? m + 1 : L + 1);
          if (sm < this.g) this.g = sm;
          else {
            depth = (1 - this.g) * 6; if (depth > 1) depth = 1;
            step = (depth * (REL_STEPS - 1)) | 0;
            coef = relTable[step];
            this.g += (1 - this.g) * coef;
            if (this.g > sm) this.g = sm;
          }
          if (this.g > 1) this.g = 1;
          if (this.g < this.minGain) this.minGain = this.g;
          for (c = 0; c < C; c++) if (outCh[c]) outCh[c][i] = this.bypass ? dly[c][m % D] : dly[c][m % D] * this.g;
          this.n = n + 1;
          continue;
        }
      }
      for (c = 0; c < C; c++) if (outCh[c]) outCh[c][i] = 0;
      this.n = n + 1;
    }
  };

  /** Latency in samples for a given rate / look-ahead (mirrors the constructor; used by the offline export). */
  LookaheadLimiter.latency = function (sampleRate, lookaheadMs) {
    return Math.max(8, Math.round(sampleRate * clamp(lookaheadMs || 3, 1, 10) / 1000)) + 2;
  };

  // ---- AudioWorklet registration (skipped under Node) ----
  if (typeof AudioWorkletProcessor !== 'undefined' && typeof registerProcessor === 'function') {
    var METER_EVERY = 8; // blocks of 128 frames (~21 ms @ 48 kHz) between MessagePort updates

    class DfoxLimiterProcessor extends AudioWorkletProcessor {
      constructor(options) {
        super();
        var o = (options && options.processorOptions) || {};
        this.core = new LookaheadLimiter(sampleRate, {
          channels: 2,
          lookaheadMs: o.lookaheadMs,
          ceilingDb: o.ceilingDb,
          releaseMs: o.releaseMs
        });
        this.silence = new Float32Array(128);
        this.blocks = 0; this.inPeak = 0; this.outPeak = 0;
        this.port.onmessage = (event) => {
          var d = event.data;
          if (!d || d.type !== 'config') return;
          if (typeof d.ceilingDb === 'number') this.core.setCeilingDb(d.ceilingDb);
          if (typeof d.releaseMs === 'number') this.core.setReleaseMs(d.releaseMs);
          if (typeof d.bypass === 'boolean') this.core.bypass = d.bypass;
        };
      }
      process(inputs, outputs) {
        var out = outputs[0];
        if (!out || !out.length) return true;
        var inp = inputs[0] || [];
        var frames = out[0].length, c, i, v;
        var a = inp[0] || this.silence, b = inp[1] || a;
        if (a.length < frames) a = this.silence;
        if (b.length < frames) b = a;
        var o0 = out[0], o1 = out[1] || out[0];
        this.core.process([a, b], [o0, o1], frames);
        for (i = 0; i < frames; i++) {
          v = a[i] < 0 ? -a[i] : a[i]; if (v > this.inPeak) this.inPeak = v;
          v = b[i] < 0 ? -b[i] : b[i]; if (v > this.inPeak) this.inPeak = v;
          v = o0[i] < 0 ? -o0[i] : o0[i]; if (v > this.outPeak) this.outPeak = v;
          v = o1[i] < 0 ? -o1[i] : o1[i]; if (v > this.outPeak) this.outPeak = v;
        }
        if (++this.blocks >= METER_EVERY) {
          this.blocks = 0;
          var g = this.core.takeMeter();
          this.port.postMessage({ type: 'meter', grDb: g < 1 ? -20 * Math.log10(g) : 0, inPeak: this.inPeak, outPeak: this.outPeak });
          this.inPeak = 0; this.outPeak = 0;
        }
        return true;
      }
    }
    registerProcessor('dfox-limiter', DfoxLimiterProcessor);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { LookaheadLimiter: LookaheadLimiter };
})();
