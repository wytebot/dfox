// Off-device test for native/android/cpp/dfox_mix.h (the realtime mixer of the Oboe engine). No Android, JNI or Oboe needed:
//   g++ -std=c++17 -O2 -I native/android/cpp tests/test-native-mix.cpp -o /tmp/test-native-mix && /tmp/test-native-mix
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <random>
#include "dfox_mix.h"
using namespace dfox;

static int fails = 0;
#define CHECK(cond, ...) do { if (!(cond)) { fails++; std::printf("FAIL  "); std::printf(__VA_ARGS__); std::printf("\n"); } } while (0)

// The mixer exactly as it was before this change (per-sample double math, gains stepping once per block).
static void referenceMix(float* o, int n, int64_t pos, int rate, const Item& it, int64_t ff) {
  const Clip& c = *it.clip; const double ratio = (double)c.rate / rate; const float* d = c.data.data(); const int ch = c.channels;
  int64_t i0 = (int64_t)std::max(0.0, std::ceil(it.startFrame - (double)pos));
  for (int64_t i = i0; i < n; i++) {
    double cf = ((double)(pos + i) - it.startFrame) * ratio; int64_t k = (int64_t)cf;
    if (k < 0) continue;
    if (k >= c.frames) break;
    float f = (float)(cf - (double)k); int64_t k2 = (k + 1 < c.frames) ? k + 1 : k;
    float r = 1.f;
    if (ff >= 0) { int64_t dd = pos + i - ff; if (dd < kJoinFade) r = dd <= 0 ? 0.f : (float)dd / (float)kJoinFade; }
    const float gL = it.gl * r, gR = it.gr * r;
    if (ch == 1) { float s = d[k] + (d[k2] - d[k]) * f; o[2 * i] += s * gL; o[2 * i + 1] += s * gR; }
    else { float a = d[k * 2] + (d[k2 * 2] - d[k * 2]) * f, b = d[k * 2 + 1] + (d[k2 * 2 + 1] - d[k * 2 + 1]) * f; o[2 * i] += a * gL; o[2 * i + 1] += b * gR; }
  }
}

static std::shared_ptr<Clip> makeClip(int ch, int rate, int64_t frames, unsigned seed) {
  auto c = std::make_shared<Clip>(); c->channels = ch; c->rate = rate; c->frames = frames; c->data.resize((size_t)(frames * ch));
  std::mt19937 g(seed); std::uniform_real_distribution<float> u(-1.f, 1.f); for (float& v : c->data) v = u(g);
  return c;
}
static Item makeItem(std::shared_ptr<Clip> c, double start, float gl, float gr, bool withState) {
  Item it; it.id = 1; it.clip = c; it.startFrame = start; it.gl = gl; it.gr = gr;
  if (withState) { it.gs = std::make_shared<GainState>(); it.gs->l = gl; it.gs->r = gr; it.gs->init = true; }   // steady state: no ramp
  return it;
}

// Renders `total` frames in blocks of `blk` with both mixers and returns the largest absolute difference.
static double compare(const Item& it, int rate, int total, int blk, bool joinFade) {
  std::vector<float> a((size_t)total * 2, 0.f), b((size_t)total * 2, 0.f);
  Item mine = it; Item ref = it; if (joinFade) { mine.fadeFromFrame = -2; }
  int64_t refFf = -1;
  for (int pos = 0; pos < total; pos += blk) {
    const int n = std::min(blk, total - pos);
    if (joinFade && refFf < 0) refFf = pos;   // the first rendered block starts the fade, as the engine does
    mixItem(a.data() + 2 * pos, n, pos, rate, mine);
    referenceMix(b.data() + 2 * pos, n, pos, rate, ref, refFf);
  }
  double worst = 0; for (size_t i = 0; i < a.size(); i++) worst = std::max(worst, (double)std::fabs(a[i] - b[i]));
  return worst;
}

