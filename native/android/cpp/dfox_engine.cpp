// Onion native audio engine (Oboe): low-latency stem mixer + sample-aligned microphone capture on ONE clock.
// Playback = lock-free mix of pre-rendered stems (effects are rendered offline by the JS engine, so no DSP runs here).
#include <jni.h>
#include <oboe/Oboe.h>
#include <android/log.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <memory>
#include <mutex>
#include <thread>
#include <unordered_map>
#include <vector>

#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, "DfoxAudio", __VA_ARGS__)
namespace {
struct Clip { std::vector<float> data; int channels = 1; int rate = 48000; int64_t frames = 0; };
// fadeOutFrom: -1 = stays, -2 = start fading out at the first rendered block (a stem that was replaced by a re-render), otherwise the frame the fade-out began.
// fadeFromFrame: -1 = no fade, -2 = start a short fade-in at the first rendered block (a clip that joins a mix that is already playing).
struct Item { int id = 0; std::shared_ptr<Clip> clip; double startFrame = 0; float gl = 1, gr = 1; mutable int64_t fadeFromFrame = -1; mutable int64_t fadeOutFrom = -1; };
constexpr int64_t kJoinFade = 768;   // ~16 ms at 48 kHz: a re-rendered layer cross-fades with the stem it replaces, so an effect change never cuts or clicks
struct Mix { std::vector<Item> items; float master = .82f; int64_t endFrame = INT64_MAX; };

class Engine : public oboe::AudioStreamDataCallback, public oboe::AudioStreamErrorCallback {
 public:
  std::shared_ptr<oboe::AudioStream> out, in;
  int rate = 48000;
  std::mutex ctl;
  std::unordered_map<int, std::shared_ptr<Clip>> clips;
  std::atomic<Mix*> active{nullptr};
  std::vector<std::pair<Mix*, std::chrono::steady_clock::time_point>> grave;
  std::atomic<int64_t> playFrame{0};
  std::atomic<bool> playing{false}, ended{false}, restartNeeded{false}, running{false};
  // recording
  std::atomic<int> recState{0};            // 0 idle, 1 armed (waiting for first samples), 2 recording
  std::atomic<int64_t> rtFrames{0}, takeStartFrame{0}, dropped{0};
  std::vector<float> ring; std::atomic<uint64_t> wr{0}, rd{0};
  std::thread drainThread; std::atomic<bool> drainRun{false};
  std::mutex takeMu; std::vector<float> take, peaks;
  std::atomic<float> inPeak{0}, outPeak{0};
  std::vector<float> inTmp = std::vector<float>(16384);
  int64_t idleFrames = 0;
  // adaptive output buffer: grows one burst at a time after an underrun and is remembered across stream restarts
  int32_t outBufferFrames = 0, lastXRun = 0; std::chrono::steady_clock::time_point lastBump{};
  std::atomic<int32_t> xrunsPub{0}, bufferPub{0};   // read lock-free by nPoll

