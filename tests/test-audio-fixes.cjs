// Invariants for the playback / crackle / load fixes. Source-level checks plus one numeric check on the real transient curve.
// Run: npm run test:audio-fixes
const fs = require('fs');
const path = require('path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let fails = 0;
const check = (name, ok, detail = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };

const audio = read('src/audio.ts');
const master = read('src/masterBus.ts');
const native = read('src/nativeAudio.ts');
const studio = read('src/useStudio.ts');
const cpp = read('native/android/cpp/dfox_engine.cpp');

// Regression: all advertised effects must reach the DSP graph. Performance
// bypass belongs to the live `lite()` policy, not a global whitelist.
check('all supported FX remain in the rack catalogue', /'chorus'.*'gate'.*'saturation'.*'spring'.*'vocalDepth'/.test(audio));
check('connectTrackEffects does not globally disable effects outside a short whitelist', !/for\s*\(const k of Object\.keys\(fx\)[\s\S]{0,180}enabled=false/.test(audio));
check('voice character pitch cards alter playback rate', /voiceSemitones\('Super high',[\s\S]*voiceSemitones\('Baby voice'[\s\S]*Math\.pow\(2,semis\/12\)/.test(audio));

// 1. Buffering and latency
check('live AudioContext uses playback latency hint', audio.includes("new AudioContext({latencyHint:'playback'})"));
check('AudioContext no longer forces 44.1 kHz', !/new AudioContext\(\{[^}]*sampleRate:\s*44100/.test(audio));
check('play() lead: low .25 / mid .14 / high .08', audio.includes("lead=tier==='low'?.25:tier==='mid'?.14:.08"));

// 2. Vocal + beat stays on the native mixer; pocket lives in the stem
check('native gate no longer checks beatPocketEnabled', !/!sendsUsed&&!this\.forceWeb&&!this\.beatPocketEnabled/.test(audio));
check('renderClipStem applies beat pocket to beat stems', /track\.kind==='beat'&&this\.beatPocketEnabled\?applyBeatPocket\(off,fxOut\)/.test(audio));
check('beat stems are keyed by pocket state', native.includes('stemSalt') && /stemSalt:\(t\)=>t\.kind==='beat'&&this\.beatPocketEnabled/.test(audio));
check('STEM_VERSION kept at 1 (pocket stems keyed by salt, caches stay valid)', /STEM_VERSION='1'/.test(native));

// 3. Clipping and transient
check('MASTER_FADER is unity', /const MASTER_FADER=1\.0;/.test(audio));
check('PUNCH_BOOST toned down to 1.0', /const PUNCH_BOOST=1\.0;/.test(audio));
check('transient envelope low-pass is 180 Hz', audio.includes("fast=bq(ctx,'lowpass',180,.707)"));
check('transient control passes a floor shaper into G.gain', audio.includes('floor.curve=transientFloorCurve()') && audio.includes('floor.connect(G.gain)'));
check('MasterBus pads clipper -6 dB / +6 dB', master.includes('preTrim.gain.value = 0.5') && master.includes('postTrim.gain.value = 2'));
check('MasterBus clipper not oversampled live', master.includes("this.clipper.oversample = live ? 'none' : '4x'"));

// Numeric: the real transientFloorCurve from source keeps the gain (1 + control) at or above 0.15 across the whole control range
const curveLine = audio.split('\n').find((l) => l.startsWith('const transientFloorCurve'));
let curveOk = false, minGain = NaN;
try {
  const body = curveLine.replace(/^const transientFloorCurve=/, '').replace(/:Float32Array(<ArrayBuffer>)?/, '').replace(/;\s*$/, '');
  const curve = new Function('Float32Array', `return (${body})();`)(Float32Array);
  minGain = Infinity;
  for (let i = -300; i <= 300; i++) {           // control values well beyond [-1, 1]; the WaveShaper clamps its input there
    const x = Math.max(-1, Math.min(1, i / 100));
    const y = curve[Math.round((x + 1) * (curve.length - 1) / 2)];
    minGain = Math.min(minGain, 1 + y);
  }
  curveOk = minGain >= 0.15 - 1e-6;
} catch (e) { curveOk = false; }
check('transient gain never drops below 0.15 (numeric)', curveOk, `min gain ${minGain.toFixed(3)}`);

// 4. CPU and default load
check('shaper oversampling is none on live low/mid tiers', /\?'4x':'none'/.test(audio));
check('live low tier bypasses bass, transient, de-esser', audio.includes("k==='bass'||k==='transient'||k==='deesser'"));
check('monitor adds no punch chain on slow devices', audio.includes("perfTier()!=='high'"));
check('voiceBehind uses no convolver in live playback', audio.includes("room:AudioNode=liveCtx?bq(ctx,'lowpass',2400,.7):ctx.createConvolver()"));
check('new vocal tracks: no EQ/reverb/deesser/limiter/plugins by default',
  !/effects\.(eq|reverb|deesser|limiter)=\{[^}]*enabled:true/.test(studio.split('function makeTrack')[1].split('const clone')[0]));
check('default take volume is at most 1.0', /volume:1\.0,/.test(studio) && !/volume:1\.2,/.test(studio));
check('default take has no stacked bass/transient', !/voiceDefaults[\s\S]*?bass:\{\.\.\.t\.effects\.bass/.test(studio));
check('slider drags debounce 1500 ms', studio.includes('structural?220:1500'));

// 4b. Rendered playback: the browser path plays one offline-mixed buffer, and stop cancels a render in progress
check('browser playback renders the mix first (rendered path on by default)', /renderedPlayback=true/.test(audio) && /const buffer=await this\.renderedBuffer\(tracks\)/.test(audio));
check('rendered playback plays one source and fades the old one on edits', /this\.sources=\[src\];this\.extras=\[\];this\.live=new Map\(\);this\.renderFade=fade/.test(audio) && audio.includes('o.stop(when+.03)'));
check('stop() cancels a render still in progress', /stop\(\)\{\s*this\.renderTicket\+\+/.test(audio));
check('render cache keyed on the full session state', audio.includes('JSON.stringify(tracks,ids)'));

// 5. Native playback profile
check('playback output uses shared, no-perf-mode profile', cpp.includes('oboe::PerformanceMode::None') && cpp.includes('oboe::SharingMode::Shared'));
check('low latency kept only while mic input is open', cpp.includes('const bool monitoring = in != nullptr;'));
check('native output buffer default is 4096 frames', cpp.includes('outBufferFrames = 4096'));

console.log(fails ? `\n${fails} check(s) failed` : '\nall audio-fix invariants pass');
process.exit(fails ? 1 : 0);