int main() {
  const int RATE = 48000;
  // 1. Matches the old mixer: mono/stereo, whole and fractional start, several block sizes, clip start/end inside blocks.
  for (int ch = 1; ch <= 2; ch++) for (int blk : {96, 192, 480, 1024}) for (double start : {0.0, 1234.0, 1234.37, 5000.9}) {
    Item it = makeItem(makeClip(ch, RATE, 20000, 7 + ch), start, 0.7f, 0.4f, true);
    const double d = compare(it, RATE, 30000, blk, false);
    CHECK(d < 2e-5, "same-rate ch=%d blk=%d start=%.2f max diff %.3g", ch, blk, start, d);
  }
  // 2. Resampling path (44.1 kHz stem on a 48 kHz device) is unchanged.
  for (int ch = 1; ch <= 2; ch++) {
    Item it = makeItem(makeClip(ch, 44100, 20000, 21 + ch), 777.25, 0.9f, 0.6f, true);
    const double d = compare(it, RATE, 30000, 480, false);
    CHECK(d < 1e-6, "resampled ch=%d max diff %.3g", ch, d);
  }
  // 3. Join fade (a layer that lands while the mix is playing) matches, including the hand-over to the fast path.
  { Item it = makeItem(makeClip(2, RATE, 20000, 5), 0.0, 1.f, 1.f, true);
    const double d = compare(it, RATE, 6000, 192, true); CHECK(d < 2e-5, "join fade max diff %.3g", d); }
  // 4. Fader step: the old mixer jumps in ONE sample, the new one ramps over kGainRamp frames and ends exactly on target.
  { auto dc = std::make_shared<Clip>(); dc->channels = 1; dc->rate = RATE; dc->frames = 100000; dc->data.assign(100000, 1.f);
    Item it = makeItem(dc, 0.0, 1.f, 1.f, false); it.gs = std::make_shared<GainState>();
    std::vector<float> o(2 * 480, 0.f);
    it.gl = it.gr = 0.2f; mixItem(o.data(), 480, 0, RATE, it);                 // steady at 0.2 (first block: no ramp)
    std::fill(o.begin(), o.end(), 0.f); it.gl = it.gr = 1.0f; mixItem(o.data(), 480, 480, RATE, it);   // fader jumps to 1.0
    double maxStep = 0; for (int i = 1; i < 480; i++) maxStep = std::max(maxStep, (double)std::fabs(o[2 * i] - o[2 * (i - 1)]));
    CHECK(maxStep < 0.8 / kGainRamp + 1e-4, "fader ramp step %.5f (old mixer: 0.8 in one sample)", maxStep);
    CHECK(std::fabs(o[2 * 479] - 1.0f) < 1e-6, "ramp ends on target (%.6f)", o[2 * 479]);
    CHECK(o[0] > 0.2f && o[0] < 0.21f, "ramp starts from the previous gain (%.5f)", o[0]);
    std::printf("fader 0.2 -> 1.0: largest sample-to-sample step %.5f (the old mixer stepped 0.8000)\n", maxStep); }
  // 5. Items outside the block are skipped but still track the target gain, so they do not ramp from stale state when they start.
  { Item it = makeItem(makeClip(1, RATE, 1000, 3), 100000.0, 0.5f, 0.5f, false); it.gs = std::make_shared<GainState>();
    std::vector<float> o(2 * 480, 0.f); mixItem(o.data(), 480, 0, RATE, it);
    bool silent = true; for (float v : o) if (v != 0.f) silent = false;
    CHECK(silent, "future clip leaves the block untouched"); CHECK(it.gs->init && it.gs->l == 0.5f, "skipped item still records its gain"); }
  { Item it = makeItem(makeClip(1, RATE, 1000, 3), 0.0, 0.5f, 0.5f, true);
    std::vector<float> o(2 * 480, 0.f); mixItem(o.data(), 480, 5000, RATE, it);
    bool silent = true; for (float v : o) if (v != 0.f) silent = false; CHECK(silent, "finished clip leaves the block untouched"); }
  // 6. Block shorter than the ramp: ramp length is clamped to the block and still lands on the target.
  { auto dc = std::make_shared<Clip>(); dc->channels = 1; dc->rate = RATE; dc->frames = 5000; dc->data.assign(5000, 1.f);
    Item it = makeItem(dc, 0.0, 0.0f, 0.0f, true); it.gl = it.gr = 1.f; std::vector<float> o(2 * 64, 0.f);
    mixItem(o.data(), 64, 0, RATE, it); CHECK(std::fabs(o[2 * 63] - 1.f) < 1e-6, "short block lands on target (%.6f)", o[2 * 63]); }

  // 7. Speed. 24 stereo stems; `active` of them under the playhead. Indicative only (desktop CPU, not a phone), compare the two numbers.
  for (int active : {24, 6}) {
    std::vector<Item> items; for (int i = 0; i < 24; i++) {
      const bool on = i < active; items.push_back(makeItem(makeClip(2, RATE, 3 * 60 * RATE / 8, 100 + i), on ? 1000.37 + i * 3 : 4.0e7, 0.3f, 0.3f, true)); }
    // 3-minute stems are generated at 1/8 length to keep the test light; positions stay inside them.
    std::vector<float> o(2 * 480); volatile float sink = 0; const int BLOCKS = 4000;
    auto t0 = std::chrono::steady_clock::now();
    for (int b = 0; b < BLOCKS; b++) { std::fill(o.begin(), o.end(), 0.f); for (Item& it : items) referenceMix(o.data(), 480, (int64_t)b * 480, RATE, it, -1); sink = sink + o[7]; }
    auto t1 = std::chrono::steady_clock::now();
    Mix m; m.items = items; for (Item& it : m.items) it.startFrame = std::round(it.startFrame);   // nSetMix rounds same-rate stems
    for (int b = 0; b < BLOCKS; b++) { std::fill(o.begin(), o.end(), 0.f); mixBlock(o.data(), 480, (int64_t)b * 480, RATE, m); sink = sink + o[7]; }
    auto t2 = std::chrono::steady_clock::now();
    const double oldUs = std::chrono::duration<double, std::micro>(t1 - t0).count() / BLOCKS, newUs = std::chrono::duration<double, std::micro>(t2 - t1).count() / BLOCKS;
    std::printf("24 stems, %2d under the playhead: old %.1f us/block, new %.1f us/block (%.1fx faster; a 480-frame block has a 10000 us budget)\n", active, oldUs, newUs, oldUs / newUs);
  }
  if (fails) { std::printf("%d check(s) failed\n", fails); return 1; }
  std::printf("all native mixer checks passed\n"); return 0;
}