  // ---------- streams ----------
  bool openOutput() {
    oboe::AudioStreamBuilder b;
    b.setDirection(oboe::Direction::Output)->setPerformanceMode(oboe::PerformanceMode::LowLatency)
     ->setSharingMode(oboe::SharingMode::Exclusive)->setFormat(oboe::AudioFormat::Float)
     ->setChannelCount(oboe::ChannelCount::Stereo)->setSampleRate(rate)
     ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::Medium)
     ->setUsage(oboe::Usage::Media)->setContentType(oboe::ContentType::Music)
     ->setDataCallback(this)->setErrorCallback(this);
    if (b.openStream(out) != oboe::Result::OK) { out.reset(); return false; }
    const int32_t burst = out->getFramesPerBurst(), cap = out->getBufferCapacityInFrames();
    int32_t want = std::max(burst * 2, outBufferFrames);
    if (cap > 0) want = std::min(cap, want);
    auto r = out->setBufferSizeInFrames(want);
    bufferPub = r ? r.value() : out->getBufferSizeInFrames();
    auto xr = out->getXRunCount(); lastXRun = xr ? xr.value() : 0; xrunsPub = lastXRun;
    return true;
  }
  // Called ONLY from nPoll (never from the audio callback) with E->ctl held: after an underrun, give the output one more burst of headroom.
  void maybeGrowOutputBuffer() {
    if (!out || !playing.load()) return;
    auto xr = out->getXRunCount(); if (!xr) return;
    const int32_t n = xr.value();
    if (n < lastXRun) { lastXRun = n; return; }   // counter reset (stream reopened)
    xrunsPub = n;
    if (n == lastXRun) return;
    lastXRun = n;
    const auto now = std::chrono::steady_clock::now();
    if (now - lastBump < std::chrono::milliseconds(350)) return;   // one underrun burst = one step
    const int32_t burst = out->getFramesPerBurst(), cap = out->getBufferCapacityInFrames(), cur = out->getBufferSizeInFrames();
    if (burst <= 0 || cap <= 0 || cur >= cap) return;
    auto r = out->setBufferSizeInFrames(std::min(cap, cur + burst));
    if (r) { outBufferFrames = r.value(); bufferPub = r.value(); lastBump = now; }
  }
  bool openInput() {
    if (in) return true;
    oboe::AudioStreamBuilder b;
    b.setDirection(oboe::Direction::Input)->setPerformanceMode(oboe::PerformanceMode::LowLatency)
     ->setSharingMode(oboe::SharingMode::Exclusive)->setFormat(oboe::AudioFormat::Float)
     ->setChannelCount(oboe::ChannelCount::Mono)->setSampleRate(rate)
     ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::Medium)
     ->setInputPreset(oboe::InputPreset::VoicePerformance);
    if (b.openStream(in) != oboe::Result::OK) { in.reset(); return false; }
    return true;
  }
  void ensureRunning() {
    if (!out) return;
    auto st = out->getState();
    if (st != oboe::StreamState::Started && st != oboe::StreamState::Starting) out->requestStart();
    idleFrames = 0;
  }
  void onErrorAfterClose(oboe::AudioStream*, oboe::Result) override {
    restartNeeded = true;
    std::thread([this] { std::lock_guard<std::mutex> l(ctl); if (!running) return; out.reset(); if (openOutput()) { out->requestStart(); restartNeeded = false; } }).detach();
  }

  // ---------- realtime ----------
  void render(float* o, int n, int64_t pos, const Mix& m) {
    for (const Item& it : m.items) {
      if (it.fadeFromFrame == -2) it.fadeFromFrame = pos;
      if (it.fadeOutFrom == -2) it.fadeOutFrom = pos;
      const int64_t fo = it.fadeOutFrom;
      const int64_t ff = it.fadeFromFrame;
      const Clip& c = *it.clip; const double ratio = (double)c.rate / rate; const float* d = c.data.data(); const int ch = c.channels;
      int64_t i0 = (int64_t)std::max(0.0, std::ceil(it.startFrame - (double)pos));
      for (int64_t i = i0; i < n; i++) {
        double cf = ((double)(pos + i) - it.startFrame) * ratio; int64_t k = (int64_t)cf;
        if (k < 0) continue;   // negative nudge: this output frame is before the clip's first sample
        if (k >= c.frames) break;
        float f = (float)(cf - (double)k); int64_t k2 = (k + 1 < c.frames) ? k + 1 : k;
        float r = 1.f;
        if (ff >= 0) { int64_t dd = pos + i - ff; if (dd < kJoinFade) r = dd <= 0 ? 0.f : (float)dd / (float)kJoinFade; }
        if (fo >= 0) { int64_t de = pos + i - fo; if (de >= kJoinFade) break; if (de > 0) r *= 1.f - (float)de / (float)kJoinFade; }
        const float gL = it.gl * r, gR = it.gr * r;
        if (ch == 1) { float s = d[k] + (d[k2] - d[k]) * f; o[2 * i] += s * gL; o[2 * i + 1] += s * gR; }
        else { float a = d[k * 2] + (d[k2 * 2] - d[k * 2]) * f, b = d[k * 2 + 1] + (d[k2 * 2 + 1] - d[k * 2 + 1]) * f; o[2 * i] += a * gL; o[2 * i + 1] += b * gR; }
      }
    }
    float pk = 0;
    for (int i = 0; i < n * 2; i++) {
      float x = o[i] * m.master, ax = std::fabs(x);
      // Smooth native output ceiling matched to the web master target (-0.8 dBFS).
      // The asymptote stays below full scale, leaving a little downstream headroom.
      constexpr float ceiling = 0.91201084f, knee = 0.82f, span = ceiling - knee;
      if (ax > knee) x = (x < 0 ? -1.f : 1.f) * (knee + span * std::tanh((ax - knee) / span));
      o[i] = x; if (std::fabs(x) > pk) pk = std::fabs(x);
    }
    if (pk > outPeak.load(std::memory_order_relaxed)) outPeak.store(pk, std::memory_order_relaxed);
  }
  void readInput(int64_t pos) {
    if (!in) return;
    int64_t total = 0; float pk = 0;
    for (;;) {
      auto r = in->read(inTmp.data(), (int32_t)inTmp.size(), 0);
      if (!r || r.value() <= 0) break;
      int32_t got = r.value(); total += got;
      uint64_t w = wr.load(std::memory_order_relaxed), rdv = rd.load(std::memory_order_acquire);
      for (int32_t i = 0; i < got; i++) {
        float s = inTmp[i]; float a = std::fabs(s); if (a > pk) pk = a;
        if (w - rdv >= ring.size()) { dropped++; continue; }
        ring[w % ring.size()] = s; w++;
      }
      wr.store(w, std::memory_order_release);
      if (got < (int32_t)inTmp.size()) break;
    }
    if (total > 0 && recState.load() == 1) {
      // The newest sample just read was captured ~(input latency) ago and the beat it answers was heard
      // (output + input latency) ago, so the take's first sample belongs at: now - roundTrip - (n - 1).
      takeStartFrame.store(pos - rtFrames.load() - (total - 1));
      recState.store(2, std::memory_order_release);
    }
    if (pk > inPeak.load(std::memory_order_relaxed)) inPeak.store(pk, std::memory_order_relaxed);
  }
  oboe::DataCallbackResult onAudioReady(oboe::AudioStream*, void* data, int32_t n) override {
    float* o = static_cast<float*>(data); std::memset(o, 0, sizeof(float) * 2 * n);
    int64_t pos = playFrame.load(std::memory_order_relaxed);
    bool pl = playing.load(std::memory_order_acquire);
    if (pl) {
      Mix* m = active.load(std::memory_order_acquire);
      if (m) render(o, n, pos, *m);
      playFrame.store(pos + n, std::memory_order_relaxed);
      if (m && pos + n >= m->endFrame) { playing.store(false); ended.store(true); }
      idleFrames = 0;
    }
    if (recState.load(std::memory_order_acquire) != 0) { readInput(pos); idleFrames = 0; }
    if (!pl && recState.load() == 0) { idleFrames += n; if (idleFrames > (int64_t)rate * 8) return oboe::DataCallbackResult::Stop; }   // idle: let the audio hardware sleep
    return oboe::DataCallbackResult::Continue;
  }

  // ---------- control ----------
  void retire(Mix* old) {
    auto now = std::chrono::steady_clock::now();
    if (old) grave.emplace_back(old, now);
    for (auto it = grave.begin(); it != grave.end();) {
      if (now - it->second > std::chrono::seconds(3)) { delete it->first; it = grave.erase(it); } else ++it;
    }
  }
  void drainOnce() {
    uint64_t r = rd.load(std::memory_order_relaxed), w = wr.load(std::memory_order_acquire);
    if (r == w) return;
    std::lock_guard<std::mutex> l(takeMu);
    size_t before = take.size();
    for (; r < w; r++) take.push_back(ring[r % ring.size()]);
    rd.store(r, std::memory_order_release);
    // one peak per 512 samples for the live waveform
    size_t from = (peaks.size()) * 512;
    for (; from + 512 <= take.size(); from += 512) { float m = 0; for (size_t i = from; i < from + 512; i++) m = std::max(m, std::fabs(take[i])); peaks.push_back(m); }
    (void)before;
  }
  void closeStreams() {
    if (out) { out->requestStop(); out->close(); out.reset(); }
    if (in) { in->requestStop(); in->close(); in.reset(); }
  }
};
Engine* E = nullptr;
std::mutex gMu;
}  // namespace

