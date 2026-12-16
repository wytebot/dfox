// Onion native mixing core: no JNI, no Oboe, so it can be unit-tested on a laptop (tests/test-native-mix.cpp).
// Everything here runs on the realtime audio thread: no locks, no allocation, no logging.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <memory>
#include <vector>

namespace dfox {

struct Clip { std::vector<float> data; int channels = 1; int rate = 48000; int64_t frames = 0; };

// The gain an item actually reached at the end of its last block. setMix builds a NEW Mix on every edit, so this is shared
// between consecutive mixes (see nSetMix). Only the audio thread writes it. A fader or pan move then ramps over ~10 ms
// instead of stepping once per block, which is what produced zipper noise / crackle while dragging a fader.
struct GainState { float l = 0, r = 0; bool init = false; };

// fadeFromFrame: -1 = no fade, -2 = start a short fade-in at the first rendered block (a clip that joins a mix that is already playing).
struct Item {
  int id = 0; std::shared_ptr<Clip> clip; std::shared_ptr<GainState> gs;
  double startFrame = 0; float gl = 1, gr = 1; mutable int64_t fadeFromFrame = -1;
};
constexpr int64_t kJoinFade = 256;
constexpr int kGainRamp = 480;   // frames (~10 ms at 48 kHz)
struct Mix { std::vector<Item> items; float master = 1.4f; int64_t endFrame = INT64_MAX; };

// Adds one item's contribution for output frames [pos, pos + n) into the interleaved stereo buffer `o`.
inline void mixItem(float* o, int n, int64_t pos, int rate, const Item& it) {
  const Clip& c = *it.clip;
  const float g1l = it.gl, g1r = it.gr;
  float g0l = g1l, g0r = g1r;
  if (GainState* gs = it.gs.get()) {
    if (gs->init) { g0l = gs->l; g0r = gs->r; }
    gs->l = g1l; gs->r = g1r; gs->init = true;   // every return path below leaves the state at the target
  }
  if (it.fadeFromFrame == -2) it.fadeFromFrame = pos;
  const int64_t ff = it.fadeFromFrame, frames = c.frames;
  const int ch = c.channels; const float* d = c.data.data();

  // Cheap whole-block rejects: this is the common case with many layers (most clips are not under the playhead).
  if (it.startFrame - (double)pos >= (double)n) return;                         // clip starts after this block
  const double ratio = (double)c.rate / (double)rate;
  if (((double)pos - it.startFrame) * ratio >= (double)frames) return;           // clip ended before this block
  const int64_t i0 = (int64_t)std::max(0.0, std::ceil(it.startFrame - (double)pos));
  if (i0 >= n) return;

  const int rampN = (g0l != g1l || g0r != g1r) ? std::min(n, kGainRamp) : 0;
  const float dl = g1l - g0l, dr = g1r - g0r;
  auto gainAt = [&](int64_t i, float& gl, float& gr) {
    if (i < rampN) { const float t = (float)(i + 1) / (float)rampN; gl = g0l + dl * t; gr = g0r + dr * t; }
    else { gl = g1l; gr = g1r; }
  };

  // Fast path: stem rate == device rate and no join fade left. With whole-frame placement (nSetMix rounds startFrame) every
  // output frame maps to one source frame, so there is no per-sample double math and no interpolation at all.
  if (c.rate == rate && (ff < 0 || pos - ff >= kJoinFade)) {
    double cf0 = (double)(pos + i0) - it.startFrame; if (cf0 < 0) cf0 = 0;
    const int64_t k0 = (int64_t)cf0; const float f = (float)(cf0 - (double)k0);
    if (k0 >= frames) return;
    const int64_t cnt = std::min<int64_t>((int64_t)n - i0, frames - k0);
    const bool lerp = f > 1e-6f;
    float* out = o + 2 * i0;
    if (ch == 1) {
      for (int64_t j = 0; j < cnt; j++) {
        float gl, gr; gainAt(i0 + j, gl, gr);
        const int64_t k = k0 + j; float s = d[k];
        if (lerp) { const int64_t k2 = k + 1 < frames ? k + 1 : k; s += (d[k2] - s) * f; }
        out[2 * j] += s * gl; out[2 * j + 1] += s * gr;
      }
    } else {
      for (int64_t j = 0; j < cnt; j++) {
        float gl, gr; gainAt(i0 + j, gl, gr);
        const int64_t k = k0 + j; float a = d[2 * k], b = d[2 * k + 1];
        if (lerp) { const int64_t k2 = k + 1 < frames ? k + 1 : k; a += (d[2 * k2] - a) * f; b += (d[2 * k2 + 1] - b) * f; }
        out[2 * j] += a * gl; out[2 * j + 1] += b * gr;
      }
    }
    return;
  }

  // General path: resampling (stem rate != device rate) and/or a join fade in progress.
  for (int64_t i = i0; i < n; i++) {
    const double cf = ((double)(pos + i) - it.startFrame) * ratio; const int64_t k = (int64_t)cf;
    if (k < 0) continue;   // negative nudge: this output frame is before the clip's first sample
    if (k >= frames) break;
    const float f = (float)(cf - (double)k); const int64_t k2 = (k + 1 < frames) ? k + 1 : k;
    float r = 1.f;
    if (ff >= 0) { const int64_t dd = pos + i - ff; if (dd < kJoinFade) r = dd <= 0 ? 0.f : (float)dd / (float)kJoinFade; }
    float gl, gr; gainAt(i, gl, gr); gl *= r; gr *= r;
    if (ch == 1) { const float s = d[k] + (d[k2] - d[k]) * f; o[2 * i] += s * gl; o[2 * i + 1] += s * gr; }
    else {
      const float a = d[k * 2] + (d[k2 * 2] - d[k * 2]) * f, b = d[k * 2 + 1] + (d[k2 * 2 + 1] - d[k * 2 + 1]) * f;
      o[2 * i] += a * gl; o[2 * i + 1] += b * gr;
    }
  }
}

inline void mixBlock(float* o, int n, int64_t pos, int rate, const Mix& m) {
  for (const Item& it : m.items) mixItem(o, n, pos, rate, it);
}

}  // namespace dfox