extern "C" {
#define FN(ret, name) JNIEXPORT ret JNICALL Java_com_dfox_studio_DfoxNative_##name

FN(jintArray, nStart)(JNIEnv* env, jobject, jint sr) {
  std::lock_guard<std::mutex> g(gMu);
  if (!E) E = new Engine();
  std::lock_guard<std::mutex> l(E->ctl);
  E->closeStreams(); E->rate = sr; E->running = true;
  if (!E->openOutput()) { E->running = false; return nullptr; }
  E->rate = E->out->getSampleRate();
  E->out->requestStart();
  jint v[3] = {E->rate, E->out->getFramesPerBurst(), E->out->getAudioApi() == oboe::AudioApi::AAudio ? 1 : 0};
  jintArray a = env->NewIntArray(3); env->SetIntArrayRegion(a, 0, 3, v); return a;
}
FN(void, nShutdown)(JNIEnv*, jobject) {
  if (!E) return;
  std::lock_guard<std::mutex> l(E->ctl);
  E->running = false; E->playing = false; E->recState = 0; E->drainRun = false;
  if (E->drainThread.joinable()) E->drainThread.join();
  E->closeStreams();
}
FN(jboolean, nLoadClip)(JNIEnv*, jobject, jint id, jint channels, jint rate, jlong frames) {
  if (!E || channels < 1 || channels > 2 || frames <= 0 || frames * channels > 160000000LL) return JNI_FALSE;
  auto c = std::make_shared<Clip>(); c->channels = channels; c->rate = rate; c->frames = frames; c->data.assign((size_t)(frames * channels), 0.f);
  std::lock_guard<std::mutex> l(E->ctl); E->clips[id] = c; return JNI_TRUE;
}
FN(void, nClipChunk)(JNIEnv* env, jobject, jint id, jbyteArray bytes, jlong offsetFrames) {
  if (!E) return;
  std::shared_ptr<Clip> c; { std::lock_guard<std::mutex> l(E->ctl); auto it = E->clips.find(id); if (it == E->clips.end()) return; c = it->second; }
  jsize len = env->GetArrayLength(bytes); jbyte* p = env->GetByteArrayElements(bytes, nullptr); if (!p) return;
  // clipChunk payloads are little-endian Float32 PCM; keep the browser/offline
  // renderer's precision instead of quantizing every native stem to 16-bit.
  size_t samples = (size_t)len / sizeof(float), base = (size_t)offsetFrames * c->channels;
  for (size_t i = 0; i < samples && base + i < c->data.size(); i++) {
    float sample = 0.f; std::memcpy(&sample, p + i * sizeof(float), sizeof(float));
    c->data[base + i] = std::isfinite(sample) ? sample : 0.f;
  }
  env->ReleaseByteArrayElements(bytes, p, JNI_ABORT);
}
// Loads a stem written by DfoxAudioPlugin (or the disk cache): 20-byte little-endian header
// [ 'D','F','3','2' | int32 channels | int32 sampleRate | int64 frames ] followed by raw Float32 PCM.
// Returns [channels, sampleRate, frames] or null when the file is missing, malformed or truncated.
FN(jlongArray, nLoadClipFile)(JNIEnv* env, jobject, jint id, jstring jpath) {
  if (!E || !jpath) return nullptr;
  const char* path = env->GetStringUTFChars(jpath, nullptr); if (!path) return nullptr;
  FILE* f = std::fopen(path, "rb"); env->ReleaseStringUTFChars(jpath, path);
  if (!f) return nullptr;
  uint8_t hdr[20]; int32_t ch = 0, rate = 0; int64_t frames = 0;
  bool ok = std::fread(hdr, 1, sizeof(hdr), f) == sizeof(hdr) && std::memcmp(hdr, "DF32", 4) == 0;
  if (ok) {   // memcpy, not a struct cast: no alignment assumptions (all supported Android ABIs are little-endian)
    std::memcpy(&ch, hdr + 4, 4); std::memcpy(&rate, hdr + 8, 4); std::memcpy(&frames, hdr + 12, 8);
    ok = ch >= 1 && ch <= 2 && rate >= 8000 && rate <= 192000 && frames > 0 && frames <= 160000000LL && frames * ch <= 160000000LL;
  }
  std::shared_ptr<Clip> c;
  if (ok) {
    c = std::make_shared<Clip>(); c->channels = ch; c->rate = rate; c->frames = frames;
    const size_t total = (size_t)(frames * ch);
    c->data.assign(total, 0.f);
    // Read outside E->ctl: a big stem must never block the control mutex (and with it play/stop).
    ok = std::fread(c->data.data(), sizeof(float), total, f) == total;
    if (ok) for (float& v : c->data) if (!std::isfinite(v)) v = 0.f;
  }
  std::fclose(f);
  if (!ok) return nullptr;
  { std::lock_guard<std::mutex> l(E->ctl); E->clips[id] = c; }
  jlong v[3] = {(jlong)ch, (jlong)rate, (jlong)frames};
  jlongArray a = env->NewLongArray(3); env->SetLongArrayRegion(a, 0, 3, v); return a;
}
FN(void, nDropClip)(JNIEnv*, jobject, jint id) { if (!E) return; std::lock_guard<std::mutex> l(E->ctl); E->clips.erase(id); }
FN(void, nSetMix)(JNIEnv* env, jobject, jintArray ids, jdoubleArray starts, jfloatArray gains, jfloatArray pans, jfloat master, jdouble endSec) {
  if (!E) return;
  jsize n = env->GetArrayLength(ids);
  std::vector<jint> id(n); std::vector<jdouble> st(n); std::vector<jfloat> ga(n), pa(n);
  env->GetIntArrayRegion(ids, 0, n, id.data()); env->GetDoubleArrayRegion(starts, 0, n, st.data());
  env->GetFloatArrayRegion(gains, 0, n, ga.data()); env->GetFloatArrayRegion(pans, 0, n, pa.data());
  auto* m = new Mix(); m->master = master; m->endFrame = endSec > 0 ? (int64_t)(endSec * E->rate) : INT64_MAX;
  std::lock_guard<std::mutex> l(E->ctl);
  for (jsize i = 0; i < n; i++) {
    auto f = E->clips.find(id[i]); if (f == E->clips.end()) continue;
    Item it; it.id = id[i]; it.clip = f->second; it.startFrame = st[i] * E->rate;
    float g = std::max(0.f, ga[i]), p = std::max(-1.f, std::min(1.f, pa[i]));
    if (it.clip->channels == 1) { float ang = (p + 1.f) * (float)M_PI / 4.f; it.gl = g * std::cos(ang); it.gr = g * std::sin(ang); }
    else { it.gl = g * (p > 0 ? std::cos(p * (float)M_PI / 2.f) : 1.f); it.gr = g * (p < 0 ? std::cos(-p * (float)M_PI / 2.f) : 1.f); }
    m->items.push_back(std::move(it));
  }
  // A layer that joins a mix that is already sounding (its stem just finished rendering) fades in over ~5 ms instead of clicking in mid-waveform.
  if (E->playing.load()) {
    Mix* cur = E->active.load(std::memory_order_acquire);   // only replaced under E->ctl, which we hold
    const double curPlay = (double)E->playFrame.load();
    for (Item& it : m->items) {
      bool known = false;
      if (cur) for (const Item& o : cur->items) if (o.id == it.id) { known = true; break; }
      if (!known && it.startFrame < curPlay) it.fadeFromFrame = -2;
    }
    // A stem that was replaced by a re-render (or removed) fades out over the same ~16 ms while its successor fades in, instead of being cut.
    if (cur) {
      std::vector<Item> leaving;
      for (const Item& o : cur->items) {
        bool kept = false;
        for (const Item& it : m->items) if (it.id == o.id) { kept = true; break; }
        if (kept) continue;
        if (o.fadeOutFrom >= 0 && curPlay >= (double)(o.fadeOutFrom + kJoinFade)) continue;   // its fade-out has finished
        Item x = o; if (x.fadeOutFrom == -1) x.fadeOutFrom = -2;
        x.fadeFromFrame = -1;
        leaving.push_back(std::move(x));
      }
      for (Item& x : leaving) m->items.push_back(std::move(x));
    }
  }
  E->retire(E->active.exchange(m, std::memory_order_acq_rel));
}
FN(void, nPlay)(JNIEnv*, jobject, jdouble fromSec) {
  if (!E) return; std::lock_guard<std::mutex> l(E->ctl);
  E->playFrame.store((int64_t)(fromSec * E->rate)); E->ended = false; E->playing = true; E->ensureRunning();
}
FN(void, nHalt)(JNIEnv*, jobject) { if (E) E->playing = false; }

FN(jdoubleArray, nRecordStart)(JNIEnv* env, jobject, jdouble userOffsetMs) {
  if (!E || !E->out) return nullptr;
  std::lock_guard<std::mutex> l(E->ctl);
  if (!E->openInput()) return nullptr;
  E->ring.assign((size_t)E->rate * 4, 0.f); E->wr = 0; E->rd = 0; E->dropped = 0;
  { std::lock_guard<std::mutex> t(E->takeMu); E->take.clear(); E->take.reserve((size_t)E->rate * 120); E->peaks.clear(); }
  E->in->requestStart();
  for (int i = 0; i < 60 && E->in->getState() != oboe::StreamState::Started; i++) std::this_thread::sleep_for(std::chrono::milliseconds(5));
  // Measured latencies when the device reports them, otherwise a conservative estimate from the buffer sizes.
  auto lat = [&](std::shared_ptr<oboe::AudioStream>& s) { auto r = s->calculateLatencyMillis(); if (r && r.value() > 0 && r.value() < 400) return r.value();
    return (double)(s->getBufferSizeInFrames() + s->getFramesPerBurst()) * 1000.0 / E->rate; };
  double outMs = lat(E->out), inMs = lat(E->in), rtMs = outMs + inMs + userOffsetMs;
  E->rtFrames = (int64_t)(rtMs * E->rate / 1000.0);
  E->inPeak = 0; E->recState = 1; E->ensureRunning();
  E->drainRun = true; E->drainThread = std::thread([] { while (E->drainRun) { E->drainOnce(); std::this_thread::sleep_for(std::chrono::milliseconds(15)); } E->drainOnce(); });
  for (int i = 0; i < 250 && E->recState.load() != 2; i++) std::this_thread::sleep_for(std::chrono::milliseconds(2));
  if (E->recState.load() != 2) return nullptr;
  double v[4] = {(double)E->takeStartFrame.load() / E->rate, rtMs, outMs, inMs};
  jdoubleArray a = env->NewDoubleArray(4); env->SetDoubleArrayRegion(a, 0, 4, v); return a;
}
FN(jlong, nRecordStop)(JNIEnv*, jobject) {
  if (!E) return 0; std::lock_guard<std::mutex> l(E->ctl);
  E->recState = 0; std::this_thread::sleep_for(std::chrono::milliseconds(40));
  E->drainRun = false; if (E->drainThread.joinable()) E->drainThread.join();
  if (E->in) { E->in->requestStop(); E->in->close(); E->in.reset(); }   // release the mic
  std::lock_guard<std::mutex> t(E->takeMu); return (jlong)E->take.size();
}
FN(jfloatArray, nReadTake)(JNIEnv* env, jobject, jlong offset, jint frames) {
  if (!E) return nullptr; std::lock_guard<std::mutex> t(E->takeMu);
  if (offset < 0 || (size_t)offset >= E->take.size()) return env->NewFloatArray(0);
  jint n = (jint)std::min<size_t>((size_t)frames, E->take.size() - (size_t)offset);
  jfloatArray a = env->NewFloatArray(n); env->SetFloatArrayRegion(a, 0, n, E->take.data() + offset); return a;
}
FN(void, nFreeTake)(JNIEnv*, jobject) { if (!E) return; std::lock_guard<std::mutex> t(E->takeMu); std::vector<float>().swap(E->take); std::vector<float>().swap(E->peaks); }
FN(jfloatArray, nReadPeaks)(JNIEnv* env, jobject, jint from) {
  if (!E) return nullptr; std::lock_guard<std::mutex> t(E->takeMu);
  jint n = from < (jint)E->peaks.size() ? (jint)E->peaks.size() - from : 0;
  jfloatArray a = env->NewFloatArray(n); if (n) env->SetFloatArrayRegion(a, 0, n, E->peaks.data() + from); return a;
}
// [playing, posSec, ended, inPeak, outPeak, recState, peakCount, restartNeeded, dropped, xruns, bufferFrames]
FN(jdoubleArray, nPoll)(JNIEnv* env, jobject) {
  double v[11] = {0};
  if (E) {
    { std::unique_lock<std::mutex> l(E->ctl, std::try_to_lock); if (l.owns_lock()) E->maybeGrowOutputBuffer(); }   // skipped, never blocked, if the control mutex is busy
    size_t pc; { std::lock_guard<std::mutex> t(E->takeMu); pc = E->peaks.size(); }
    v[0] = E->playing; v[1] = (double)E->playFrame.load() / E->rate; v[2] = E->ended; v[3] = E->inPeak.exchange(0); v[4] = E->outPeak.exchange(0);
    v[5] = E->recState; v[6] = (double)pc; v[7] = E->restartNeeded; v[8] = (double)E->dropped.load();
    v[9] = (double)E->xrunsPub.load(); v[10] = (double)E->bufferPub.load();
  }
  jdoubleArray a = env->NewDoubleArray(11); env->SetDoubleArrayRegion(a, 0, 11, v); return a;
}
}  // extern "C"
