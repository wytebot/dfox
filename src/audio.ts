import {applyVocalPlugins,type PluginSettings} from './plugins';
import type {FxCard} from './fxCards';
import {applyChain,chainFor} from './autoChain';
import {NativeMixer,nativeSupported} from './nativeAudio';
import {scheduleLane,laneOf,hasAutomation,valueAt,type TrackAutomation} from './automation';
import {analyseVoice,summarizeTake,type TakeReport} from './voiceFeatures';
import {meydaSource} from './meydaAdapter';
import {estimateRoundTrip,loadRoundTrip,saveRoundTrip} from './latency';
import {matchMic} from './micMatch';
import {limitChannels,cleanVoiceChannels,repairVoiceChannels,detectKeyChannels} from './voiceDsp';
import {voiceGateInPlace} from './voiceGate';
import {perfTier,audioLatencyHint,nativePollMs,isSmoothFx,isHissGuard} from './perf';
import {MasterBus,DEFAULT_MASTER_EQ,DEFAULT_LIMITER,limitOffline,type MasterEq,type MasteringProfile} from './masterBus';
import {masterToTarget,type MasterResult} from './masterRender';
import {MeterTap} from './meterTap';
import {watchAppState,isPickingFile} from './lifecycle';
/** Effect rack catalogue. Device-specific live bypass is handled by `lite()` below; it must not hide or disable effects globally. */
export const LIGHT_FX_KEYS=['pitch','compressor','eq','echo','reverb','bass','chorus','gate','deesser','saturation','limiter','stereo','highpass','flanger','phaser','tremolo','bitcrusher','autopan','ringRobot','ringBell','ringTremor','lofitape','vinyl','sweepLow','sweepBand','sweepTide','voiceHigh','voiceBaby','voiceBehind','exciter','transient','autowah','spring','parallel','vocalDepth'] as const;
/** Every supported effect is renderable. On low-tier devices, `lite()` selectively bypasses costly live-only extras while offline export retains the full chain. */
export const RENDER_FX_KEYS:readonly EffectKey[]=[...LIGHT_FX_KEYS];
export type EffectKey = 'pitch'|'compressor'|'eq'|'echo'|'reverb'|'bass'|'chorus'|'gate'|'deesser'|'saturation'|'limiter'|'stereo'|'highpass'|'flanger'|'phaser'|'tremolo'|'bitcrusher'|'autopan'|'ringRobot'|'ringBell'|'ringTremor'|'lofitape'|'vinyl'|'sweepLow'|'sweepBand'|'sweepTide'|'voiceHigh'|'voiceBaby'|'voiceBehind'|'exciter'|'transient'|'autowah'|'spring'|'parallel'|'vocalDepth';
/** Effects whose presets used to share one slot are now separate effects, each with its own switch and slider and able to run together. */
export const VOICE_KEYS=['voiceHigh','voiceBaby','voiceBehind'] as const;
export const RING_KEYS=['ringRobot','ringBell','ringTremor'] as const;
export const SWEEP_KEYS=['sweepLow','sweepBand','sweepTide'] as const;
export const VARIANT_PRESET:Record<typeof VOICE_KEYS[number]|typeof RING_KEYS[number]|typeof SWEEP_KEYS[number],string>={voiceHigh:'Super high',voiceBaby:'Baby voice',voiceBehind:'Distant voice',ringRobot:'Robot voice',ringBell:'Metallic bell',ringTremor:'Slow tremor',sweepLow:'Low-pass sweep',sweepBand:'Band-pass sweep',sweepTide:'Slow tide'};
const LEGACY_SPLIT:Record<string,Record<string,EffectKey>>={voice:{'Super high':'voiceHigh','Baby voice':'voiceBaby','Behind you':'voiceBehind'},ringmod:{'Robot voice':'ringRobot','Metallic bell':'ringBell','Slow tremor':'ringTremor'},filtersweep:{'Low-pass sweep':'sweepLow','Band-pass sweep':'sweepBand','Slow tide':'sweepTide'}};
/** Moves settings saved before the split (`voice`, `ringmod`, `filtersweep` with a preset) onto the matching separate effect. Safe on any input. */
export function migrateEffects<T extends Record<string,any>|undefined|null>(raw:T):Partial<Record<EffectKey,EffectState>>{
 const out:Record<string,any>={...(raw||{})};
 for(const [old,map] of Object.entries(LEGACY_SPLIT)){
  const st=out[old];if(!(old in out))continue;delete out[old];
  const target=st&&typeof st==='object'?map[String(st.preset)]:undefined;
  if(target&&!out[target])out[target]={...st,preset:VARIANT_PRESET[target as keyof typeof VARIANT_PRESET]};
 }
 // The former voice preset shared the EQ label 'Behind you'; keep existing projects audible after its unique rename.
 if(out.voiceBehind?.preset==='Behind you')out.voiceBehind={...out.voiceBehind,preset:'Distant voice'};
 return out;
}
/** One band of the parametric EQ (eq effect, preset 'Parametric'). */
export type EqBand={type:'lowshelf'|'peaking'|'highshelf';freq:number;q:number;gain:number};
export const DEFAULT_EQ_BANDS:EqBand[]=[{type:'lowshelf',freq:100,q:.7,gain:0},{type:'peaking',freq:400,q:1,gain:0},{type:'peaking',freq:3000,q:1,gain:0},{type:'highshelf',freq:10000,q:.7,gain:0}];
/** `bands` drives the parametric EQ; `decayS`/`preDelayMs`/`damping` (0..100) override the reverb room preset (unset = preset). */
export type EffectState = {enabled:boolean;/** Echo only: beat division the delay time follows ('1/4','1/8','1/8d','1/16','1/8t'); `timeMs` is kept in step with the project tempo. */sync?:string; amount:number; mix:number; preset:string; timeMs?:number; feedback?:number; strength?:number;retuneSpeedMs?:number;bands?:EqBand[];/** De-esser: explicit listening frequency (Hz), threshold (dB) and maximum gain reduction (dB at amount 50; the amount slider scales it). When freqHz is set the de-esser uses these instead of its preset. */freqHz?:number;thresholdDb?:number;reductionDb?:number;/** Auto-pan speed in cycles per second (set by the Panning card). */rateHz?:number;decayS?:number;preDelayMs?:number;damping?:number};
export type AudioClip = {id:string;buffer:AudioBuffer;offsetMs:number;/** Crop window in frames of `buffer`. The whole take stays in memory; playback and export only read this part. */crop?:{from:number;to:number};/** Non-destructive fade lengths in milliseconds, applied during live playback and every render path. */fadeInMs?:number;fadeOutMs?:number;effects?:Record<EffectKey,EffectState>;volume?:number;pan?:number;pitchSemitones?:number;dry?:AudioBuffer;/** Set by Auto Clean (session only): the take is already repaired, steadied and levelled. */cleaned?:boolean;/** Vocal polish: settings used (saved), level name (saved) and the pre-polish buffer for Undo (session only, like `dry`). */polish?:{clean:number;power:number;width:number};polishLevel?:'light'|'balanced'|'strong';unpolished?:AudioBuffer;/** Crop (session only): the full take, where the kept part starts inside it, and the kept buffer itself. The tail can be dragged back only while `cur` is still the clip's buffer. */trimFull?:{buffer:AudioBuffer;startSec:number;cur:AudioBuffer}};
export type Track = {id:string;name:string;kind:'vocal'|'beat'|'choir';color:string;buffer:AudioBuffer;clips?:AudioClip[];volume:number;pan:number;muted:boolean;solo:boolean;pitchSemitones?:number;voiceShift?:number;proTools?:string[];fxCards?:FxCard[];offsetMs?:number;effects:Record<EffectKey,EffectState>;/** Vocal tone plugins (Mud cut / Presence / Air), amounts 0..1, applied before the effects chain. */plugins?:PluginSettings;fxPresets?:string[];fxBase?:Record<EffectKey,EffectState>;manualFx?:EffectKey[];createdAt:number;/** Input trim in dB, applied before the effects chain (-24..+12). */trimDb?:number;/** Post-fader sends (0..100) to the shared reverb and echo buses. */sendReverb?:number;sendEcho?:number;/** Volume / pan lanes (time/value points). A lane with points replaces the static fader for that parameter. */automation?:TrackAutomation};
export const hasSend=(t:Pick<Track,'sendReverb'|'sendEcho'>)=>(t.sendReverb||0)>0||(t.sendEcho||0)>0;
/** The part of a clip that plays: its crop window (frames of `buffer`), or the whole buffer. Cheap: no audio is copied. */
export function clipWindow(c:AudioClip){const sr=c.buffer.sampleRate,len=c.buffer.length;const from=Math.min(Math.max(0,Math.floor(c.crop?.from??0)),Math.max(0,len-1));const to=Math.max(from+1,Math.min(len,Math.floor(c.crop?.to??len)));return{from,to,sr,seconds:(to-from)/sr}}
export function trackClips(t:Track):AudioClip[]{return t.clips?.length?t.clips:[{id:`${t.id}:main`,buffer:t.buffer,offsetMs:t.offsetMs||0}]};
export const defaultEffects = ():Record<EffectKey,EffectState> => ({
 pitch:{enabled:false,amount:50,mix:100,preset:'Natural',strength:95,retuneSpeedMs:retuneForStrength(95)},
 // Every effect starts OFF: a new track is a clean signal and the dock shows no effect icons. The numbers below are only the starting
 // amount/preset an effect gets when the user switches it on (FX page toggle or Strength slider, the dock + picker, or a preset).
 highpass:{enabled:false,amount:22,mix:100,preset:'Vocal rumble cut'},
 gate:{enabled:false,amount:32,mix:100,preset:'Room noise'},
 eq:{enabled:false,amount:50,mix:100,preset:'Vocal clarity'},
 bass:{enabled:false,amount:24,mix:75,preset:'Warmth'},
 deesser:{enabled:false,amount:38,mix:100,preset:'Soft S control'},
 compressor:{enabled:false,amount:45,mix:100,preset:'Vocal'},
 saturation:{enabled:false,amount:18,mix:22,preset:'Warm tape'},
 chorus:{enabled:false,amount:30,mix:28,preset:'Subtle double'},
 echo:{enabled:false,amount:18,mix:12,preset:'8th note bounce',timeMs:240,feedback:30},
 reverb:{enabled:false,amount:28,mix:14,preset:'Medium room'},
 stereo:{enabled:false,amount:45,mix:45,preset:'Natural width'},
 flanger:{enabled:false,amount:35,mix:25,preset:'Classic sweep'},
 phaser:{enabled:false,amount:38,mix:30,preset:'Warm phase'},
 tremolo:{enabled:false,amount:28,mix:55,preset:'Soft pulse'},
 bitcrusher:{enabled:false,amount:35,mix:100,preset:'Lo-fi grit'},
 autopan:{enabled:false,amount:40,mix:100,preset:'Smooth sweep'},
 ringRobot:{enabled:false,amount:55,mix:70,preset:'Robot voice'},
 ringBell:{enabled:false,amount:55,mix:70,preset:'Metallic bell'},
 ringTremor:{enabled:false,amount:55,mix:70,preset:'Slow tremor'},
 lofitape:{enabled:false,amount:30,mix:100,preset:'Warm cassette'},
 vinyl:{enabled:false,amount:30,mix:100,preset:'Dusty record'},
 sweepLow:{enabled:false,amount:50,mix:100,preset:'Low-pass sweep'},
 sweepBand:{enabled:false,amount:50,mix:100,preset:'Band-pass sweep'},
 sweepTide:{enabled:false,amount:50,mix:100,preset:'Slow tide'},
 voiceHigh:{enabled:false,amount:60,mix:100,preset:'Super high'},
 voiceBaby:{enabled:false,amount:60,mix:100,preset:'Baby voice'},
 voiceBehind:{enabled:false,amount:60,mix:100,preset:'Distant voice'},
 exciter:{enabled:false,amount:40,mix:35,preset:'Air lift'},
 transient:{enabled:false,amount:50,mix:100,preset:'Punchy attack'},
 autowah:{enabled:false,amount:50,mix:100,preset:'Classic wah'},
 spring:{enabled:false,amount:40,mix:25,preset:'Surf twang'},
 parallel:{enabled:false,amount:55,mix:35,preset:'New York punch'},
 vocalDepth:{enabled:false,amount:45,mix:32,preset:'Vocal depth'},
 limiter:{enabled:false,amount:30,mix:100,preset:'Transparent peak'}
});
/** Beats are instrumentals: every voice effect starts bypassed (still fully editable by hand). */
export const beatEffects=():Record<EffectKey,EffectState>=>{const e=defaultEffects();(Object.keys(e) as EffectKey[]).forEach(k=>{e[k]={...e[k],enabled:false}});return e};
/** A voice track waiting for its first recording holds a one-sample silent buffer. */
export const isEmptyTrack=(t:Track)=>trackClips(t).every(c=>c.buffer.length<=1);
export const NUDGE_MIN=-1000,NUDGE_MAX=2000;
/** Soft pitch/speed curve: small slider moves give tiny changes (about 0.5 semitone for 10 steps off centre),
 *  and only the far ends reach a big shift. Curve is quadratic so fine control sits around the centre. */
/** Retune speed for a Pitch strength: the stronger the correction, the faster it snaps (100% = 4 ms robotic, 40% = about 26 ms smooth). */
export function retuneForStrength(strength:number){return Math.round(Math.max(4,40-Math.max(0,Math.min(100,strength))*.36))}
export function pitchSemitones(amount:number,strength=70){const d=Math.max(-1,Math.min(1,(amount-50)/50));return Math.sign(d)*d*d*12*(strength/100)}
/** Voice character pitch offset: 'Super high' (+5..+19 st) and 'Baby voice' (+3..+10 st) raise pitch by playback rate, like the Pitch effect. 'Behind you' does not change pitch. */
export function voiceSemitones(preset:string,amount:number){const a=Math.max(0,Math.min(100,Number.isFinite(amount)?amount:0))/100;return preset==='Super high'?5+14*a:preset==='Baby voice'?3+7*a:0}
/** Voice-character cards deliberately use playback-rate pitch: they must affect both the browser renderer and native stems. Other pitch correction/shift tools bake pitch into the buffer and therefore leave duration unchanged. */
export function trackRate(t:Pick<Track,'pitchSemitones'|'effects'>){
 const fx=t.effects;
 const semis=(fx?.voiceHigh?.enabled?voiceSemitones('Super high',fx.voiceHigh.amount):0)
  +(fx?.voiceBaby?.enabled?voiceSemitones('Baby voice',fx.voiceBaby.amount):0);
 return Math.pow(2,semis/12);
}
export function trackSpan(t:Track){const clips=trackClips(t);const rates=clips.map(c=>trackRate({...t,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects}));const offset=Math.min(...clips.map(c=>c.offsetMs/1000));const end=Math.max(0,...clips.map((c,i)=>c.offsetMs/1000+clipWindow(c).seconds/rates[i]));return{rate:rates[0]||1,offset,end}}
export type PresetDef={name:string;genre:string;desc:string;values:Record<string,number>};
export const presets:PresetDef[] = [
 {name:'Afrobeats Lead',genre:'Afrobeats',desc:'Forward, warm lead with controlled ambience',values:{compressor:48,eq:55,reverb:18,echo:14,bass:28}},
 {name:'Amapiano Smooth',genre:'Amapiano',desc:'Soft top end, round low mids and space',values:{compressor:34,eq:42,reverb:32,echo:24,bass:36}},
 {name:'Rap Presence',genre:'Rap',desc:'Dry, present vocal with firm dynamics',values:{compressor:66,eq:65,reverb:8,echo:6,bass:18}},
 {name:'Trap Edge',genre:'Trap',desc:'Bright attack, tighter low end and rhythmic echo',values:{compressor:72,eq:72,reverb:15,echo:34,bass:22}},
 {name:'R&B Velvet',genre:'R&B',desc:'Smooth compression with spacious reverb and delay',values:{compressor:42,eq:48,reverb:42,echo:26,bass:32}},
 {name:'Gospel Lead',genre:'Gospel',desc:'Open, sustained vocal with hall ambience',values:{compressor:40,eq:52,reverb:48,echo:12,bass:24}},
 {name:'Acoustic Natural',genre:'Acoustic',desc:'Gentle control with minimal colour',values:{compressor:22,eq:40,reverb:14,echo:4,bass:18}},
 {name:'Bright Pop',genre:'Pop',desc:'Clear upper mids and polished dynamics',values:{compressor:52,eq:70,reverb:22,echo:12,bass:20}},
 {name:'Soft Spoken',genre:'Spoken',desc:'Intelligible, close and restrained',values:{compressor:58,eq:62,reverb:4,echo:0,bass:14}},
 {name:'Dancehall Bounce',genre:'Dancehall',desc:'Punchy vocal with rhythmic delay and warm low mids',values:{compressor:62,eq:58,reverb:14,echo:42,bass:38,saturation:22,deesser:32}},
 {name:'UK Drill Focus',genre:'Drill',desc:'Dry, tight and forward with controlled low end',values:{compressor:76,eq:68,reverb:5,echo:8,bass:12,saturation:18,limiter:58}},
 {name:'Lo-fi Intimate',genre:'Lo-fi',desc:'Softened top end, warm body and close ambience',values:{compressor:38,eq:32,reverb:22,echo:16,bass:42}},
 {name:'Indie Air',genre:'Indie',desc:'Open vocal with restrained room ambience',values:{compressor:28,eq:62,reverb:34,echo:10,bass:18}},
 {name:'Soulful Lead',genre:'Soul',desc:'Smooth dynamics, warm body and expressive room',values:{compressor:44,eq:52,reverb:36,echo:22,bass:34,deesser:28}},
 {name:'Choir Bed',genre:'Choir',desc:'Soft, spacious starting point for harmony tracks',values:{compressor:32,eq:48,reverb:58,echo:12,bass:20}},
 {name:'Bright Female Pop',genre:'Pop',desc:'Clear presence, smooth sibilance and controlled air',values:{compressor:48,eq:72,reverb:20,echo:14,bass:14,deesser:48,limiter:42}},
 {name:'Afro Soul',genre:'Afro Soul',desc:'Warm rounded vocal with organic room ambience',values:{compressor:40,eq:54,reverb:30,echo:18,bass:38}}
];
/** latencySec: processing delay of the wet path (e.g. DynamicsCompressorNode's ~6 ms lookahead). The dry branch is delayed by the same
 *  amount when blended, so dry + wet stay phase-aligned and don't comb-filter. */
/** Live wet/dry registry: while a live graph is built, every plain effect reports its wet and dry gains here so a Mix slider can move them in place (no rebuild, no restart). */
let mixSink:((key:string,wet:GainNode,dry:GainNode)=>void)|undefined;let mixKey='';
function effectMix(ctx:BaseAudioContext,last:AudioNode,node:AudioNode,state:EffectState,out?:AudioNode,latencySec=0):AudioNode {
 const wet=ctx.createGain(),dry=ctx.createGain(),sum=ctx.createGain();
 if(mixSink&&mixKey&&latencySec===0)mixSink(mixKey,wet,dry);
 const mix=Math.max(0,Math.min(1,state.mix/100));wet.gain.value=mix;dry.gain.value=1-mix;
 last.connect(dry);
 if(latencySec>0&&mix<1){const dly=ctx.createDelay(Math.max(.05,latencySec*2));dly.delayTime.value=latencySec;dry.connect(dly);dly.connect(sum)}else dry.connect(sum);
 last.connect(node);(out||node).connect(wet);wet.connect(sum);return sum;
}
const dbToGain=(db:number)=>Math.pow(10,db/20);
/** Monitor amplifier: base 0.6 plus a fixed +6 dB boost, then the slider's dB offset. */
const MONITOR_BASE=.6,MONITOR_BOOST_DB=6;
const monitorGainFor=(db:number)=>MONITOR_BASE*dbToGain(MONITOR_BOOST_DB+db);
const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
const bq=(ctx:BaseAudioContext,type:BiquadFilterType,f:number,q=.707,gain=0)=>{const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=f;n.Q.value=q;n.gain.value=gain;return n};
/** Chain nodes in series and return {input,output}. */
const series=(ctx:BaseAudioContext,nodes:AudioNode[])=>{const input=ctx.createGain(),output=ctx.createGain();let p:AudioNode=input;for(const n of nodes){p.connect(n);p=n}p.connect(output);return{input,output}};
const noiseCache=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>();
/** Looping hiss / vinyl-crackle bed. Seeded, so live playback and the exported mix sound identical. */
function noiseBed(ctx:BaseAudioContext,kind:'hiss'|'crackle'){
 const cache=noiseCache.get(ctx)||new Map<string,AudioBuffer>();if(!noiseCache.has(ctx))noiseCache.set(ctx,cache);
 const hit=cache.get(kind);if(hit)return hit;
 const sr=ctx.sampleRate,len=Math.floor(sr*(kind==='hiss'?2:4)),b=ctx.createBuffer(1,len,sr),d=b.getChannelData(0);
 let seed=kind==='hiss'?12345:987654;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1};
 if(kind==='hiss'){for(let i=0;i<len;i++)d[i]=rnd()}
 else{
  let lp=0;for(let i=0;i<len;i++){lp+=(rnd()-lp)*.25;d[i]=lp*.05}                       // faint surface noise
  const pops=Math.floor(len/sr*38);                                                     // ~38 pops per second, a few much louder than the rest
  for(let p=0;p<pops;p++){const at=Math.floor((rnd()*.5+.5)*(len-400)),amp=Math.pow(rnd()*.5+.5,2)*(rnd()>.93?1:.45),sgn=rnd()>0?1:-1,tail=20+Math.floor((rnd()*.5+.5)*120);for(let k=0;k<tail&&at+k<len;k++)d[at+k]+=sgn*amp*Math.exp(-k/(tail*.3))*(k%2?-1:1)*.6}
 }
 cache.set(kind,b);return b;
}
const impulseCache=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>();
/** True only while renderClipStem builds its offline chain: stems are for live playback, so on weaker phones they use the lighter reverb tail. */
let stemRender=false;
/** Impulse responses are a few MB each. Keep only the most recent ones: an unbounded cache grew with every slider step and
 *  eventually caused memory pressure, which showed up as stutter on phones. Re-used keys move to the back (most recent). */
const IR_CACHE_LIMIT=10;
function rememberIr(cache:Map<string,AudioBuffer>,key:string,buf:AudioBuffer){
 cache.delete(key);cache.set(key,buf);
 while(cache.size>IR_CACHE_LIMIT){const oldest=cache.keys().next().value;if(oldest===undefined)break;cache.delete(oldest)}
 return buf;
}
function touchIr(cache:Map<string,AudioBuffer>,key:string){
 const hit=cache.get(key);if(hit){cache.delete(key);cache.set(key,hit)}return hit;
}
/** Studio-style reverb tail: pre-delay, discrete early reflections, dense decorrelated late field,
 *  frequency-dependent decay (highs die faster, like real rooms/plates) and a gentle fade-in so it never smears the consonants. */
const REVERB_SPEC:Record<string,{t:number;pre:number;damp:number;early:number;dens:number}>={
 // Vocal pre-delay (25-55 ms): consonants stay upfront and crystal clear while the room blooms behind the voice.
 'Small club':{t:.95,pre:.025,damp:.55,early:7,dens:.7},'Medium room':{t:1.55,pre:.035,damp:.5,early:8,dens:.75},
 'Large hall':{t:4,pre:.048,damp:.55,early:9,dens:.9},'Cathedral':{t:5.5,pre:.055,damp:.55,early:6,dens:.95},
 'Long and narrow':{t:2.8,pre:.018,damp:.55,early:5,dens:.65},'Stereo width':{t:2.0,pre:.012,damp:.45,early:10,dens:.85}
};
/** Spring tank impulse response. Early energy is a falling chirp (dispersion: highs arrive first and sweep down)
 *  giving the 'boing'; the tail is darkening noise with a slow flutter (the spring's ripple). Cached per context. */
const springCache=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>();
const PAR_SPEC:Record<string,{thr:number;ratio:number;att:number;rel:number}>={'New York punch':{thr:-36,ratio:12,att:.003,rel:.15},'Heavy parallel':{thr:-46,ratio:20,att:.001,rel:.25},'Smooth glue':{thr:-28,ratio:5,att:.012,rel:.3}};
const SPRING_SPEC:Record<string,{decay:number;boing:number;dark:number}>={'Surf twang':{decay:2.2,boing:.75,dark:.35},'Dub tank':{decay:3.2,boing:.45,dark:.6},'Short spring':{decay:1.1,boing:.6,dark:.25}};
export function springImpulse(ctx:BaseAudioContext,amount:number,preset:string):AudioBuffer{
 const sp=SPRING_SPEC[preset]||SPRING_SPEC['Surf twang'];
 const a=clamp(Number.isFinite(amount)?amount:0,0,100)/100,sr=ctx.sampleRate;
 const live=typeof OfflineAudioContext==='undefined'||!(ctx instanceof OfflineAudioContext),stem=!live&&stemRender&&perfTier()!=='high';
 const key=`${Math.round(a*10)}:${preset}:${live}:${stem}`;
 let cache=springCache.get(ctx);if(!cache){cache=new Map();springCache.set(ctx,cache)}
 const hit=touchIr(cache,key);if(hit)return hit;
 const decay=sp.decay*(.6+.6*a)*(live?.6:stem?.8:1),len=Math.max(256,Math.floor(sr*(decay+.05))),b=ctx.createBuffer(2,len,sr);
 const chans:Float32Array[]=[];let peak=0;
 for(let c=0;c<2;c++){
  const d=b.getChannelData(c);chans.push(d);
  let seed=((c+1)*2246822519)>>>0;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1};
  const flutter=c?31:27,off=c?.0015:0;   // the second side is offset and detuned to decorrelate the channels
  let lp=0;
  for(let i=0;i<len;i++){
   const t=i/sr,tb=t-off;let v=0;
   if(tb>=0&&tb<.09){const phase=2*Math.PI*(180*tb+(820/38)*(1-Math.exp(-38*tb)));v+=sp.boing*Math.sin(phase)*Math.exp(-tb*30)}
   const env=Math.exp(-6.91*t/decay),k=clamp(.85-sp.dark*Math.min(1,t/decay)*.8,.05,.95);
   lp+=(rnd()-lp)*k;
   const am=1+.35*Math.sin(2*Math.PI*flutter*t)*Math.exp(-t/(decay*.8));
   v+=lp*env*am*(1-Math.exp(-t/.004));
   d[i]=v;peak=Math.max(peak,Math.abs(v));
  }
 }
 const g=peak>0?.9/peak:1;for(const d of chans)for(let i=0;i<d.length;i++)d[i]*=g;
 return rememberIr(cache,key,b);
}
function impulse(ctx:BaseAudioContext,amount:number,preset:string,over:{decayS?:number;preDelayMs?:number;damping?:number}={}){
 amount=Math.round(Math.max(0,Math.min(100,amount))/10)*10; // steps of 10: a slider drag reuses cached impulses instead of generating a new one per step
 const cache=impulseCache.get(ctx)||new Map<string,AudioBuffer>();if(!impulseCache.has(ctx))impulseCache.set(ctx,cache);
 const live=typeof OfflineAudioContext==='undefined'||!(ctx instanceof OfflineAudioContext),stem=!live&&stemRender&&perfTier()!=='high';
 const decayO=over.decayS==null?undefined:Math.round(clamp(over.decayS,.2,8)*4)/4,preO=over.preDelayMs==null?undefined:Math.round(clamp(over.preDelayMs,0,120)),dampO=over.damping==null?undefined:Math.round(clamp(over.damping,0,100)/5)*5;
 const cacheKey=`${ctx.sampleRate}:${amount}:${preset}:${decayO??''}:${preO??''}:${dampO??''}:${live?'live'+perfTier():stem?'stem'+perfTier():'full'}`;const cached=touchIr(cache,cacheKey);if(cached)return cached;
 const sp=REVERB_SPEC[preset]||REVERB_SPEC['Small club'];
 const sr=ctx.sampleRate,preSec=preO==null?sp.pre:preO/1000,damp=dampO==null?sp.damp:dampO/100*.9,liveScale=live?(perfTier()==='low'?.45:perfTier()==='mid'?.6:.7):stem?(perfTier()==='low'?.6:.8):1,irCap=live?(perfTier()==='low'?1.2:perfTier()==='mid'?1.8:3.2):stem?(perfTier()==='low'?1.8:2.4):Infinity,decay=Math.min((decayO??sp.t*(.7+amount/160))*liveScale,irCap),length=Math.max(64,Math.floor(sr*(decay+preSec))),b=ctx.createBuffer(2,length,sr);
 const pre=Math.floor(preSec*sr);
 for(let c=0;c<2;c++){
  const d=b.getChannelData(c);let seed=(c+1)*2654435761>>>0;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296*2-1};
  let lp=0;
  for(let i=pre;i<length;i++){
   const t=(i-pre)/sr,env=Math.exp(-6.91*t/decay);            // -60 dB at the decay time
   const fade=Math.min(1,t/.012);                            // soft onset keeps words intelligible
   // high frequencies decay faster: one-pole low-pass whose cutoff falls with time
   const k=clamp(.9-damp*Math.min(1,t/decay)*.85,.08,.95);
   lp+= (rnd()-lp)*k;
   // The last 35% eases to true zero, so the tail dies away instead of stopping at an edge.
   const left=(length-1-i)/((length-pre)*.35),out=left<1?Math.sin(left*Math.PI/2)**2:1;
   d[i]=lp*env*fade*out*(.55+sp.dens*.45);
  }
  // discrete early reflections (different for L and R for width)
  for(let e=0;e<sp.early;e++){const pos=pre+Math.floor((.004+Math.abs(rnd())*.05+e*.006)*sr);if(pos<length)d[pos]+=(rnd()>0?1:-1)*(.9-e*.08)*(c===0?1:.92)}
 }
 return rememberIr(cache,cacheKey,b);
}
/** Hiss guard. The mic is captured raw (no phone noise suppression or auto-gain), so its noise floor is heard as a steady "shhh"
 *  next to the voice, live and in takes. This is a downward expander on the HIGH band only (above ~2.8 kHz): the level of the whole
 *  signal drives it, so when nobody is singing the hiss band is pulled down (max -14 dB) and the low band (voice body, room tone) is
 *  untouched. out = low + (in - low) x gain, which is exactly the input when the gain is 1, so the voice itself is never altered.
 *  One graph shared by the live monitor, Web Audio recording and the offline pass on native takes. */
let hissCurve:Float32Array|undefined;
function hissGuard(ctx:BaseAudioContext,input:AudioNode):{out:AudioNode;nodes:AudioNode[]}{
 if(!hissCurve){
  const N=4096,thrDb=-42,slope=1.5,floorDb=-14,c=new Float32Array(N);
  for(let i=0;i<N;i++){const x=Math.abs(i*2/(N-1)-1),db=20*Math.log10(Math.max(x,1e-5)),g=Math.max(floorDb,Math.min(0,(db-thrDb)*slope));c[i]=dbToGain(g)}
  hissCurve=c;
 }
 const low=bq(ctx,'lowpass',2800,.707),neg=ctx.createGain(),high=ctx.createGain(),G=ctx.createGain(),out=ctx.createGain();
 const rect=ctx.createWaveShaper(),env=bq(ctx,'lowpass',25,.707),ws=ctx.createWaveShaper();
 neg.gain.value=-1;G.gain.value=0;rect.curve=new Float32Array([1,0,1]);rect.oversample='none';ws.curve=hissCurve;ws.oversample='none';
 input.connect(low);low.connect(out);                 // low band passes untouched
 input.connect(high);low.connect(neg);neg.connect(high);high.connect(G);G.connect(out);   // high band = input - low, scaled by the expander
 input.connect(rect);rect.connect(env);env.connect(ws);ws.connect(G.gain);
 return {out,nodes:[low,neg,high,G,out,rect,env,ws]};
}
/** Offline hiss guard for a finished take (native recordings bypass the Web Audio input chain). Returns the take unchanged if anything fails. */
export async function hissGuardBuffer(src:AudioBuffer):Promise<AudioBuffer>{
 try{
  // 1) adaptive noise gate (learns the floor, so it works at any recording gain), 2) the band-split hiss expander.
  const gated=new AudioBuffer({length:src.length,numberOfChannels:src.numberOfChannels,sampleRate:src.sampleRate});
  const chs:Float32Array[]=[];
  for(let c=0;c<src.numberOfChannels;c++){const d=src.getChannelData(c).slice();gated.copyToChannel(d as Float32Array<ArrayBuffer>,c);chs.push(gated.getChannelData(c))}
  voiceGateInPlace(chs,src.sampleRate);
  const off=new OfflineAudioContext(gated.numberOfChannels,gated.length,gated.sampleRate),s=off.createBufferSource();s.buffer=gated;
  const g=hissGuard(off,s);g.out.connect(off.destination);s.start(0);
  return await off.startRendering();
 }catch{return src}
}
/** Beats per repeat for each tempo-synced delay division. */
export const SYNC_BEATS:Record<string,number>={'1/4':1,'1/8':.5,'1/8d':.75,'1/16':.25,'1/8t':1/3};
/** Delay time in ms that lands on the metronome grid at `bpm`. A division too long for the delay line (1.4 s) is halved until it fits. */
export function syncDelayMs(bpm:number,division:string){
 const b=Math.max(40,Math.min(240,bpm||120));let ms=60000/b*(SYNC_BEATS[division]??.5);
 while(ms>1400)ms/=2;
 return Math.round(Math.max(20,ms)*10)/10;
}
/** The tempo shown in Studio (the metronome and grid use the same value). */
export function currentBpm(){try{return Math.max(40,Math.min(240,Number(localStorage.getItem('dfox.bpm'))||120))}catch{return 120}}
const ECHO_PRESET_MS:Record<string,number>={'Right to left':420,'8th note bounce':240,'Resonant buzz':90,'Slinky':310,'Coin drop':160,'Slapback':110,'Dotted quarter':360,'Ping-pong':430,'Triplet bounce':320};
/** Seconds an echo's repeats take to die away (to about -50 dB), so they are not cut off when the audio ends. Capped at 8 s. */
function echoTail(e:EffectState){
 const pr=e.preset,t=clamp((e.timeMs??(ECHO_PRESET_MS[pr]??180))/1000,.02,1.4),fb=clamp((e.feedback??Math.min(72,8+e.amount*.5))/100,0,.78),g=(pr==='Ping-pong'||pr==='Right to left')?Math.max(.35,fb):fb;
 const n=g<.02?1:Math.ceil(Math.log(.003)/Math.log(g));
 return Math.min(8,t*(n+1));
}
/** Seconds the longest reverb or echo on these tracks keeps ringing after the audio ends (0 when there is none). */
export function reverbTail(tracks:Track[]){
 const of=(preset:string,amount:number,decayS?:number,preMs?:number)=>{const sp=REVERB_SPEC[preset]||REVERB_SPEC['Small club'];return(decayS??sp.t*(.7+amount/160))+(preMs==null?sp.pre:preMs/1000)};
 let tail=0;
 for(const t of tracks){
  if(t.sendReverb)tail=Math.max(tail,of('Large hall',55));
  if(t.sendEcho)tail=Math.max(tail,1.6);
  for(const c of trackClips(t)){const fx=c.effects||t.effects,r=fx?.reverb;if(r?.enabled)tail=Math.max(tail,of(r.preset,r.amount,r.decayS,r.preDelayMs));if(fx?.echo?.enabled)tail=Math.max(tail,echoTail(fx.echo))}
 }
 return tail;
}
/** Dynamics helper. Chrome's DynamicsCompressor adds automatic make-up gain; this returns the node plus a trim gain that
 *  cancels it (so presets change dynamics/tone, not random loudness) and applies the net gain the preset wants. */
function dynamics(ctx:BaseAudioContext,o:{thr:number;ratio:number;knee:number;att:number;rel:number;netDb?:number}){
 const c=ctx.createDynamicsCompressor();c.threshold.value=clamp(o.thr,-100,0);c.knee.value=clamp(o.knee,0,40);c.ratio.value=clamp(o.ratio,1,20);c.attack.value=clamp(o.att,0,1);c.release.value=clamp(o.rel,0,1);
 const outAt0=c.threshold.value*(1-1/c.ratio.value),makeupDb=-.6*outAt0,trim=ctx.createGain();trim.gain.value=dbToGain(-makeupDb+(o.netDb||0));
 c.connect(trim);return{input:c as AudioNode,output:trim as AudioNode};
}
/** Thresholds stay shallow (-20..-30 dB): the old -36..-49 dB presets pulled up room noise and crushed punch. */
const COMP_SPEC:Record<string,{thr:number;ratio:number;knee:number;att:number;rel:number;makeup?:number}>={
 'Gentle':{thr:-18,ratio:2.5,knee:18,att:.018,rel:.16,makeup:1.5},'Pop':{thr:-18,ratio:2.5,knee:18,att:.018,rel:.16,makeup:1.5},
 'Vocal':{thr:-20,ratio:3.5,knee:12,att:.012,rel:.11,makeup:2.5},'Moderate':{thr:-20,ratio:3.5,knee:12,att:.012,rel:.11,makeup:2.5},
 'Rap':{thr:-22,ratio:4.5,knee:6,att:.018,rel:.08,makeup:3},'Rap punch':{thr:-22,ratio:4.5,knee:6,att:.018,rel:.08,makeup:3},
 'Vocal leveler':{thr:-26,ratio:3.2,knee:14,att:.02,rel:.22,makeup:3},   // stage 1 of 2: slow leveler (the fast catcher is added in connectTrackEffects)
 'Parallel Compression':{thr:-30,ratio:8,knee:5,att:.004,rel:.12},
 'Blasted':{thr:-24,ratio:6,knee:4,att:.008,rel:.075,makeup:3.5},
 'Heavy':{thr:-24,ratio:6,knee:4,att:.008,rel:.075,makeup:3.5},'Massive':{thr:-24,ratio:6,knee:4,att:.008,rel:.075,makeup:3.5}
};
COMP_SPEC['Parallel compression']=COMP_SPEC['Parallel Compression'];
type Band=[BiquadFilterType,number,number,number];
const EQ_SPEC:Record<string,Band[]>={
 'Vocal clarity':[['peaking',280,1,-3],['peaking',3200,.9,3.5],['highshelf',10500,.7,3]],
 'Brightness':[['peaking',220,.9,-1.5],['peaking',5000,.8,3],['highshelf',9500,.7,5]],
 'Mid-range scoop':[['lowshelf',90,.7,2],['peaking',700,.8,-6],['peaking',3500,1,2],['highshelf',10000,.7,2.5]],
 'Low and high boost':[['lowshelf',150,.7,3.5],['peaking',320,1.05,-3.5],['peaking',3800,.82,4],['highshelf',10000,.7,4.5]],
 'Behind you':[['highpass',140,.7,0],['lowshelf',220,.7,2],['peaking',2800,.8,-7],['peaking',5200,.8,-6],['highshelf',4200,.7,-11]],
 'Deep & clear':[['highpass',70,.7,0],['lowshelf',110,.7,6],['peaking',260,1,-3.5],['peaking',3000,.9,4.5],['highshelf',10000,.7,4]]
};
const gateCurveCache=new Map<string,Float32Array>();
function gateCurve(thr:number,power:number){
 // Built once per (threshold, power): rebuilding 65k Math.pow values for every clip on every effect edit stalled the main thread on phones.
 const key=thr.toFixed(4)+'|'+power;const hit=gateCurveCache.get(key);if(hit)return hit;
 const n=65537,c=new Float32Array(n);for(let i=0;i<n;i++){const x=i*2/(n-1)-1,ax=Math.abs(x);c[i]=ax>=thr?x:x*Math.pow(ax/thr,power)}
 if(gateCurveCache.size>24)gateCurveCache.clear();gateCurveCache.set(key,c);return c;
}
/** Live-only protection for phones: when a session is heavy, decorative effects and extra reverbs are skipped in the LIVE graph
 *  (exports always render everything). Reset by AudioStudio.play() before each graph build. */
let liveLite=false,reverbLeft=99;
const FX_WEIGHT:Record<string,number>={reverb:5,echo:2,chorus:2,flanger:2,phaser:3,stereo:2,tremolo:1,saturation:1,bitcrusher:1,autopan:2,ringRobot:1,ringBell:1,ringTremor:1,lofitape:3,vinyl:2,sweepLow:2,sweepBand:2,sweepTide:2,voiceHigh:2,voiceBaby:2,voiceBehind:2,exciter:2,transient:2,autowah:2,spring:5,parallel:2,vocalDepth:3};
/** Oversampling for a waveshaper: 4x for export and high-tier live playback, 2x on mid, none on budget phones (live only). */
const shaperOversample=(ctx:BaseAudioContext):OverSampleType=>(typeof OfflineAudioContext!=='undefined'&&ctx instanceof OfflineAudioContext)||perfTier()==='high'?'4x':perfTier()==='low'?'none':'2x';
function effectLoad(fx:Record<string,EffectState>){let w=1;for(const k in fx)if(fx[k]?.enabled)w+=FX_WEIGHT[k]??.6;return w}
/** Input trim (dB) as a gain node, placed before the effects chain. */
const trimNode=(ctx:BaseAudioContext,t:Pick<Track,'trimDb'>)=>{const g=ctx.createGain();g.gain.value=dbToGain(clamp(t.trimDb||0,-24,12));return g};
/** Shared send buses: one reverb and one echo, fed post-fader by each track's send level and returned into `dest`. */
export const SEND_SCALE=.8;
/** One shared hall reverb (input node returned). Live playback feeds every track's reverb tap and the reverb send into it, so only one ConvolverNode runs. */
const busOut=new WeakMap<GainNode,AudioNode>(),busDest=new WeakMap<GainNode,AudioNode>();   // a shared bus's output node and what it currently feeds
function buildLiveReverbBus(ctx:BaseAudioContext,dest:AudioNode,preset='Large hall',amount=55){
 const rev=ctx.createGain();
 const conv=ctx.createConvolver();conv.buffer=impulse(ctx,amount,preset);const boost=ctx.createGain();boost.gain.value=1.7;
 const rch=series(ctx,[conv,bq(ctx,'highpass',330,.7),bq(ctx,'lowpass',preset==='Cathedral'||preset==='Large hall'||preset==='Long and narrow'?6500:8500,.7),boost]);rev.connect(rch.input);rch.output.connect(dest);busOut.set(rev,rch.output);busDest.set(rev,dest);
 return rev;
}
/** One shared spring tank (same tone filters and level as the per-track spring). Live playback feeds every track's spring tap into it. */
function buildLiveSpringBus(ctx:BaseAudioContext,dest:AudioNode,preset:string,amount:number){
 const rev=ctx.createGain(),dark=preset==='Dub tank';
 const sc=ctx.createConvolver();sc.buffer=springImpulse(ctx,amount,preset);
 const boost=ctx.createGain();boost.gain.value=1.4;
 const ch=series(ctx,[sc,bq(ctx,'highpass',300,.7),bq(ctx,'lowpass',dark?3800:6000,.7),boost]);
 rev.connect(ch.input);ch.output.connect(dest);busOut.set(rev,ch.output);busDest.set(rev,dest);
 return rev;
}
/** How many live convolver rooms may exist at once. Convolution is the heaviest live node, so weak phones get one room; a room with no
 *  signal going in goes quiet after its tail, so unused rooms cost almost nothing. */
const liveRoomCap=()=>perfTier()==='low'?1:perfTier()==='mid'?2:3;
/** Finds (or builds once) the persistent live reverb / spring room for a setting. Rooms are keyed by kind + preset, so two tracks with the same
 *  room share one convolver and a preset change is audible. Past the cap, a new setting reuses an existing room instead of adding a convolver. */
function liveRoom(ctx:BaseAudioContext,rooms:Map<string,GainNode>,dest:AudioNode,rv:Pick<EffectState,'preset'>,kind:'reverb'|'spring',cap:number):GainNode{
 const preset=kind==='spring'?(rv.preset in SPRING_SPEC?rv.preset:'Surf twang'):(rv.preset in REVERB_SPEC?rv.preset:'Medium room'),key=`${kind}:${preset}`;
 const hit=rooms.get(key);if(hit)return hit;
 if(rooms.size>=cap){for(const [k,b] of rooms)if(k.startsWith(kind))return b;return rooms.values().next().value as GainNode}
 const tier=perfTier(),amount=tier==='low'?40:tier==='mid'?52:62;
 const bus=kind==='spring'?buildLiveSpringBus(ctx,dest,preset,amount):buildLiveReverbBus(ctx,dest,preset,amount);
 rooms.set(key,bus);return bus;
}
function buildSendBuses(ctx:BaseAudioContext,dest:AudioNode,sharedRev?:GainNode){
 const rev=sharedRev||buildLiveReverbBus(ctx,dest),echo=ctx.createGain();
 const d=ctx.createDelay(1.5),fb=ctx.createGain(),loop=series(ctx,[bq(ctx,'highpass',230,.7),bq(ctx,'lowpass',4600,.7)]),out=ctx.createGain();
 d.delayTime.value=.32;fb.gain.value=.38;out.gain.value=.8;echo.connect(d);d.connect(loop.input);loop.output.connect(fb);fb.connect(d);loop.output.connect(out);out.connect(dest);
 return{rev,echo};
}
type SendBuses=ReturnType<typeof buildSendBuses>;
/** Tap a post-fader/pan node into the send buses; returns the per-clip send gains so live edits can retarget them. */
function tapSends(ctx:BaseAudioContext,from:AudioNode,t:Pick<Track,'sendReverb'|'sendEcho'>,sends:SendBuses){
 const sr=ctx.createGain(),se=ctx.createGain();sr.gain.value=clamp(t.sendReverb||0,0,100)/100*SEND_SCALE;se.gain.value=clamp(t.sendEcho||0,0,100)/100*SEND_SCALE;
 from.connect(sr);sr.connect(sends.rev);from.connect(se);se.connect(sends.echo);return{sr,se};
}
/** Master fader before the master bus; shared by the live graph and renderMix so they stay level-matched. */
const MASTER_FADER=1;
const mixTrim=(n:number)=>1/Math.sqrt(Math.max(1,(n+1)/2));
export function connectTrackEffects(ctx:BaseAudioContext,source:AudioNode,fxIn:Record<EffectKey,EffectState>,when=0,stoppables:AudioScheduledSourceNode[]=[],plugins?:PluginSettings,onLiveReverb?:(tap:GainNode,rv:EffectState,kind?:'reverb'|'spring')=>void,onMix?:(key:string,wet:GainNode,dry:GainNode)=>void){
 mixSink=onMix;mixKey='';
 // Keep every enabled effect in the chain. Performance-tier bypass is applied
 // only by `lite()` to selected expensive live-only effects; never erase user FX
 // globally, especially in OfflineAudioContext where full-quality export is built.
 const fx={...fxIn} as Record<EffectKey,EffectState>;
 // Vocal tone plugins sit first: clean the boxiness, then lift presence/air before dynamics and space.
 let last=plugins?applyVocalPlugins(ctx,source,plugins):source;
 const liveCtx=typeof OfflineAudioContext==='undefined'||!(ctx instanceof OfflineAudioContext),tier=perfTier();
 // On weak devices the LIVE chain drops purely decorative modulation effects (the exported mix keeps everything).
 // Keep core vocal tone (tune/EQ/dynamics) while bypassing expensive decorative DSP.
 // Spring is convolution-based and costly on constrained phones.
 const smooth=liveCtx&&isSmoothFx();
 const lite=(k:string)=>liveCtx&&(tier==='low'||liveLite)&&(smooth&&(k==='exciter'||k==='transient'||k==='bitcrusher')||
  // Keep pitch correction, EQ, compression, de-essing and gate intact. These are
  // the high-cost, non-essential colour/modulation effects to bypass in live mode.
  k==='chorus'||k==='flanger'||k==='phaser'||k==='tremolo'||k==='stereo'||
  k==='lofitape'||k==='vinyl'||(k==='autopan'&&!fx.autopan?.rateHz)||k==='filtersweep'||k==='spring'||
  k==='ringRobot'||k==='ringBell'||k==='ringTremor'||k==='sweepLow'||
  k==='sweepBand'||k==='sweepTide'||k==='autowah'||k==='vocalDepth'
 );
 const add=(key:EffectKey,node:AudioNode,out?:AudioNode,latencySec=0)=>{if(fx[key]?.enabled){mixKey=key;last=effectMix(ctx,last,node,fx[key],out,latencySec);mixKey=''}};
 // ---- High-pass: two cascaded 12 dB stages = 24 dB/oct, a proper studio low-cut ----
 if(fx.highpass.enabled){const p=fx.highpass.preset,a=fx.highpass.amount;let ch:ReturnType<typeof series>;if(p==='Plosive cleanup'||p==='Thin radio'){const f=p==='Plosive cleanup'?130+a*.6:300+a*1.2;ch=series(ctx,[bq(ctx,'highpass',f,.54),bq(ctx,'highpass',f,1.3)])}else{/* the ONE vocal high-pass: 12 dB/oct, ~65-85 Hz depending on amount */ch=series(ctx,[bq(ctx,'highpass',clamp(55+a*.5,55,90),.707)])}add('highpass',ch.input,ch.output)}
 // ---- Gate: downward expander (quiet noise is pulled down, anything above the threshold is untouched) ----
if(fx.gate.enabled&&fx.gate.amount>0){
  // Envelope-driven downward expander. A 20 Hz smoothed level of the input sets the gain, so there is no
  // instantaneous waveshaping (no zero-crossing distortion) and the attenuation never exceeds the preset floor.
  const p=fx.gate.preset,thrDb=-62+fx.gate.amount*.42+(p==='Room noise'?6:p==='Strong gate'?9:0),ratio=p==='Strong gate'?3.2:p==='Room noise'?2:1.2,floorDb=p==='Strong gate'?-14:-12;
  const gin=ctx.createGain(),G=ctx.createGain(),rect=ctx.createWaveShaper(),env=bq(ctx,'lowpass',20,.707),ws=ctx.createWaveShaper();
  rect.curve=new Float32Array([1,0,1]);rect.oversample='none';
  const N=4096,curve=new Float32Array(N);
  for(let i=0;i<N;i++){const x=Math.abs(i*2/(N-1)-1),db=20*Math.log10(Math.max(x,1e-5)),g=Math.max(floorDb,Math.min(0,(db-thrDb)*(ratio-1)));curve[i]=dbToGain(g)}
  ws.curve=curve;ws.oversample='none';G.gain.value=0;
  gin.connect(G);gin.connect(rect);rect.connect(env);env.connect(ws);ws.connect(G.gain);
  add('gate',gin,G)}
 // ---- EQ: multi-band curves per preset, scaled by the amount control ----
 if(fx.eq.enabled){const p=fx.eq.preset,k=clamp(fx.eq.amount/34,.2,3);let ch;
  if(p==='Parametric')ch=series(ctx,(fx.eq.bands?.length?fx.eq.bands:DEFAULT_EQ_BANDS).map(b=>bq(ctx,b.type,clamp(b.freq,20,20000),clamp(b.q,.1,18),clamp(b.gain*k,-18,18))));
  else if(p==='Telephone'){/* The slider closes the band: 0 is a lightly thinned phone, 100 is a tiny, honky handset (about 800 Hz-2.4 kHz). Two stages each side = 24 dB/oct. */const ta=clamp(fx.eq.amount/100,0,1),hp=300+ta*500,lp=5200-ta*2800;ch=series(ctx,[bq(ctx,'highpass',hp,.8),bq(ctx,'highpass',hp,.8),bq(ctx,'lowpass',lp,.8),bq(ctx,'lowpass',lp,.8),bq(ctx,'peaking',1700,1.4,3+ta*9)])}
  else if(p==='Behind you')ch=series(ctx,(EQ_SPEC['Behind you']).map(([t,f,q,g])=>bq(ctx,t,f,q,clamp(g*clamp(fx.eq.amount/60,.3,1.6),-18,18))));
  else ch=series(ctx,(EQ_SPEC[p]||EQ_SPEC['Vocal clarity']).map(([t,f,q,g])=>bq(ctx,t,f,q,clamp(g*k,-12,12))));
  add('eq',ch.input,ch.output)}
 // ---- Bass: low shelf for weight plus a low-mid body bump ----
 if(fx.bass.enabled){
  const p=fx.bass.preset,a=clamp(fx.bass.amount/100,0,1);
  // Vocal bass is chest body, not sub-bass hype: avoid plosive pumping before compression.
  const body=series(ctx,[bq(ctx,'lowshelf',125,.72,2+5.5*a),bq(ctx,'peaking',190,.82,1+4.5*a),bq(ctx,'peaking',320,1.05,-(1+1.2*a))]);
  const inp=ctx.createGain(),out=ctx.createGain(),rumble=bq(ctx,'highpass',75,.707);inp.connect(rumble);rumble.connect(body.input);body.output.connect(out);
  // Parallel low-harmonic synthesis makes bass perceptible on small speakers without a huge sub boost.
  const hv=a*(p==='Massive deep'?1:p==='Deep bass'?.9:p==='Bass lift'?.7:.5);
  if(hv>.02){
   const lo=bq(ctx,'lowpass',160,.707),pre=ctx.createGain(),sh=ctx.createWaveShaper(),hp=bq(ctx,'highpass',140,.707),lp=bq(ctx,'lowpass',350,.707),hg=ctx.createGain();
   const curve=new Float32Array(2048);for(let i=0;i<curve.length;i++){const x=i/(curve.length-1)*2-1;curve[i]=(Math.tanh(2.4*(x+.08))-Math.tanh(2.4*.08))/Math.tanh(2.4)}
   pre.gain.value=2.0+1.2*hv;sh.curve=curve;sh.oversample=shaperOversample(ctx);hg.gain.value=.07+.15*hv;
   inp.connect(lo);lo.connect(pre);pre.connect(sh);sh.connect(hp);hp.connect(lp);lp.connect(hg);hg.connect(out);
  }
  add('bass',inp,out)
 }
 // ---- De-esser: dynamic band attenuation. Only the sibilant band (5.5-8.5 kHz) is compressed, and only when it spikes;
 // out = dry + (compressed band - band), with dry and band both delayed by the compressor's ~6 ms look-ahead, so there is no phase inversion or notch. ----
 if(fx.deesser.enabled&&fx.deesser.freqHz){
  // Explicit de-esser: a band-pass at freqHz feeds an envelope follower; above thresholdDb the band is pulled down by a smooth curve that
  // never exceeds the maximum reduction (reductionDb x amount/50). out = dry + band x (gain - 1), so only the sibilant band moves.
  const ds=fx.deesser,redMax=clamp((ds.reductionDb??4)*clamp(ds.amount/50,0,2),0,18),thr=clamp(ds.thresholdDb??-26,-60,0),fc=clamp(ds.freqHz!,3000,16000);
  const inp=ctx.createGain(),out=ctx.createGain(),band=bq(ctx,'bandpass',fc,2),rect=ctx.createWaveShaper(),env=bq(ctx,'lowpass',200,.707),ws=ctx.createWaveShaper(),G=ctx.createGain();
  rect.curve=new Float32Array([1,0,1]);rect.oversample='none';
  const N=4096,curve=new Float32Array(N);
  for(let i=0;i<N;i++){const x=Math.abs(i*2/(N-1)-1),lvDb=20*Math.log10(Math.max(x*1.2,1e-5)),over=lvDb-thr,red=over>0&&redMax>0?redMax*Math.tanh(over*.75/redMax):0;curve[i]=dbToGain(-red)-1}
  ws.curve=curve;ws.oversample='none';G.gain.value=0;
  inp.connect(out);inp.connect(band);band.connect(G);G.connect(out);band.connect(rect);rect.connect(env);env.connect(ws);ws.connect(G.gain);
  add('deesser',inp,out)}
 else if(fx.deesser.enabled){
  const p=fx.deesser.preset,a=clamp(fx.deesser.amount,0,100),fc=p==='Air control'?9000:p==='Strong S control'?5800:6800,q=p==='Air control'?1:p==='Strong S control'?1.1:1.4;
  const inp=ctx.createGain(),out=ctx.createGain(),band=bq(ctx,'bandpass',fc,q);
  const dyn=dynamics(ctx,{thr:-12-a*.06,ratio:3+a/20+(p==='Strong S control'?3:0),knee:6,att:.001,rel:.06});
  const dDry=ctx.createDelay(.05),dBand=ctx.createDelay(.05),inv=ctx.createGain();dDry.delayTime.value=.006;dBand.delayTime.value=.006;inv.gain.value=-1;
  inp.connect(dDry);dDry.connect(out);
  inp.connect(band);band.connect(dyn.input);dyn.output.connect(out);
  band.connect(dBand);dBand.connect(inv);inv.connect(out);
  add('deesser',inp,out,.006)}
 // ---- Compressor: per-preset threshold / ratio / knee / attack / release with make-up gain handled ----
 if(fx.compressor.enabled){const pn=fx.compressor.preset,sp=COMP_SPEC[pn]||COMP_SPEC['Vocal'],a=fx.compressor.amount;
  const d=dynamics(ctx,{thr:sp.thr-(a-50)*.08,ratio:Math.min(12,sp.ratio*(.75+a/200)),knee:Math.max(2,sp.knee-(a*.06)),att:sp.att,rel:sp.rel,netDb:sp.makeup??1.5});
  let cin=d.input,cout=d.output,lat=.006;
  if(pn==='Vocal leveler'){/* two stages in series: the slow leveler above evens out phrases, then a fast catcher (-16 dB, 5:1, 4 ms / 70 ms) grabs the words that still jump out */
   const c2=dynamics(ctx,{thr:-16-(a-50)*.05,ratio:5,knee:6,att:.004,rel:.07,netDb:0});d.output.connect(c2.input);cout=c2.output;lat=.012}
  if(pn==='Blasted'){/* soft saturation: tanh with unity small-signal gain, so only the peaks are rounded */const k=1.35,n=2048,curve=new Float32Array(n);for(let i=0;i<n;i++){const x=i*2/(n-1)-1;curve[i]=Math.tanh(k*x)/k}const sh=ctx.createWaveShaper();sh.curve=curve;sh.oversample=shaperOversample(ctx);d.output.connect(sh);cout=sh}
  if(pn==='Parallel Compression'||pn==='Parallel compression'){/* 30-40% compressed signal over the dry; dry is delayed by the compressor's ~6 ms look-ahead so the two stay phase-aligned (no comb filter) */
   const inp=ctx.createGain(),out=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain(),dly=ctx.createDelay(.05),w=.3+clamp(a,0,100)/100*.1;dry.gain.value=1-w;wet.gain.value=w;dly.delayTime.value=.006;
   inp.connect(dly);dly.connect(dry);dry.connect(out);inp.connect(cin);cout.connect(wet);wet.connect(out);cin=inp;cout=out}
  add('compressor',cin,cout,lat)}
 // ---- Saturation: analogue-style colour with level compensation and tone shaping per preset ----
 if(fx.saturation.enabled){
  const p=fx.saturation.preset,drive=1+(Math.min(100,Math.max(0,fx.saturation.amount))/100)*(p==='Vintage drive'?2.2:1.4),n=4096,curve=new Float32Array(n),bias=p==='Tube colour'?.22:p==='Warm tape'?.08:0;   // Warm tape: slight asymmetry = mild 2nd (+3rd) harmonics
  const norm=Math.tanh(drive*(1+bias))-Math.tanh(drive*bias),ref=Math.max(1e-3,norm);
  for(let i=0;i<n;i++){const x=i*2/(n-1)-1;curve[i]=p==='Vintage drive'?Math.max(-1,Math.min(1,(1.5*x*drive/(1+Math.abs(x*drive)))/(1.5*drive/(1+drive)))):(Math.tanh(drive*(x+bias))-Math.tanh(drive*bias))/ref}
  const sh=ctx.createWaveShaper();sh.curve=curve;sh.oversample=shaperOversample(ctx);
  const comp=ctx.createGain();comp.gain.value=p==='Warm tape'?ref/(drive/Math.pow(Math.cosh(drive*bias),2)):dbToGain(-.55*20*Math.log10(Math.max(1,drive/Math.tanh(drive))));   // Warm tape: exact unity small-signal gain (1 / curve slope at 0)
  const tone=p==='Warm tape'?bq(ctx,'highshelf',13000,.7,-.8):p==='Vintage drive'?bq(ctx,'lowpass',9500,.7):bq(ctx,'highshelf',9000,.7,-1.5);
  const ch=series(ctx,[sh,comp,tone]);add('saturation',ch.input,ch.output)}
 if(fx.exciter?.enabled){const p=fx.exciter.preset,a=clamp(fx.exciter.amount/100,0,1),hz=p==='Presence boost'?2200:p==='Crisp edge'?4000:6500,k=1+3*a+(p==='Crisp edge'?.5:0),n=4096,curve=new Float32Array(n),norm=Math.tanh(k);
  // Parallel exciter: peak-normalised soft clip of the high band, mixed back in. Wet level is scaled so the
  // small-signal (linear) gain equals `mix`; amount only changes how hard the band is driven, i.e. harmonic content.
  for(let i=0;i<n;i++){const x=i*2/(n-1)-1;curve[i]=Math.tanh(k*x)/norm}
  const hp=bq(ctx,'highpass',hz,.707),sh=ctx.createWaveShaper();sh.curve=curve;sh.oversample=shaperOversample(ctx);
  const dry=ctx.createGain(),wet=ctx.createGain(),sum=ctx.createGain();dry.gain.value=1;wet.gain.value=clamp(fx.exciter.mix/100,0,1)*norm/k;
  last.connect(dry);dry.connect(sum);last.connect(hp);hp.connect(sh);sh.connect(wet);wet.connect(sum);last=sum}
 if(fx.transient?.enabled){const p=fx.transient.preset,a=clamp(fx.transient.amount/100,0,1),wA=(p==='Tight decay'?.78:p==='Soft attack'?-.32:1.85)*a,wS=(p==='Tight decay'?-.12:p==='Soft attack'?.28:.18)*a;
  const src=last,rect=ctx.createWaveShaper(),fast=bq(ctx,'lowpass',65,.707),slow=bq(ctx,'lowpass',6,.707),ws=ctx.createWaveShaper(),gA=ctx.createGain(),gB=ctx.createGain(),ctrl=ctx.createGain(),G=ctx.createGain();
  rect.curve=new Float32Array([1,0,1]);rect.oversample='none';const bound=new Float32Array(1025);for(let i=0;i<bound.length;i++){bound[i]=Math.min(1.55,Math.max(.45,1+(i*2/(bound.length-1)-1)))}ws.curve=bound;ws.oversample='none';G.gain.value=0;gA.gain.value=wA;gB.gain.value=wS-wA;
  src.connect(rect);rect.connect(fast);rect.connect(slow);fast.connect(gA);slow.connect(gB);gA.connect(ctrl);gB.connect(ctrl);ctrl.connect(ws);ws.connect(G.gain);
  add('transient',G)}
 if(fx.autowah?.enabled){const p=fx.autowah.preset,a=clamp(fx.autowah.amount/100,0,1),quack=p==='Quack',swell=p==='Gentle swell',base=quack?500:swell?300:350,range=(quack?1200:swell?900:1800)*a,Q=quack?5:swell?1.4:3;
  const src=last,rect=ctx.createWaveShaper(),env=bq(ctx,'lowpass',quack?40:25,.707),gR=ctx.createGain(),F=bq(ctx,'bandpass',base,Q),M=ctx.createGain();
  rect.curve=new Float32Array([1,0,1]);rect.oversample='none';gR.gain.value=range;M.gain.value=swell?1.2:1.6;
  src.connect(rect);rect.connect(env);env.connect(gR);gR.connect(F.frequency);
  F.connect(M); // filter -> make-up gain: without this link the wet path has no signal and the whole track goes silent at mix 100
  add('autowah',F,M)}
 // ---- Spring reverb: convolution with the generated spring tank, band-limited like a real spring ----
 if(fx.spring?.enabled&&onLiveReverb){
  // Live playback: no per-track convolver. Same wet-tap routing as reverb, into the shared spring bus.
  const mix=clamp(fx.spring.mix/100,0,1),dry=ctx.createGain(),wetTap=ctx.createGain(),sum=ctx.createGain();
  dry.gain.value=1-mix;wetTap.gain.value=mix;
  last.connect(dry);dry.connect(sum);last.connect(wetTap);onLiveReverb(wetTap,fx.spring,'spring');last=sum;
 }else if(fx.spring?.enabled&&(!liveCtx||reverbLeft-->0)){const sc=ctx.createConvolver();sc.buffer=springImpulse(ctx,fx.spring.amount,fx.spring.preset);const dark=fx.spring.preset==='Dub tank';const boost=ctx.createGain();boost.gain.value=1.4;const ch=series(ctx,[sc,bq(ctx,'highpass',300,.7),bq(ctx,'lowpass',dark?3800:6000,.7),boost]);add('spring',ch.input,ch.output)}
 // ---- Chorus / vocal doubler. Doubler presets keep the dry lead untouched and add a processed second-voice layer on the SAME track. ----
 if(fx.chorus.enabled&&(!lite('chorus')||fx.chorus.preset.startsWith('Doubler:'))){
  const pr=fx.chorus.preset,a=clamp(fx.chorus.amount/100,0,1),sum=ctx.createGain();
  if(pr.startsWith('Doubler:')){
   // A doubler is additive: keep the original lead at unity and blend only the
   // generated second-voice layer. The normal chorus wet/dry crossfade would
   // turn the original down as the doubled voice is raised.
   last.connect(sum);
   const wetLevel=ctx.createGain();wetLevel.gain.value=clamp(fx.chorus.mix/100,0,1);
   const kind=pr.slice('Doubler: '.length),mono=kind==='Telephone'||kind==='Distant Voice';
   const delayed=ctx.createDelay(.09),lfo=ctx.createOscillator(),depth=ctx.createGain(),voice=ctx.createGain();
   // Small independent timing/pitch drift makes the copy read as another performance, not a loud slap echo.
   const base=kind==='Natural'?.019:kind==='Telephone'?.026:kind==='Distant Voice'?.034:.023;
   delayed.delayTime.value=base;lfo.type='sine';lfo.frequency.value=kind==='Wide Chorus'?.37:kind==='Natural'?.23:kind==='Telephone'?.18:.29;
   depth.gain.value=(kind==='Super High'||kind==='Baby Voice'||kind==='Deep Voice'?.0022:.00055)+a*(kind==='Super High'||kind==='Baby Voice'||kind==='Deep Voice'?.0048:.0012);
   lfo.connect(depth);depth.connect(delayed.delayTime);last.connect(delayed);lfo.start(when);stoppables.push(lfo);
   let branchIn:AudioNode=delayed,branchOut:AudioNode=delayed;
   if(kind==='Telephone'){const ch=series(ctx,[bq(ctx,'highpass',430,.8),bq(ctx,'peaking',1700,1.2,5),bq(ctx,'lowpass',3600,.8)]);branchIn=ch.input;branchOut=ch.output}
   else if(kind==='Super High'){const ch=series(ctx,[bq(ctx,'highpass',220,.7),bq(ctx,'peaking',3200,.9,3+a*4),bq(ctx,'highshelf',7600,.7,4+a*3)]);branchIn=ch.input;branchOut=ch.output}
   else if(kind==='Baby Voice'){const ch=series(ctx,[bq(ctx,'highpass',280,.7),bq(ctx,'peaking',3800,.9,5+a*5),bq(ctx,'highshelf',8500,.7,5+a*3)]);branchIn=ch.input;branchOut=ch.output}
   else if(kind==='Deep Voice'){const ch=series(ctx,[bq(ctx,'lowpass',5200,.7),bq(ctx,'peaking',220,.9,3+a*3),bq(ctx,'highshelf',4200,.7,-4)]);branchIn=ch.input;branchOut=ch.output}
   else if(kind==='Distant Voice'){const ch=series(ctx,[bq(ctx,'lowpass',3900,.7),bq(ctx,'peaking',2600,.9,-4),bq(ctx,'highshelf',6000,.7,-5)]);branchIn=ch.input;branchOut=ch.output}
   delayed.connect(branchIn);
   if(mono){voice.gain.value=kind==='Distant Voice'?.72:.82;branchOut.connect(voice);voice.connect(wetLevel);wetLevel.connect(sum)}
   else{const pan=ctx.createStereoPanner();pan.pan.value=kind==='Wide Chorus'?.82:kind==='Natural'?.48:0;voice.gain.value=kind==='Wide Chorus'?.9:.82;branchOut.connect(voice);voice.connect(wetLevel);wetLevel.connect(pan);pan.connect(sum)}
   last=sum;
  }else{
   for(let i=0;i<2;i++){const d=ctx.createDelay(.06),lfo=ctx.createOscillator(),depth=ctx.createGain(),pan=ctx.createStereoPanner();d.delayTime.value=i===0?.014:.022;lfo.frequency.value=(pr==='Wide chorus'?.52:pr==='Thick vocal'?.24:.31)*(i===0?1:1.37);depth.gain.value=.0007+fx.chorus.amount*.00009;lfo.connect(depth);depth.connect(d.delayTime);pan.pan.value=i===0?-.78:.78;last.connect(d);d.connect(pan);pan.connect(sum);lfo.start(when);stoppables.push(lfo)}
  }
  last=effectMix(ctx,last,sum,fx.chorus);
 }
 // ---- Echo: filtered feedback (repeats get darker and thinner like tape/analogue delays), true ping-pong for the stereo presets ----
 if(fx.echo.enabled){
  const pr=fx.echo.preset,presetTime=ECHO_PRESET_MS[pr]??180;
  const t=clamp((fx.echo.timeMs??presetTime)/1000,.02,1.4),fbv=clamp((fx.echo.feedback??Math.min(72,8+fx.echo.amount*.5))/100,0,.78),pp=pr==='Ping-pong'||pr==='Right to left';
  const loop=()=>series(ctx,[bq(ctx,'highpass',230,.7),bq(ctx,'lowpass',pr==='Resonant buzz'?7000:4600,.7)]);
  if(!pp){const d=ctx.createDelay(1.5),fb=ctx.createGain(),f=loop();d.delayTime.value=t;fb.gain.value=fbv;last.connect(d);d.connect(f.input);f.output.connect(fb);fb.connect(d);const outG=ctx.createGain();outG.gain.value=1;f.output.connect(outG);last=effectMix(ctx,last,d,fx.echo,outG)}
  else{
   const dl=ctx.createDelay(1.5),dr=ctx.createDelay(1.5),fl=loop(),fr=loop(),g1=ctx.createGain(),g2=ctx.createGain(),pl=ctx.createStereoPanner(),prr=ctx.createStereoPanner(),out=ctx.createGain(),inp=ctx.createGain();
   dl.delayTime.value=t;dr.delayTime.value=t;g1.gain.value=Math.max(.35,fbv);g2.gain.value=Math.max(.35,fbv);pl.pan.value=-1;prr.pan.value=1;
   inp.connect(dl);dl.connect(pl);pl.connect(out);dl.connect(fl.input);fl.output.connect(g1);g1.connect(dr);dr.connect(prr);prr.connect(out);dr.connect(fr.input);fr.output.connect(g2);g2.connect(dl);
   last=effectMix(ctx,last,inp,fx.echo,out)}
 }
 // ---- Reverb: designed room/plate/hall tail, high- and low-cut so the vocal stays clear ----
 // ---- Parallel (New York) compression: the untouched signal plus a heavily squashed copy, blended in.
 //      Keeps the transients of the dry signal while lifting body and sustain. Amount 0 is a true bypass
 //      (threshold 0 dB, ratio 1:1); makeup gain follows the threshold so the squashed copy sits at a usable level. ----
 // ---- Vocal Depth: gentle level smoothing + forward presence + short early-reflection depth.
 // Parallel blend preserves articulation; compressor controls peaks while subtle micro-delay/room cues add dimension.
 if(fx.vocalDepth?.enabled){
  const a=clamp(fx.vocalDepth.amount/100,0,1),mix=clamp(fx.vocalDepth.mix/100,0,1);
  const comp=ctx.createDynamicsCompressor();comp.threshold.value=-18-10*a;comp.knee.value=8;comp.ratio.value=2.2+2.8*a;comp.attack.value=.012;comp.release.value=.11;
  const makeup=ctx.createGain();makeup.gain.value=dbToGain(1.2*a);
  const body=bq(ctx,'peaking',260,.8,-1.5*a),presence=bq(ctx,'peaking',2600,.85,1.8*a),air=bq(ctx,'highshelf',9000,.7,.7*a);
  const wet=series(ctx,[comp,makeup,body,presence,air]);
  last=effectMix(ctx,last,wet.input,{...fx.vocalDepth,mix:mix*100},wet.output,.006);
 }
 if(fx.parallel?.enabled){const pr=PAR_SPEC[fx.parallel.preset]||PAR_SPEC['New York punch'],a=clamp(fx.parallel.amount/100,0,1);
  const comp=ctx.createDynamicsCompressor(),mk=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain(),sum=ctx.createGain();
  comp.threshold.value=pr.thr*a;comp.knee.value=6;comp.ratio.value=1+(pr.ratio-1)*a;comp.attack.value=pr.att;comp.release.value=pr.rel;
  mk.gain.value=dbToGain(-pr.thr*a*.35);dry.gain.value=1;wet.gain.value=clamp(fx.parallel.mix/100,0,1);
  const dryDly=ctx.createDelay(.05);dryDly.delayTime.value=.006; // align the dry path with the compressor's ~6 ms latency
  last.connect(dry);dry.connect(dryDly);dryDly.connect(sum);last.connect(comp);comp.connect(mk);mk.connect(wet);wet.connect(sum);last=sum}
 if(fx.reverb.enabled&&onLiveReverb){
  // Live playback: no per-track convolver. The dry path is attenuated here and the wet tap goes to the shared reverb bus (after the track fader).
  const mix=clamp(fx.reverb.mix/100,0,1),dry=ctx.createGain(),wetTap=ctx.createGain(),sum=ctx.createGain();
  dry.gain.value=1-mix;wetTap.gain.value=mix*(.65+fx.reverb.amount/180);
  mixSink?.('reverb',wetTap,dry);   // Mix and Amount move these gains in place; the shared room itself is fixed per preset
  last.connect(dry);dry.connect(sum);last.connect(wetTap);onLiveReverb(wetTap,fx.reverb);last=sum;
 }else if(fx.reverb.enabled&&(!liveCtx||reverbLeft-->0)){const c=ctx.createConvolver();c.buffer=impulse(ctx,fx.reverb.amount,fx.reverb.preset,fx.reverb);const boost=ctx.createGain();boost.gain.value=1.7;const ch=series(ctx,[c,bq(ctx,'highpass',330,.7),bq(ctx,'lowpass',fx.reverb.preset==='Cathedral'||fx.reverb.preset==='Large hall'||fx.reverb.preset==='Long and narrow'?6500:8500,.7),boost]);add('reverb',ch.input,ch.output)}
 // ---- Stereo: decorrelated widening (works on mono vocals) with a mid/side width matrix ----
 if(fx.stereo.enabled&&!lite('stereo')){
  const up=ctx.createGain();up.channelCount=2;up.channelCountMode='explicit';up.channelInterpretation='speakers';last.connect(up);
  const split=ctx.createChannelSplitter(2),merge=ctx.createChannelMerger(2),out=ctx.createGain();up.connect(split);
  const pr=fx.stereo.preset,width=Math.min(2.4,(pr==='Narrow centre'?.2:pr==='Wide vocal'?2.15:1.45)*(.55+fx.stereo.amount/75)),hs=pr==='Narrow centre'?0:pr==='Wide vocal'?.021:.012,a=(1+width)/2,b=(1-width)/2;
  const dly=ctx.createDelay(.05);dly.delayTime.value=hs;
  const ll=ctx.createGain(),lr=ctx.createGain(),rl=ctx.createGain(),rr=ctx.createGain();ll.gain.value=a;lr.gain.value=b;rl.gain.value=b;rr.gain.value=a;
  split.connect(ll,0);split.connect(lr,0);split.connect(dly,1);dly.connect(rl);dly.connect(rr);ll.connect(merge,0,0);rl.connect(merge,0,0);lr.connect(merge,0,1);rr.connect(merge,0,1);merge.connect(out);
  const wet=ctx.createGain(),dry=ctx.createGain(),sum=ctx.createGain(),mix=fx.stereo.mix/100;wet.gain.value=mix;dry.gain.value=1-mix;out.connect(wet);wet.connect(sum);last.connect(dry);dry.connect(sum);last=sum;
 }
 // ---- Flanger with regeneration ----
 if(fx.flanger.enabled&&!lite('flanger')){const pr=fx.flanger.preset,rate=pr==='Jet plane'?.12:pr==='Subtle width'?.4:.25,fbv=pr==='Jet plane'?.72:pr==='Subtle width'?.2:.45,k=.4+fx.flanger.amount/100*1.2;
  const d=ctx.createDelay(.05),lfo=ctx.createOscillator(),depth=ctx.createGain(),fb=ctx.createGain();d.delayTime.value=.004;lfo.frequency.value=rate*(.6+fx.flanger.amount/100);depth.gain.value=Math.min(.0035,.0022*k);fb.gain.value=fbv;lfo.connect(depth);depth.connect(d.delayTime);d.connect(fb);fb.connect(d);lfo.start(when);stoppables.push(lfo);add('flanger',d)}
 // ---- Phaser: 6-stage all-pass sweep ----
 if(fx.phaser.enabled&&!lite('phaser')){const pr=fx.phaser.preset,rate=pr==='Deep sweep'?.12:pr==='Vintage swirl'?.6:.3,span=(pr==='Deep sweep'?650:pr==='Vintage swirl'?420:280)*(.5+fx.phaser.amount/100);
  const inp=ctx.createGain();let chain:AudioNode=inp;const lfo=ctx.createOscillator(),mod=ctx.createGain();lfo.frequency.value=rate;mod.gain.value=span;lfo.connect(mod);
  const stages=pr==='Vintage swirl'?4:6;for(let i=0;i<stages;i++){const ap=ctx.createBiquadFilter();ap.type='allpass';ap.Q.value=.9;ap.frequency.value=450+i*380;mod.connect(ap.frequency);chain.connect(ap);chain=ap}
  lfo.start(when);stoppables.push(lfo);add('phaser',inp,chain)}
 // ---- Tremolo: depth and waveform per preset ----
 if(fx.tremolo.enabled&&!lite('tremolo')){const pr=fx.tremolo.preset,d=clamp(fx.tremolo.amount/100*(pr==='Hard chop'?1:pr==='Vintage tremolo'?.8:.55),.05,.95);
  const g=ctx.createGain(),lfo=ctx.createOscillator(),depth=ctx.createGain();lfo.type=pr==='Hard chop'?'square':pr==='Vintage tremolo'?'triangle':'sine';lfo.frequency.value=pr==='Hard chop'?8:pr==='Vintage tremolo'?5.5:4.2;g.gain.value=1-d/2;depth.gain.value=d/2;lfo.connect(depth);depth.connect(g.gain);lfo.start(when);stoppables.push(lfo);add('tremolo',g)}
 // ---- Bitcrusher: bit-depth quantiser. A WaveShaper cannot hold samples, so sample-rate reduction is approximated with steep band-limiting either side ----
 if(fx.bitcrusher?.enabled){const pr=fx.bitcrusher.preset,a=fx.bitcrusher.amount/100,bits=pr==='Arcade 8-bit'?clamp(8-a*4,3,8):pr==='Crunch'?clamp(7-a*5,2,7):clamp(12-a*7,4,12),levels=Math.pow(2,bits-1),n=8192,curve=new Float32Array(n);
  for(let i=0;i<n;i++){const x=i*2/(n-1)-1;curve[i]=Math.round(x*levels)/levels}
  const sh=ctx.createWaveShaper();sh.curve=curve;sh.oversample='none';
  const bw=clamp(pr==='Arcade 8-bit'?9000-a*4500:pr==='Crunch'?7000-a*3500:16000-a*9000,2500,16000);
  const ch=series(ctx,[bq(ctx,'lowpass',bw,.707),sh,bq(ctx,'lowpass',bw,.707)]);add('bitcrusher',ch.input,ch.output)}
 // ---- Auto-pan: LFO on a stereo panner. Strong by design: the sweep always reaches at least 70% of full left/right (100% at full amount), and the
 // LFO is shaped (tanh) so the voice lingers near each side instead of rushing past it, which makes the movement much more obvious.
 // The LFO is low-passed so the hard square never clicks. ----
 if(fx.autopan?.enabled&&!lite('autopan')){const pr=fx.autopan.preset,a=clamp(fx.autopan.amount/100,0,1),p=ctx.createStereoPanner(),lfo=ctx.createOscillator(),sm=bq(ctx,'lowpass',40,.707),depth=ctx.createGain();
  lfo.type=pr==='Hard ping'?'square':pr==='Fast flutter'?'triangle':'sine';lfo.frequency.value=fx.autopan.rateHz??(pr==='Fast flutter'?5.5:pr==='Hard ping'?1.6:.45);depth.gain.value=clamp(.7+a*.3,.7,1)*(pr==='Hard ping'?.95:1);
  lfo.connect(sm);
  if(pr==='Hard ping')sm.connect(depth);
  else{const k=pr==='Fast flutter'?1.4:2,shape=ctx.createWaveShaper(),n=1025,curve=new Float32Array(n),norm=Math.tanh(k);for(let i=0;i<n;i++)curve[i]=Math.tanh(k*(i*2/(n-1)-1))/norm;shape.curve=curve;shape.oversample='none';sm.connect(shape);shape.connect(depth)}
  depth.connect(p.pan);lfo.start(when);stoppables.push(lfo);add('autopan',p)}
 // ---- Ring modulator: input multiplied by a sine carrier (the carrier drives the gain of a zero-gain node) ----
 for(const vk of RING_KEYS){const st=fx[vk];if(!st?.enabled)continue;const pr=VARIANT_PRESET[vk],a=st.amount/100,f=pr==='Metallic bell'?300+a*900:pr==='Slow tremor'?5+a*20:40+a*110;
  const g=ctx.createGain(),osc=ctx.createOscillator(),makeup=ctx.createGain();g.gain.value=0;osc.type='sine';osc.frequency.value=f;makeup.gain.value=1.5;osc.connect(g.gain);g.connect(makeup);osc.start(when);stoppables.push(osc);add(vk,g,makeup)}
 // ---- Lo-fi tape: wow (slow) + flutter (fast) pitch drift from a modulated delay, dull tape tone, plus a hiss bed ----
 if(fx.lofitape?.enabled&&!lite('lofitape')){const pr=fx.lofitape.preset,a=fx.lofitape.amount/100,wow=pr==='Warped cassette'?.004:pr==='Worn VHS'?.0028:.0016,hissMul=pr==='Worn VHS'?1:pr==='Warped cassette'?.8:.5;
  const d=ctx.createDelay(.05),lw=ctx.createOscillator(),dw=ctx.createGain(),lf=ctx.createOscillator(),df=ctx.createGain(),out=ctx.createGain();
  d.delayTime.value=.012;lw.frequency.value=.55+a*.5;dw.gain.value=wow*(.3+a*.7);lf.frequency.value=6.8+a*2;df.gain.value=.00025*(.3+a*.9);
  lw.connect(dw);dw.connect(d.delayTime);lf.connect(df);df.connect(d.delayTime);lw.start(when);lf.start(when);stoppables.push(lw,lf);
  const tone=series(ctx,[bq(ctx,'highpass',70,.7),bq(ctx,'lowpass',clamp(10500-a*5500,3500,11000),.7)]);d.connect(tone.input);tone.output.connect(out);
  const hiss=ctx.createBufferSource();hiss.buffer=noiseBed(ctx,'hiss');hiss.loop=true;const hf=series(ctx,[bq(ctx,'highpass',4500,.7),bq(ctx,'lowpass',12000,.7)]),hg=ctx.createGain();hg.gain.value=(.0035+a*.012)*hissMul;hiss.connect(hf.input);hf.output.connect(hg);hg.connect(out);hiss.start(when);stoppables.push(hiss);
  add('lofitape',d,out)}
 // ---- Vinyl crackle: additive bed of pops and surface noise (the dry voice is never reduced) ----
 if(fx.vinyl?.enabled&&!lite('vinyl')){const pr=fx.vinyl.preset,a=fx.vinyl.amount/100,src=ctx.createBufferSource();src.buffer=noiseBed(ctx,'crackle');src.loop=true;src.playbackRate.value=pr==='Heavy crackle'?1.15:1;
  const bed=series(ctx,pr==='Old 78'?[bq(ctx,'highpass',500,.7),bq(ctx,'lowpass',4200,.7)]:[bq(ctx,'highpass',1200,.7),bq(ctx,'lowpass',9000,.7)]),g=ctx.createGain(),sum=ctx.createGain();
  g.gain.value=(.03+a*.22)*(pr==='Heavy crackle'?1.6:pr==='Old 78'?1.3:1);src.connect(bed.input);bed.output.connect(g);g.connect(sum);last.connect(sum);src.start(when);stoppables.push(src);last=sum}
 // ---- Filter sweep: resonant low-pass or band-pass whose cutoff is swept by an LFO (modulated in cents, so the sweep is musical) ----
 if(!lite('filtersweep'))for(const vk of SWEEP_KEYS){const st=fx[vk];if(!st?.enabled)continue;const pr=VARIANT_PRESET[vk],a=st.amount/100,bp=pr==='Band-pass sweep',slow=pr==='Slow tide';
  const filt=bq(ctx,bp?'bandpass':'lowpass',bp?1400:2200,bp?3.2:2.2),lfo=ctx.createOscillator(),depth=ctx.createGain(),trim=ctx.createGain();
  lfo.frequency.value=slow?.12:bp?.5:.3;depth.gain.value=700+a*1100;trim.gain.value=bp?1.8:.85;lfo.connect(depth);depth.connect(filt.detune);lfo.start(when);stoppables.push(lfo);filt.connect(trim);add(vk,filt,trim)}
 // ---- Voice character: 'Super high' / 'Baby voice' add tone on top of the pitch rise (see voiceSemitones); 'Behind you' is a darker, distant, roomy voice ----
 for(const vk of VOICE_KEYS){const st=fx[vk];if(!st?.enabled)continue;const pr=VARIANT_PRESET[vk],a=st.amount/100;
  if(pr==='Distant voice'){
   const inp=ctx.createGain(),out=ctx.createGain(),pre=ctx.createDelay(.1),dir=series(ctx,[bq(ctx,'lowpass',clamp(5000-a*3600,1400,5000),.6),bq(ctx,'peaking',2800,.8,-3-a*7),bq(ctx,'highshelf',4500,.7,-4-a*9)]),dg=ctx.createGain(),room=ctx.createConvolver(),rg=ctx.createGain();
   room.buffer=impulse(ctx,40+a*50,'Medium room');pre.delayTime.value=.015+a*.03;dg.gain.value=.7-a*.4;rg.gain.value=.7+a*1.0;
   inp.connect(pre);pre.connect(dir.input);dir.output.connect(dg);dg.connect(out);
   // Live on a weak phone this private convolver is an extra heavy node (not shared): skip the room, the exported mix and the stems keep it.
   if(!(liveCtx&&(tier==='low'||liveLite))){dir.output.connect(room);room.connect(rg);rg.connect(out)}else{dg.gain.value=1}
   add(vk,inp,out)}
  else{const ch=pr==='Baby voice'?series(ctx,[bq(ctx,'highpass',220,.7),bq(ctx,'peaking',3400,.9,4+a*6),bq(ctx,'highshelf',8000,.7,3+a*3)]):series(ctx,[bq(ctx,'highpass',180,.7),bq(ctx,'highshelf',6000,.7,2+a*6)]);add(vk,ch.input,ch.output)}}
 // ---- Limiter: drive into a fast ceiling, level-trimmed so the output sits just under full scale ----
 if(fx.limiter.enabled){const pr=fx.limiter.preset,a=fx.limiter.amount,driveDb=Math.min(2.5,Math.max(0,(pr==='Loudness catch'?1.5:0)+a*.01)),drive=ctx.createGain();drive.gain.value=dbToGain(driveDb);
  const d=dynamics(ctx,{thr:-1.5,ratio:20,knee:0,att:.001,rel:pr==='Transparent peak'?.14:.08,netDb:-.5});drive.connect(d.input);add('limiter',drive,d.output,.006)}
 return last;
}
type Live={clipId?:string;mixes?:Map<string,{wet:GainNode;dry:GainNode}>;gain:GainNode;pan:StereoPannerNode;clipVolume:number;clipPan:number;trim:GainNode;revFader?:GainNode;springFader?:GainNode;sendRev?:GainNode;sendEcho?:GainNode}[];
/** Start a source so that timeline position `seek` (seconds) plays at `when`. Handles positive and negative nudge. */
/** Starts a clip source; returns when it will start and end on the context clock, or false when the seek point is past its end. */
function startSource(src:AudioBufferSourceNode,when:number,offsetMs:number,rate:number,seek=0,win?:{from:number;to:number}):{t0:number;t1:number}|false{
 const sr=src.buffer!.sampleRate,a=win?.from??0,b=win?.to??src.buffer!.length,dur=(b-a)/sr;
 const bufferStart=(seek-offsetMs/1000)*rate;
 if(bufferStart>=dur)return false;
 const t0=bufferStart>=0?when:when+(-bufferStart/rate), from=Math.max(0,bufferStart);
 src.start(t0,a/sr+from,dur-from);
 return{t0,t1:t0+(dur-from)/rate};
}
/** Every clip edge (start, end and any seek point) gets a few-millisecond ramp so it can never click. The ramp sits before the
 *  effects chain, so reverb and echo tails still ring out naturally after the clip ends. */
export const EDGE_FADE=.004;
function edgeFades(gain:GainNode,t0:number,t1:number){
 if(!(t1>t0))return;
 const f=Math.min(EDGE_FADE,(t1-t0)/2),g=gain.gain;
 g.setValueAtTime(0,t0);g.linearRampToValueAtTime(1,t0+f);g.setValueAtTime(1,t1-f);g.linearRampToValueAtTime(0,t1);
}
/** Non-destructive clip fades. Times are stored in source milliseconds, so playback-rate changes preserve their musical duration. */
export function scheduleClipFade(gain:GainNode,clip:AudioClip,t0:number,t1:number,rate:number,sourceOffsetSec=0){
 const duration=clipWindow(clip).seconds,fi=Math.max(0,Math.min(duration,(clip.fadeInMs||0)/1000)),fo=Math.max(0,Math.min(duration,(clip.fadeOutMs||0)/1000));
 if(fi<=0&&fo<=0)return;
 const g=gain.gain,local=Math.max(0,sourceOffsetSec),at=t0,fadeOutStart=duration-fo;
 const fadeInValue=fi>0?Math.min(1,local/fi):1,fadeOutValue=fo>0?Math.min(1,Math.max(0,(duration-local)/fo)):1;
 g.setValueAtTime(Math.min(fadeInValue,fadeOutValue),at);
 if(fi>0&&local<fi)g.linearRampToValueAtTime(1,at+(fi-local)/rate);
 if(fo>0){if(local<fadeOutStart)g.setValueAtTime(1,at+(fadeOutStart-local)/rate);const end=duration/rate;if(end>local)g.linearRampToValueAtTime(0,at+end-local)}
}
/** In-place head/tail ramp on a buffer this code owns (rendered mixes and stems), so exported files start and end at silence. */
function fadeEnds(buf:AudioBuffer,inSec:number,outSec:number){
 const nIn=Math.min(buf.length,Math.floor(inSec*buf.sampleRate)),nOut=Math.min(buf.length,Math.floor(outSec*buf.sampleRate));
 for(let c=0;c<buf.numberOfChannels;c++){const d=buf.getChannelData(c);for(let i=0;i<nIn;i++)d[i]*=i/nIn;for(let i=0;i<nOut;i++)d[buf.length-1-i]*=i/nOut}
}
/** Project key/scale handed to the live tuner (key like 'C#', scale like 'Major'). */
export type LiveTune={key:string;scale:string;shift?:number};
/** Live tuner readout: detected pitch (0 when unvoiced), applied correction and the delay the monitor adds. */
export type LiveTunerStats={hz:number;voiced:boolean;correctionCents:number;latencyMs:number};
/** Small complementary pocket on the instrumental only when a vocal is present. */
function applyBeatPocket(ctx: BaseAudioContext, source: AudioNode): AudioNode {
 const lowMid=ctx.createBiquadFilter();lowMid.type='peaking';lowMid.frequency.value=300;lowMid.Q.value=.8;lowMid.gain.value=-2;
 const presence=ctx.createBiquadFilter();presence.type='peaking';presence.frequency.value=3000;presence.Q.value=.9;presence.gain.value=-1.8;
 source.connect(lowMid);lowMid.connect(presence);return presence;
}

/** Thrown when a render is cancelled through its AbortSignal. */
export class RenderCancelled extends Error{constructor(){super('Render cancelled');this.name='RenderCancelled'}}
export type RenderOptions={signal?:AbortSignal;onProgress?:(fraction:number)=>void;/** Slice length in seconds (default ~1 s). */sliceSec?:number;/** Called after each slice with how long it took (ms); returns ms to rest before the next slice. Lets a background render share the CPU with live playback. */rest?:(sliceMs:number)=>number};
/** Renders an OfflineAudioContext in ~1 s slices using suspend()/resume(), so progress is real (frames actually rendered) and a
 * cancel takes effect at the next slice boundary instead of after the whole mix. Suspend times must be multiples of the 128-frame
 * render quantum; a render with no usable boundaries falls back to a single startRendering(). */
async function renderInChunks(off:OfflineAudioContext,opts?:RenderOptions,from=0,span=1):Promise<AudioBuffer>{
 const report=(f:number)=>opts?.onProgress?.(Math.min(1,from+span*f));
 const check=()=>{if(opts?.signal?.aborted)throw new RenderCancelled()};
 check();
 const quantum=128,total=off.length,rate=off.sampleRate;
 const step=Math.max(quantum,Math.ceil((opts?.sliceSec||1)*rate/quantum)*quantum),maxSlices=240;
 const slice=Math.max(step,Math.ceil(total/maxSlices/quantum)*quantum);
 const marks:number[]=[];for(let f=slice;f<total-quantum;f+=slice)marks.push(f);
 // Suspends are registered before rendering starts so every boundary is guaranteed to be hit.
 const gates=marks.map(f=>off.suspend(f/rate));
 gates.forEach(g=>g.catch(()=>{}));
 const done=off.startRendering();
 done.catch(()=>{});
 try{
  let sliceT0=performance.now();
  for(let i=0;i<marks.length;i++){
   await gates[i];
   if(opts?.signal?.aborted){throw new RenderCancelled()}
   report(marks[i]/total);
   const rest=opts?.rest?opts.rest(performance.now()-sliceT0):0;
   if(rest>0)await new Promise<void>(r=>setTimeout(r,rest));
   if(opts?.signal?.aborted){throw new RenderCancelled()}
   sliceT0=performance.now();
   await off.resume();
  }
  const out=await done;report(1);return out;
 }catch(e){
  // Leave the context suspended and unreferenced; it is garbage collected without rendering the remaining frames.
  throw e;
 }
}
export class AudioStudio{
 ctx:AudioContext;master:GainNode;analyser:AnalyserNode;masterBus:MasterBus;meter:MeterTap;mixTrimNode:GainNode;bus?:GainNode;/** true while the live graph skips some effects to stay smooth */simplified=false;
 stream?:MediaStream;recorder?:MediaRecorder;monitorNode?:MediaStreamAudioSourceNode;monitorGain?:GainNode;/** Live Auto Tune worklet in the monitor path (only present while the Pitch effect is on). */monitorTuner?:AudioWorkletNode;/** Latest live tuner readout, for a UI indicator. */onTunerStats?:(s:LiveTunerStats)=>void;private tunerLoad?:Promise<boolean>;
 chunks:Blob[]=[];recording=false;recordStart=0;lastCaptureStartCtx?:number;roundTripOverride?:number;playing=false;startAt=0;duration=0;
 private workletLoad?:Promise<void>;
 private workletCapture?:{source:MediaStreamAudioSourceNode;node:AudioWorkletNode;silent:GainNode;chunks:Float32Array[];onStop:(buffer:AudioBuffer)=>void|Promise<void>;onError?:(e:unknown)=>void};
 private sends?:SendBuses;private liveRevBuses=new Map<string,GainNode>();private liveSpringBuses=new Map<string,GainNode>();private beatPocketEnabled=false;private sources:AudioBufferSourceNode[]=[];private extras:AudioScheduledSourceNode[]=[];private live=new Map<string,Live>();
 private endTimer?:number;private liveRevTail=false;private buildMsAvg=0;private meterBuf:Float32Array<ArrayBuffer>;
 constructor(){
  // Latency hint follows the device tier: 'playback' on slow phones, 'balanced' on mid, 'interactive' on fast ones.
  // Browsers may ignore the hint; Android native Oboe independently grows its output buffer after underruns.
  this.ctx=new AudioContext({latencyHint:audioLatencyHint()});
  try{(window as Window&{__dfoxAudioLatency?:number}).__dfoxAudioLatency=this.ctx.baseLatency||0}catch{}
  if(nativeSupported())this.native=new NativeMixer({clipsOf:trackClips,rateOf:(t,c)=>trackRate({...t,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects}),renderStem:(c,t,sig)=>this.renderClipStem(c,t,sig),sampleRate:this.ctx.sampleRate});
  if(this.native)this.native.onStatus=n=>this.onNativeStatus?.(n);
  // Android can suspend audio when the app is backgrounded/foregrounded or the screen dims: recover instead of going silent.
  watchAppState(active=>this.handleAppState(active));
  this.master=this.ctx.createGain();this.master.gain.value=MASTER_FADER;
  this.analyser=this.ctx.createAnalyser();this.analyser.fftSize=1024;this.meterBuf=new Float32Array(this.analyser.fftSize) as Float32Array<ArrayBuffer>;
  // Master bus: layers are summed, so trim by layer count, then Glue Compressor -> Master EQ -> lookahead true-peak limiter (see masterBus.ts).
  this.mixTrimNode=this.ctx.createGain();
  this.masterBus=new MasterBus(this.ctx,true,DEFAULT_MASTER_EQ,DEFAULT_LIMITER);
  this.master.connect(this.mixTrimNode);this.mixTrimNode.connect(this.masterBus.input);this.masterBus.output.connect(this.analyser);this.analyser.connect(this.ctx.destination);
  this.limiterReady=this.masterBus.attachLimiter();
  // Metering taps the post-limiter output; it is only wired in while the meter panel is open.
  this.meter=new MeterTap(this.ctx,this.masterBus.output,{nativeLevel:()=>this.nativeActive||this.nativeRec?this.nLevel:undefined,limiterGrDb:()=>this.masterBus.grDb});
  // Opening the microphone can suspend/interrupt output on Android WebView and iOS; keep the beat running.
  this.ctx.onstatechange=()=>{if((this.playing||this.recording)&&this.ctx.state!=='running')void this.ctx.resume().catch(()=>{})};
 }
 /** Called after the engine stopped because the app went to the background, so the UI can sync its transport state and flush saves. */
 onBackground?:()=>void;
 /** Save now, without touching transport (a file picker is covering the app). */
 onSave?:()=>void;
 private handleAppState(active:boolean){
  if(active){
   if(this.ctx.state!=='running')void this.ctx.resume().catch(()=>{});
   if(this.playing||this.recording)void this.holdAwake();
   return;
  }
  // Choosing a file is part of using the app: keep playback as it is, just save in case Android needs the memory.
  if(isPickingFile()&&!this.recording){this.onSave?.();return}
  // Android may suspend a WebView during calls, app switching or screen lock. Finalize an in-flight take before the
  // renderer is frozen, then stop transport cleanly rather than leaving a half-open native or Web Audio capture session.
  if(this.recording)this.stopRecord();
  if(this.playing)this.stop();
  this.onBackground?.();
 }
 /** Peak of the live mic input (0..1) and an optional one-shot warning when the mic itself clips. */
 inputPeak=0;clipWarned=false;onClip?:()=>void;
 /** Native (Oboe) engine: undefined on web/iOS or when the plugin is missing. While `nativeActive`, playback runs natively. */
 native?:NativeMixer;nativeActive=false;nativeTakeStart?:number;
 /** Number of stems the native engine is still preparing (0 = all ready). */
 onNativeStatus?:(pending:number)=>void;
 private nativeTracks:Track[]=[];private forceWeb=false;editHold=false;private editTimer?:ReturnType<typeof setTimeout>;
 private nativeIdleClock=false;private nativeRec?:{onStop:(b:AudioBuffer)=>void|Promise<void>;onError?:(e:unknown)=>void};
 private nPos=0;private nPosAt=0;private nLevel=0;private nEnd?:()=>void;private nPolling=false;
 /** Fixed centre playhead: timeline position (s) while stopped, where recording started, and the active cursor. */
 headSec=0;recordFrom=0;
 /** Live take preview: one peak per 512 mic samples, plus the timeline second where the take's first sample will land (same maths as the final placement). */
 livePeaks:number[]=[];liveStartSec?:number;readonly livePeakStep=512;
 /** True from the moment recording stops until the take is on the track, so the waveform stays visible while it is fetched. */
 savingTake=false;
 cursor(){return this.playing?this.position():this.headSec}
 async prepareRecorder(){await this.prepareGate();if(!(this.ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined'))return;try{this.workletLoad??=this.ctx.audioWorklet.addModule('/audio-recorder.worklet.js');await this.workletLoad}catch{this.workletLoad=undefined}}
 /** Resolves once the AudioWorklet limiter replaced the stand-in compressor (or failed to load, in which case the stand-in stays). */
 limiterReady:Promise<boolean>=Promise.resolve(false);
 /** Loudness / limiter result of the most recent renderMix(), for the export UI. */
 lastMaster?:{lufsBefore:number;lufs:number;truePeakDbTP:number;gainDb:number;passes:number;capped:boolean;limiter:'worklet'|'js'};
 setMasterEq(eq:Partial<MasterEq>){this.masterBus.setEq(eq)}
 setMasterProfile(profile:MasteringProfile){this.masterBus.setEq(profile.eq);this.masterBus.setLimiter({ceilingDb:profile.ceilingDbTP})}
 async ready(){if(this.ctx.state!=='running')await this.ctx.resume();await this.limiterReady.catch(()=>false)}
 private wake?:{release?:()=>Promise<void>};
 async holdAwake(){try{if('wakeLock' in navigator&&!this.wake)this.wake=await navigator.wakeLock.request('screen')}catch{}}
 releaseAwake(){try{void this.wake?.release?.()}catch{}this.wake=undefined}
 /** Output level 0..1 (RMS-ish, for the meter). */
 level(){if(this.nativeActive||this.nativeRec)return this.nLevel;this.analyser.getFloatTimeDomainData(this.meterBuf);let s=0;for(let i=0;i<this.meterBuf.length;i++)s+=this.meterBuf[i]*this.meterBuf[i];return Math.min(1,Math.sqrt(s/this.meterBuf.length)*3.2)}
 /** Seconds since playback started (0 when stopped). */
 position(){if(this.nativeActive)return Math.max(0,Math.min(this.duration,this.nPos+(performance.now()-this.nPosAt)/1000));return this.playing?Math.max(0,Math.min(this.duration,this.ctx.currentTime-this.startAt)):0}
 async requestMic(){
  await this.ready();
  if(this.stream?.active)return this.stream;
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Microphone unavailable');
  this.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:{ideal:1},sampleRate:{ideal:this.ctx.sampleRate},sampleSize:{ideal:24},latency:{ideal:0}} as MediaTrackConstraints,video:false});
  return this.stream;
 }
 /** Studio input stage: DC/infra-rumble cut (single 12 dB/oct high-pass at 40 Hz: subsonic rumble/handling noise only, vocal chest weight untouched), hiss roll-off above 17 kHz.
  * Everything the mic hears goes through this BEFORE it is recorded or monitored, so the raw take is already clean. */
 /** Loads the adaptive noise-gate worklet once. Until it is loaded (or where AudioWorklet is missing) the input chain simply runs without it. */
 gateReady=false;private gateLoad?:Promise<void>;
 async prepareGate(){
  if(this.gateReady||!isHissGuard()||!(this.ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined'))return;
  try{this.gateLoad??=this.ctx.audioWorklet.addModule('/dfox-voice-gate.worklet.js');await this.gateLoad;this.gateReady=true}catch{this.gateLoad=undefined}
 }
 inputChain(source:AudioNode){
  const hp=this.ctx.createBiquadFilter(),lp=this.ctx.createBiquadFilter();
  hp.type='highpass';hp.frequency.value=40;hp.Q.value=.707;
  lp.type='lowpass';lp.frequency.value=17000;lp.Q.value=.707;
  source.connect(hp);hp.connect(lp);
  if(isHissGuard()){
   // Adaptive gate first (learns the noise floor, so hiss / breath / room noise stays out at any gain), then the band-split hiss expander.
   let head:AudioNode=lp;const extra:AudioNode[]=[];
   if(this.gateReady){try{const gate=new AudioWorkletNode(this.ctx,'dfox-voice-gate');lp.connect(gate);head=gate;extra.push(gate)}catch{/* run without the gate */}}
   const g=hissGuard(this.ctx,head);return {out:g.out,nodes:[hp,lp,...extra,...g.nodes] as AudioNode[]}
  }
  return {out:lp as AudioNode,nodes:[hp,lp] as AudioNode[]};
 }
 /** Live (input monitor) level; 0 dB = the default .6 gain. Applies at once if monitoring is running. */
 /** Live input amplifier: the 0 dB default is now +6 dB louder than before (gain 1.2 instead of 0.6). The slider adds to it. */
 monitorLevel=monitorGainFor(0);
 setMonitorDb(db:number){this.monitorLevel=monitorGainFor(db);if(this.monitorGain)this.monitorGain.gain.setTargetAtTime(this.monitorLevel,this.ctx.currentTime,.02)}
 /** Loads the live Auto Tune worklet once. Resolves false where AudioWorklet is missing or the module fails (monitor then plays untuned). */
 prepareTuner():Promise<boolean>{
  this.tunerLoad??=(async()=>{
   if(!(this.ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined'))return false;
   try{await this.ctx.audioWorklet.addModule('/dfox-tuner.worklet.js');return true}catch{return false}
  })().then(ok=>{if(!ok)this.tunerLoad=undefined;return ok});
  return this.tunerLoad;
 }
 private disposeTuner(){
  const t=this.monitorTuner;this.monitorTuner=undefined;if(!t)return;
  try{t.port.postMessage({type:'dispose'});t.port.onmessage=null;t.disconnect()}catch{}
 }
 /** The tuner node for the current Pitch settings, or undefined when correction is off (then it is left out of the graph entirely: no added latency). */
 private tunerFor(pitch:EffectState|undefined,tune:LiveTune|undefined,available:boolean):AudioWorkletNode|undefined{
  const on=available&&!!tune&&((!!pitch?.enabled&&(pitch.strength??0)>0)||!!tune.shift);
  if(!on){this.disposeTuner();return undefined}
  if(!this.monitorTuner){
   const node=new AudioWorkletNode(this.ctx,'dfox-tuner',{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]});
   node.port.onmessage=e=>{const d=e.data as {type?:string}&Partial<LiveTunerStats>;if(d?.type==='stats')this.onTunerStats?.({hz:d.hz??0,voiced:!!d.voiced,correctionCents:d.correctionCents??0,latencyMs:d.latencyMs??0})};
   this.monitorTuner=node;
  }
  this.monitorTuner.port.postMessage({type:'params',key:tune!.key,scale:tune!.scale,strength:pitch?.enabled?(pitch.strength??0):0,retuneSpeedMs:pitch?.retuneSpeedMs??55,shift:tune!.shift??0,enabled:true});
  return this.monitorTuner;
 }
 /** `tune` is the project key/scale. With the Pitch effect on, the live voice is corrected by the same rules as the offline Auto Tune (see public/dfox-tuner.worklet.js). The recorded take stays the dry mic. */
 /** Punchy, bassy monitor sound is the default: the 'Punchy Bass Vocal' chain fills in every effect the track has NOT switched on
  * (the gate is left out so soft singing is never chopped). Effects the track already uses keep the track's own settings. Set false for a raw monitor. */
 monitorPunchy=true;
 private monitorFx(fx:Record<EffectKey,EffectState>):Record<EffectKey,EffectState>{
  if(!this.monitorPunchy)return fx;
  const own=(Object.keys(fx) as EffectKey[]).filter(k=>fx[k]?.enabled);
  // Once the user has added any effect, the monitor plays exactly what they added: no EQ, de-esser or compressor appears by itself.
  if(own.length)return fx;
  // Live monitor pushes bass weight, punch and loudness further than the recorded chain, so the voice is heard clearly over a beat.
  return applyChain(fx,chainFor('punchy-bass-vocal'),[...own,'gate'],{bass:18,transient:20,compressor:10,saturation:8});
 }
 /** Monitor bookkeeping. `monitorGen` cancels any older build still waiting on the mic or the worklet, so a quick run
  * of effect edits can never leave two chains (or a stale one) connected at once. */
 private monitorGen=0;
 private monitorRequest?:{fx:Record<EffectKey,EffectState>;tune?:LiveTune};
 private monitorWatch?:{timer:ReturnType<typeof setInterval>;nodes:AudioNode[]};
 private monitorStops:AudioScheduledSourceNode[]=[];
 private monitorLimiter?:AudioNode;
 /** Monitor reverb: persistent rooms that outlive every chain rebuild (an effect edit never creates or restarts a convolver, and the tail keeps ringing).
  *  Each rebuilt chain only taps its wet signal into a room; `monitorBusOut` is re-pointed at the new monitor fader. */
 private monitorRooms=new Map<string,GainNode>();private monitorBusOut?:GainNode;private monitorTaps:GainNode[]=[];
 private monitorRoomFor(rv:EffectState,kind:'reverb'|'spring'):GainNode{
  const out=this.monitorBusOut||(this.monitorBusOut=this.ctx.createGain());
  return liveRoom(this.ctx,this.monitorRooms,out,rv,kind,perfTier()==='low'?1:2);
 }
 /** Frees the monitor rooms (monitoring switched off). */
 private disposeMonitorRooms(){
  for(const bus of this.monitorRooms.values()){try{bus.disconnect()}catch{}try{busOut.get(bus)?.disconnect()}catch{}}
  this.monitorRooms=new Map();try{this.monitorBusOut?.disconnect()}catch{}this.monitorBusOut=undefined;
 }
 /** Called when the live monitor detected silence from its effect chain and fell back to a dry voice. */
 onMonitorFallback?:(message:string)=>void;
 /** Disconnects the whole monitor graph and STOPS every oscillator / noise bed it started. Before this, effect edits left
  * the old chain's LFOs and noise sources running forever, which on phones added CPU load and dropouts. */
 private releaseMonitorGraph(){
  if(this.monitorWatch){clearInterval(this.monitorWatch.timer);this.monitorWatch.nodes.forEach(n=>{try{n.disconnect()}catch{}});this.monitorWatch=undefined}
  for(const s of this.monitorStops){try{s.stop()}catch{}}
  this.monitorStops=[];
  for(const t of this.monitorTaps){try{t.disconnect()}catch{}}this.monitorTaps=[];
  try{this.monitorBusOut?.disconnect()}catch{}
  this.monitorNode?.disconnect();this.monitorGain?.disconnect();this.monitorTuner?.disconnect();this.monitorLimiter?.disconnect();
  this.monitorNode=undefined;this.monitorGain=undefined;this.monitorLimiter=undefined;
 }
 async setMonitor(enabled:boolean,fx:Record<EffectKey,EffectState>=defaultEffects(),tune?:LiveTune){
  if(!enabled){
   this.monitorGen++;this.monitorRequest=undefined;this.releaseMonitorGraph();this.disposeMonitorRooms();this.disposeTuner();
   if(!this.recording){this.stream?.getTracks().forEach(t=>t.stop());this.stream=undefined}
   return;
  }
  this.monitorRequest={fx,tune};
  await this.buildMonitor(false);
 }
 /** Builds the live monitor from the latest request. `raw` = dry mic straight to the output (the safety fallback). */
 private async buildMonitor(raw:boolean){
  const req=this.monitorRequest;if(!req)return;
  const gen=++this.monitorGen;
  const fx=this.monitorFx(req.fx);
  const stream=await this.requestMic();
  await this.prepareGate();
  const tunerOk=!raw&&!!req.tune&&(!!(fx.pitch?.enabled&&(fx.pitch.strength??0)>0)||!!req.tune.shift)?await this.prepareTuner():false;
  if(gen!==this.monitorGen||!this.monitorRequest)return;   // superseded by a newer edit, or monitoring was switched off
  this.releaseMonitorGraph();
  const source=this.ctx.createMediaStreamSource(stream);this.monitorNode=source;
  const gain=this.ctx.createGain();gain.gain.value=this.monitorLevel;this.monitorGain=gain;
  // Peak limiter after the amplifier: the boost can get louder without clipping the output.
  const limiter=dynamics(this.ctx,{thr:-1,ratio:20,knee:0,att:.001,rel:.08});this.monitorLimiter=limiter.output;
  const mc=this.inputChain(source);
  let effected:AudioNode=mc.out;
  if(raw){this.disposeTuner()}
  else{
   let head:AudioNode=mc.out;const tuner=this.tunerFor(fx.pitch,req.tune,tunerOk);if(tuner){head.connect(tuner);head=tuner}
   const stops:AudioScheduledSourceNode[]=[];
   const taps:GainNode[]=[];
   // No per-chain convolver: the wet tap feeds a persistent room (see monitorRoomFor), so edits and the live-effect budget never drop or restart the reverb.
   effected=connectTrackEffects(this.ctx,head,fx,0,stops,undefined,(tap,rv,kind)=>{taps.push(tap);tap.connect(this.monitorRoomFor(rv,kind??'reverb'))});this.monitorStops=stops;this.monitorTaps=taps;
   if(this.monitorBusOut)this.monitorBusOut.connect(gain);   // room output joins the monitor fader, so the reverb follows the monitor level
  }
  effected.connect(gain);gain.connect(limiter.input);limiter.output.connect(this.master);
  // Safety net: the monitor must never stay silent while the mic is loud. The gate is a deliberate downward expander,
  // so it is excluded from the check.
  if(!raw&&!fx.gate?.enabled)this.watchMonitor(gen,mc.out,gain);
 }
 private watchMonitor(gen:number,input:AudioNode,output:AudioNode){
  const inTap=this.ctx.createAnalyser(),outTap=this.ctx.createAnalyser(),mute=this.ctx.createGain();
  inTap.fftSize=512;outTap.fftSize=512;mute.gain.value=0;
  input.connect(inTap);output.connect(outTap);inTap.connect(mute);outTap.connect(mute);mute.connect(this.ctx.destination);
  const buf=new Float32Array(512);
  const peak=(a:AnalyserNode)=>{a.getFloatTimeDomainData(buf);let m=0;for(let i=0;i<buf.length;i++){const v=buf[i]<0?-buf[i]:buf[i];if(v>m)m=v}return m};
  let silentMs=0;
  const timer=setInterval(()=>{
   if(gen!==this.monitorGen)return;
   if(peak(inTap)>.02&&peak(outTap)<1e-4)silentMs+=250;else silentMs=0;
   if(silentMs>=1500){
    this.onMonitorFallback?.('Live effects went silent, so your voice is monitoring dry. Change an effect to try them again.');
    void this.buildMonitor(true);
   }
  },250);
  this.monitorWatch={timer,nodes:[inTap,outTap,mute]};
 }
 async record(onStop:(buffer:AudioBuffer)=>void|Promise<void>,onError?:(e:unknown)=>void){
  this.lastCaptureStartCtx=undefined;this.nativeTakeStart=undefined;
  // Native path: mic + beat share one hardware clock, so the take lands exactly where it was sung against the beat.
  if(this.native&&!this.native.failed&&(this.nativeActive||!this.playing)){try{if(await this.recordNative(onStop,onError))return}catch{}}
  const stream=await this.requestMic();
  // Prefer sample-accurate PCM capture. MediaRecorder's Opus encoder/decoder
  // priming can shift a vocal take relative to a backing track on Android.
  if(this.ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined'){
   try{
    this.workletLoad??=this.ctx.audioWorklet.addModule('/audio-recorder.worklet.js');
    await this.workletLoad;
    const source=this.ctx.createMediaStreamSource(stream);
    const node=new AudioWorkletNode(this.ctx,'dfox-recorder',{numberOfInputs:1,numberOfOutputs:1,channelCount:1,channelCountMode:'explicit',outputChannelCount:[1]});
    const silent=this.ctx.createGain();silent.gain.value=0;
    const chunks:Float32Array[]=[];
    this.clipWarned=false;this.inputPeak=0;this.livePeaks=[];this.liveStartSec=undefined;
    const capture={source,node,silent,chunks,onStop,onError};
    node.port.onmessage=event=>{
     const data=event.data as {type:string;buffer?:ArrayBuffer;startFrame?:number;peak?:number;rms?:number};
     if(data.type==='chunk'&&data.buffer){const c=new Float32Array(data.buffer);
      if(this.liveStartSec===undefined&&typeof data.startFrame==='number'){const cap=data.startFrame/this.ctx.sampleRate;this.liveStartSec=this.playing?cap-this.roundTripSec()-this.startAt:this.recordFrom}
      for(let o=0;o<c.length;o+=this.livePeakStep){let m=0;const e=Math.min(c.length,o+this.livePeakStep);for(let i=o;i<e;i++){const a=c[i]<0?-c[i]:c[i];if(a>m)m=a}this.livePeaks.push(m)}chunks.push(c);let pk=0;for(let i=0;i<c.length;i++){const a=c[i]<0?-c[i]:c[i];if(a>pk)pk=a}this.inputPeak=Math.max(pk,this.inputPeak*.9);if(pk>=.98&&!this.clipWarned){this.clipWarned=true;this.onClip?.()}}
     if(data.type==='flushed'){this.lastCaptureStartCtx=typeof data.startFrame==='number'?data.startFrame/this.ctx.sampleRate:undefined;
      try{
       const total=chunks.reduce((n,c)=>n+c.length,0);if(!total)throw new Error('Empty recording');
       const buffer=this.ctx.createBuffer(1,total,this.ctx.sampleRate);const out=buffer.getChannelData(0);let at=0;
       for(const chunk of chunks){out.set(chunk,at);at+=chunk.length}
       source.disconnect();chain.nodes.forEach(n=>n.disconnect());node.disconnect();silent.disconnect();this.workletCapture=undefined;
       Promise.resolve(onStop(buffer)).catch(error=>onError?.(error));
      }catch(error){source.disconnect();chain.nodes.forEach(n=>n.disconnect());node.disconnect();silent.disconnect();this.workletCapture=undefined;onError?.(error)}
      finally{this.recording=false;if(!this.monitorNode){stream.getTracks().forEach(t=>t.stop());this.stream=undefined}}
     }
    };
    const chain=this.inputChain(source);chain.out.connect(node);node.connect(silent);silent.connect(this.ctx.destination);
    this.workletCapture=capture;this.recording=true;this.recordStart=performance.now();return;
   }catch{this.workletLoad=undefined}
  }
  this.chunks=[];
  const mime=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(x=>typeof MediaRecorder!=='undefined'&&MediaRecorder.isTypeSupported(x));
  const rec=new MediaRecorder(stream,mime?{mimeType:mime}:undefined);this.recorder=rec;
  rec.ondataavailable=e=>{if(e.data.size)this.chunks.push(e.data)};
  rec.onerror=e=>{this.recording=false;onError?.(e)};
  rec.onstop=async()=>{
   try{
    const blob=new Blob(this.chunks,{type:rec.mimeType||'audio/webm'});
    if(!blob.size)throw new Error('Empty recording');
    await onStop(await this.ctx.decodeAudioData(await blob.arrayBuffer()));
   }catch(e){onError?.(e)}
   finally{
    this.recording=false;
    // keep the stream alive while input monitoring is on, otherwise monitoring would go silent
    if(!this.monitorNode){stream.getTracks().forEach(t=>t.stop());this.stream=undefined}
   }
  };
  rec.start();this.recording=true;void this.holdAwake();this.recordStart=performance.now();
 }
 stopRecord(){
  if(this.nativeRec){void this.finishNativeRecord();return}
  if(this.workletCapture){this.workletCapture.node.port.postMessage({type:'flush'});return}
  if(this.recorder&&this.recorder.state!=='inactive')this.recorder.stop();this.recording=false;
 }
 /** Round-trip delay (seconds) between playback and the mic: measured on this device if calibrated, else the output latency the browser reports. */
 roundTripSec(){return this.roundTripOverride??loadRoundTrip()??(this.ctx.outputLatency||this.ctx.baseLatency||0)}
 roundTripMeasured(){return this.roundTripOverride!==undefined||loadRoundTrip()!==undefined}
 /** Plays six clicks through the speaker while recording, then measures how late they come back. Keep the phone near its speaker and stay quiet. */
 async calibrateRoundTrip(){
  await this.ready();await this.prepareRecorder();
  if(this.ctx.state!=='running')await this.ctx.resume().catch(()=>{});
  const ctx=this.ctx;let clicks:number[]=[];
  const buffer=await new Promise<AudioBuffer>((resolve,reject)=>{
   this.record(async b=>resolve(b),reject).then(()=>{
    const t0=ctx.currentTime+.6;clicks=[0,1,2,3,4,5].map(i=>t0+i*.5);
    for(const t of clicks){const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=2000;g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(1,t+.001);g.gain.linearRampToValueAtTime(0,t+.012);o.connect(g);g.connect(this.master);o.start(t);o.stop(t+.02)}
    setTimeout(()=>this.stopRecord(),(clicks[clicks.length-1]-ctx.currentTime+1)*1000);
   },reject);
  });
  const start=this.lastCaptureStartCtx;
  if(start===undefined)throw new Error('This device cannot time-align recordings yet. Calibration needs the sample-accurate recorder.');
  const r=estimateRoundTrip(buffer.getChannelData(0),buffer.sampleRate,start,clicks);
  this.roundTripOverride=r.delaySec;saveRoundTrip(r.delaySec);
  return r;
 }
 async importAudio(file:Blob){await this.ready();return this.ctx.decodeAudioData(await file.arrayBuffer())}
 /** Offline-render one clip through its effect chain (same graph as live playback and export) into a stem for the native mixer. */
 async renderClipStem(clip:AudioClip,track:Track,signal?:AbortSignal){
  const rate=trackRate({...track,pitchSemitones:clip.pitchSemitones??track.pitchSemitones,effects:clip.effects||track.effects});
  const sr=clip.buffer.sampleRate||this.ctx.sampleRate,frames=Math.ceil((clipWindow(clip).seconds/rate+Math.max(2.5,reverbTail([{...track,buffer:clip.buffer,clips:[clip]}])))*sr);
  if(!Number.isSafeInteger(frames)||frames>sr*8*60+sr*12)throw new Error('Layer too long to prepare');
  const off=new OfflineAudioContext(2,frames,sr),src=off.createBufferSource();src.buffer=clip.buffer;src.playbackRate.value=rate;
  const edge=off.createGain(),clipFade=off.createGain(),trim=trimNode(off,track);src.connect(edge);edge.connect(clipFade);clipFade.connect(trim);let chain:AudioNode;stemRender=true;try{chain=connectTrackEffects(off,trim,clip.effects||track.effects,0,[],track.plugins)}finally{stemRender=false}chain.connect(off.destination);src.start(0,clipWindow(clip).from/clipWindow(clip).sr,clipWindow(clip).seconds);edgeFades(edge,0,clip.buffer.duration/rate);scheduleClipFade(clipFade,clip,0,clip.buffer.duration/rate,rate);
  // A stem is re-rendered in the background whenever an effect changes. If that render runs flat out while the song is playing, it starves the
  // audio thread on a weak phone and the song stutters. While anything is playing or recording, render in short slices and rest between them
  // (the render takes longer, playback stays smooth). With nothing playing it runs at full speed.
  const tier=perfTier(),share=isSmoothFx()?2.4:tier==='low'?1.6:tier==='mid'?1:.5;
  return renderInChunks(off,{sliceSec:.3,signal,rest:ms=>(this.playing||this.recording||this.nativeActive)&&!(typeof document!=='undefined'&&document.hidden)?Math.min(160,Math.max(8,ms*share)):0});   // never rest while the app is in the background (timers are throttled there)
 }
 private async startNative(tracks:Track[],onEnded:(()=>void)|undefined,from:number){
  const nm=this.native!,soloing=tracks.some(t=>t.solo);
  if(!tracks.some(t=>!t.muted&&(!soloing||t.solo)))return false;
  this.stop();
  this.nativeTracks=tracks;
  const dur=Math.max(...tracks.map(t=>trackSpan(t).end));
  try{if(!await nm.ensureStarted())return false;await nm.applyMix(tracks,dur+reverbTail(tracks));await nm.play(from)}catch{return false}   // layers that are not rendered yet are simply absent until they land
  this.duration=dur;this.nativeActive=true;this.playing=true;this.nPos=from;this.nPosAt=performance.now();this.nEnd=onEnded;
  void this.holdAwake();this.pollNative();return true;
 }
 private async recordNative(onStop:(b:AudioBuffer)=>void|Promise<void>,onError?:(e:unknown)=>void){
  const nm=this.native!;
  if(!await nm.ensureStarted())return false;
  const startedClock=!this.nativeActive;
  if(startedClock){await nm.applyMix([],0);await nm.play(this.recordFrom);this.nativeIdleClock=true}
  // Android serves one low-latency capture path well: release the browser mic (unless input monitoring needs it).
  if(!this.monitorNode){this.stream?.getTracks().forEach(t=>t.stop());this.stream=undefined}
  this.clipWarned=false;this.inputPeak=0;this.livePeaks=[];this.liveStartSec=undefined;
  const info=await nm.recordStart();
  if(!info){if(startedClock){this.nativeIdleClock=false;void nm.halt()}return false}
  this.liveStartSec=info.takeStartSec;this.nativeTakeStart=info.takeStartSec;
  this.nativeRec={onStop,onError};this.recording=true;this.recordStart=performance.now();void this.holdAwake();this.pollNative();
  return true;
 }
 private async finishNativeRecord(){
  const rec=this.nativeRec,nm=this.native;if(!rec||!nm)return;
  this.nativeRec=undefined;
  try{
   const {frames}=await nm.recordStop();
   if(!frames)throw new Error('Empty recording');
   const data=await nm.readTake(frames);void nm.freeTake();
   const buffer=this.ctx.createBuffer(1,frames,nm.sampleRate);buffer.getChannelData(0).set(data);
   this.recording=false;
   if(this.nativeIdleClock){this.nativeIdleClock=false;void nm.halt()}
   Promise.resolve(rec.onStop(buffer)).catch(error=>rec.onError?.(error));
  }catch(error){this.recording=false;if(this.nativeIdleClock){this.nativeIdleClock=false;void nm.halt()}rec.onError?.(error)}
  finally{if(!this.playing)this.releaseAwake()}
 }
 /** One light polling loop (25 Hz) while the native engine is playing or recording: position, meter, live waveform, end of song. */
 private pollNative(){
  if(this.nPolling||!this.native)return;this.nPolling=true;
  const tick=async()=>{
   const nm=this.native;const t0=performance.now();
   if(!nm||(!this.nativeActive&&!this.nativeRec)){this.nPolling=false;return}
   try{
    const s=await nm.poll(this.nativeRec?this.livePeaks.length:0);
    if(this.nativeActive){this.nPos=s.posSec;this.nPosAt=performance.now()}
    this.nLevel=this.nativeRec?Math.min(1,s.inPeak*1.4):Math.min(1,s.outPeak*.95);
    if(this.nativeRec){for(const p of s.peaks)this.livePeaks.push(p);if(s.inPeak>.98&&!this.clipWarned){this.clipWarned=true;this.onClip?.()}}
    if(s.ended&&this.nativeActive){const cb=this.nEnd;this.stop();cb?.()}
   }catch{}
   window.setTimeout(()=>void tick(),Math.max(nativePollMs(),Math.min(160,(performance.now()-t0)*1.5)));
  };
  void tick();
 }
 /** One shared reverb per room setting for the whole session (created on first use). Many clips with the same room share one convolver, which keeps the CPU load low. */
 private revBusFor(rv:EffectState):GainNode{
  const bus=liveRoom(this.ctx,this.liveRevBuses,this.bus!,rv,'reverb',liveRoomCap());
  this.repointBus(bus);   // a no-op for a bus built for this session; moves a surviving bus onto the new session bus after a seamless rebuild
  return bus;
 }
 /** A shared bus that survives a seamless rebuild (no new convolver, no tail cut-off) is re-pointed at the new session bus; the old link is dropped once the old session has faded out. */
 private repointBus(bus:GainNode){
  const to=this.bus,out=busOut.get(bus),prev=busDest.get(bus);
  if(!to||!out||!prev||prev===to)return;
  try{out.connect(to)}catch{}busDest.set(bus,to);
  window.setTimeout(()=>{try{out.disconnect(prev)}catch{}},1500);
 }
 /** One shared spring tank per setting for the session, like the shared reverb: a spring on each track no longer adds its own convolver. */
 private springBusFor(sp:EffectState):GainNode{
  const bus=liveRoom(this.ctx,this.liveSpringBuses,this.bus!,sp,'spring',liveRoomCap());
  this.repointBus(bus);
  return bus;
 }
 private addTrack(track:Track,when:number,seek:number,audible:boolean){
  const liveNodes:Live=[];
  for(const clip of trackClips(track)){
   const rate=trackRate({...track,pitchSemitones:clip.pitchSemitones??track.pitchSemitones,effects:clip.effects||track.effects});
   const src=this.ctx.createBufferSource();src.buffer=clip.buffer;src.playbackRate.value=rate;
   const trim=trimNode(this.ctx,track),edge=this.ctx.createGain(),clipFade=this.ctx.createGain();src.connect(edge);edge.connect(clipFade);clipFade.connect(trim);
   const revTaps:{tap:GainNode;rv:EffectState;kind:'reverb'|'spring'}[]=[];
   const mixes=new Map<string,{wet:GainNode;dry:GainNode}>();
   const effected=connectTrackEffects(this.ctx,trim,clip.effects||track.effects,when,this.extras,track.plugins,this.bus?(tap,rv,kind)=>revTaps.push({tap,rv,kind:kind??'reverb'}):undefined,(k,wet,dry)=>mixes.set(k,{wet,dry}));
    const processed=track.kind==='beat'&&this.beatPocketEnabled?applyBeatPocket(this.ctx,effected):effected;
   const gain=this.ctx.createGain();
   const pan=this.ctx.createStereoPanner();pan.pan.value=clip.pan??track.pan;
   const ctxOf=(sec:number)=>when+(sec-seek);
   const volLane=laneOf(track,'volume'),panLane=laneOf(track,'pan');
   // The reverb tap is pre-fader, so a second fader follows the track's level (volume, mute/solo, automation) on its way into the shared reverb.
   let revFader:GainNode|undefined,springFader:GainNode|undefined;
   const reverbTaps=revTaps.filter(r=>r.kind==='reverb'),springTaps=revTaps.filter(r=>r.kind==='spring');
   if(reverbTaps.length&&this.bus){revFader=this.ctx.createGain();for(const r of reverbTaps)r.tap.connect(revFader);revFader.connect(this.revBusFor(reverbTaps[0].rv))}
   if(springTaps.length&&this.bus){springFader=this.ctx.createGain();for(const r of springTaps)r.tap.connect(springFader);springFader.connect(this.springBusFor(springTaps[0].rv))}
   for(const g of [gain,revFader,springFader].filter((x):x is GainNode=>!!x)){
    g.gain.value=audible?track.volume*(clip.volume??1):0;
    if(volLane&&audible){g.gain.value=valueAt(volLane,seek,1)*(clip.volume??1);scheduleLane(g.gain,volLane,v=>v*(clip.volume??1),seek,when,ctxOf)}
   }
   if(panLane){const cp=clip.pan??0;pan.pan.value=Math.max(-1,Math.min(1,cp+valueAt(panLane,seek,0)));scheduleLane(pan.pan,panLane,v=>Math.max(-1,Math.min(1,cp+v)),seek,when,ctxOf)}
   processed.connect(gain);gain.connect(pan);pan.connect(this.bus||this.master);
   const tap=this.sends?tapSends(this.ctx,pan,track,this.sends):undefined;
   const span=startSource(src,when,clip.offsetMs,rate,seek,clipWindow(clip));
   if(!span){src.disconnect();continue}
   edgeFades(edge,span.t0,span.t1);scheduleClipFade(clipFade,clip,span.t0,span.t1,rate,Math.max(0,seek-clip.offsetMs/1000));
   this.sources.push(src);liveNodes.push({clipId:clip.id,mixes,gain,pan,clipVolume:clip.volume??1,clipPan:clip.pan??0,trim,revFader,springFader,sendRev:tap?.sr,sendEcho:tap?.se});
   src.onended=()=>{this.sources=this.sources.filter(s=>s!==src)};
  }
  if(liveNodes.length)this.live.set(track.id,liveNodes);
 }
 /** Starts playback. Resolves false when nothing is audible. */
 /** Fade out and release an old playback session at timeline-clock time `at` (used for seamless graph swaps). */
 private retire(old:{sources:AudioBufferSourceNode[];extras:AudioScheduledSourceNode[];bus?:GainNode;timer?:number},at:number,fade=.02){
  if(old.timer)clearTimeout(old.timer);
  const t=this.ctx.currentTime,a=Math.max(t,at);
  try{if(old.bus){old.bus.gain.cancelScheduledValues(t);old.bus.gain.setValueAtTime(old.bus.gain.value,a);old.bus.gain.linearRampToValueAtTime(0,a+fade)}}catch{}
  window.setTimeout(()=>{for(const x of old.sources){try{x.stop()}catch{}}for(const e of old.extras){try{e.stop()}catch{}}try{old.bus?.disconnect()}catch{}},Math.max(0,(a+fade-t)*1000)+100);
 }
 /** `seamless`: rebuild the graph (effect/pitch changes) WITHOUT a gap: the new graph starts in sync and the old one cross-fades out. */
 async play(tracks:Track[],onEnded?:()=>void,from=0,seamless=false){
  await this.ready();
  const nm=this.native;
   this.beatPocketEnabled=false;   // the automatic EQ dip on the beat is off: nothing is processed unless the user adds it
  // Sends live in the Web Audio graph only (the native mixer plays pre-rendered per-layer stems), so a session that uses them plays through Web Audio.
  const sendsUsed=tracks.some(hasSend)||tracks.some(hasAutomation);   // automation, like sends, plays through Web Audio
  if(this.nativeActive&&sendsUsed){from=this.position();seamless=false;this.stop()}
  if(nm&&!nm.failed&&!sendsUsed&&!this.forceWeb&&!this.editHold&&!this.beatPocketEnabled){
   // Each stem that finishes rendering is folded into the running mix, so native playback never waits for the slowest layer.
   const join=()=>{if(this.nativeActive)void nm.applyMix(this.nativeTracks,this.duration+reverbTail(this.nativeTracks)).catch(()=>{})};
   if(this.nativeActive&&seamless){
    // Effects changed while playing natively: re-render the affected layers in the background, then swap them in.
    this.nativeTracks=tracks;
    this.duration=Math.max(...tracks.map(t=>trackSpan(t).end));
    void nm.prepare(tracks,join).then(ok=>{if(ok&&this.nativeActive)void nm.applyMix(tracks,this.duration+reverbTail(tracks)).catch(()=>{})});
    return true;
   }
   const prep=nm.prepare(tracks,join);
   // A voice must never start silent: wait (briefly) for the vocal stems, and if they cannot be prepared play through Web Audio instead.
   let vocalsOk=nm.vocalsReady(tracks);
   if(!vocalsOk){await Promise.race([prep.catch(()=>false),new Promise<void>(r=>setTimeout(r,isSmoothFx()?9000:3000))]);vocalsOk=nm.vocalsReady(tracks)}
   if(vocalsOk&&await this.startNative(tracks,onEnded,from)){
    // Safety net: if rendering failed outright (nothing is rendering and layers are still missing), continue on Web Audio from here.
    void prep.then(ok=>{
     if(ok||!this.nativeActive||nm.busy||nm.isWarm(this.nativeTracks))return;
     const at=this.position();this.forceWeb=true;this.stop();
     void this.play(tracks,onEnded,at).finally(()=>{this.forceWeb=false});
    });
    return true;
   }
  }
  const swap=seamless&&this.playing&&!this.recording;
  const old=swap?{sources:this.sources,extras:this.extras,bus:this.bus,timer:this.endTimer}:undefined;
  const soloing=tracks.some(t=>t.solo),audibleOf=(t:Track)=>!t.muted&&(!soloing||t.solo);
  if(!tracks.some(audibleOf)){if(old){this.retire(old,this.ctx.currentTime);this.sources=[];this.extras=[];this.live.clear();this.playing=false}else this.stop();return false}
  const tier=perfTier(),buildT0=performance.now();
  // The new graph must be fully built BEFORE its start time, otherwise sources start late, land out of sync and glitch.
  // Lead = tier minimum, grown to cover how long the last graph builds actually took on this device (smoothed, capped).
  const baseLead=tier==='low'?.22:tier==='mid'?.1:.06,lead=Math.min(.9,Math.max(baseLead,this.buildMsAvg*1.6/1000+.03)),when=this.ctx.currentTime+lead;
  const startFrom=swap?this.position()+lead:from;
  if(swap){this.sources=[];this.extras=[];this.live=new Map();this.endTimer=undefined}else this.stop();
  void this.holdAwake();
  // Live load budget: heavy sessions skip decorative effects / extra reverbs in the live graph so audio never stutters (export keeps everything).
  const audible=tracks.filter(audibleOf);
  let load=0;for(const t of audible)for(const c of trackClips(t))load+=effectLoad((c.effects||t.effects) as Record<string,EffectState>);
  // Leave CPU headroom for Android WebView, UI, Bluetooth and system work.
  // Offline export continues to render the complete chain.
  const clipCount=audible.reduce((n,t)=>n+trackClips(t).filter(c=>c.buffer.length>1).length,0);
  const baseLatency=Number(this.ctx.baseLatency)||0;
  const outputLatency=Number((this.ctx as AudioContext&{outputLatency?:number}).outputLatency)||0;
  // A high reported device/output latency is often a sign of a constrained WebView or
  // Bluetooth route. Reduce the live DSP budget before glitches become audible.
  const latencyPenalty=(baseLatency>0.08||outputLatency>0.14)?0.62:(baseLatency>0.04||outputLatency>0.08)?0.8:1;
  const layerPenalty=clipCount>12?0.62:clipCount>8?0.78:clipCount>4?0.9:1;
  const baseLimit=tier==='low'?13:tier==='mid'?27:46;
  const limit=Math.max(isSmoothFx()?5:7,Math.floor(baseLimit*latencyPenalty*layerPenalty*(isSmoothFx()?.6:1)));
  liveLite=load>limit;
  // Convolution reverb is one of the heaviest live nodes. Keep the cap lower on
  // small phones and with many clips; offline export still renders every instance.
  reverbLeft=tier==='low'?1:tier==='mid'?(clipCount>6?2:3):(clipCount>10?3:5);
  // Layer headroom, eased in so adding a layer never clicks.
  this.mixTrimNode.gain.setTargetAtTime(mixTrim(audible.length),this.ctx.currentTime,.05);
  const bus=this.ctx.createGain();bus.connect(this.master);this.bus=bus;
  const hasRev=audible.some(t=>trackClips(t).some(c=>(c.effects||t.effects).reverb?.enabled));
  if(!swap){this.liveRevBuses=new Map();this.liveSpringBuses=new Map()}   // a seamless rebuild keeps the running reverb so adding an effect does not restart the convolver
  this.sends=audible.some(hasSend)?buildSendBuses(this.ctx,bus,this.revBusFor({preset:'Large hall',amount:55} as EffectState)):undefined;
  if(swap){bus.gain.setValueAtTime(0,this.ctx.currentTime);bus.gain.setValueAtTime(0,when);bus.gain.linearRampToValueAtTime(1,when+.02)}
  // every track gets a (possibly silent) source so mute/solo can be toggled live without a restart
  for(const t of tracks)this.addTrack(t,when,startFrom,audibleOf(t));
  {
   const took=performance.now()-buildT0,overran=this.ctx.currentTime>when-.005;
   // Quick to rise (an overrun means the next lead must be much longer), slow to fall.
   this.buildMsAvg=overran?Math.max(took*1.6,this.buildMsAvg):took>this.buildMsAvg?took:this.buildMsAvg*.8+took*.2;
  }
  this.simplified=liveLite||reverbLeft<0;
  this.liveRevTail=reverbTail(tracks.filter(audibleOf))>0;
  this.playing=true;this.startAt=when-startFrom;this.duration=Math.max(...tracks.map(t=>trackSpan(t).end));
  this.endTimer=window.setTimeout(()=>{this.stop();onEnded?.()},Math.max(0,this.duration-startFrom+reverbTail(tracks.filter(audibleOf)))*1000+250);
  if(old)this.retire(old,when);
  return true;
 }
 /** Level + pan of one live clip node: follows the automation lane when the track has one, otherwise the static fader. */
 private applyLiveLevel(node:Live[number],t:Track,audible:boolean){
  const now=this.ctx.currentTime,pos=Math.max(0,now-this.startAt),ctxOf=(sec:number)=>this.startAt+sec;
  const volLane=laneOf(t,'volume'),panLane=laneOf(t,'pan');
  for(const g of [node.gain,node.revFader,node.springFader].filter((x):x is GainNode=>!!x)){   // revFader mirrors the clip fader (feeds the shared reverb)
   if(volLane&&audible)scheduleLane(g.gain,volLane,v=>v*node.clipVolume,pos,now,ctxOf);
   else{this.freeze(g.gain,now);g.gain.setTargetAtTime(audible?t.volume*node.clipVolume:0,now,.02)}
  }
  if(panLane)scheduleLane(node.pan.pan,panLane,v=>Math.max(-1,Math.min(1,node.clipPan+v)),pos,now,ctxOf);
  else{this.freeze(node.pan.pan,now);node.pan.pan.setTargetAtTime(Math.max(-1,Math.min(1,node.clipPan+t.pan)),now,.02)}
 }
 /** Drop pending automation ramps on a param but keep its current value, so switching back to the static fader never jumps. */
 private freeze(p:AudioParam,at:number){
  const hold=(p as AudioParam&{cancelAndHoldAtTime?:(t:number)=>AudioParam}).cancelAndHoldAtTime;
  try{if(typeof hold==='function')hold.call(p,at);else p.cancelScheduledValues(at)}catch{p.cancelScheduledValues(at)}
 }
 /** Apply volume / pan / mute / solo changes to a running session without restarting it. */
 /** Native mix pushes are coalesced: a volume or pan drag sends one update per 40 ms with the latest state, not one per move. */
 private nativeMixTimer?:ReturnType<typeof setTimeout>;
 private scheduleNativeMix(){
  if(this.nativeMixTimer!==undefined)return;
  this.nativeMixTimer=setTimeout(()=>{
   this.nativeMixTimer=undefined;
   if(!this.nativeActive)return;
   void this.native?.applyMix(this.nativeTracks,this.duration+reverbTail(this.nativeTracks)).catch(()=>{});
  },40);
 }
 /** An effect control is moving while audio plays. Native playback plays pre-rendered stems, so a change would only be heard after a re-render.
  * Hop onto the live Web Audio graph at the same position (no render wait) and stay there until the controls rest, then `onRest` hands back to native. */
 async beginLiveEdit(tracks:Track[],onEnded:(()=>void)|undefined,onRest:()=>void,restMs=1400):Promise<boolean>{
  if(this.recording)return false;
  clearTimeout(this.editTimer);
  this.editTimer=setTimeout(()=>{this.editHold=false;if(this.playing&&!this.recording)onRest()},restMs);
  if(this.editHold)return false;
  this.editHold=true;
  if(this.nativeActive){const at=this.position();this.stop();await this.play(tracks,onEnded,at);return true}
  return false;
 }
 updateLive(tracks:Track[]){
  if(this.nativeActive){this.nativeTracks=tracks;this.scheduleNativeMix();return}
  if(!this.playing)return;
  const soloing=tracks.some(t=>t.solo);
  for(const t of tracks){
   const n=this.live.get(t.id);if(!n)continue;
   const audible=!t.muted&&(!soloing||t.solo);
   for(const node of n){node.trim.gain.setTargetAtTime(dbToGain(clamp(t.trimDb||0,-24,12)),this.ctx.currentTime,.02);node.sendRev?.gain.setTargetAtTime(clamp(t.sendReverb||0,0,100)/100*SEND_SCALE,this.ctx.currentTime,.03);node.sendEcho?.gain.setTargetAtTime(clamp(t.sendEcho||0,0,100)/100*SEND_SCALE,this.ctx.currentTime,.03);this.applyLiveLevel(node,t,audible);
    const eff=(trackClips(t).find(c=>c.id===node.clipId)?.effects||t.effects) as Record<string,EffectState>;
    if(node.mixes)for(const [k,m] of node.mixes){const v=eff[k];if(!v||!v.enabled)continue;const mx=clamp(v.mix/100,0,1),now=this.ctx.currentTime;m.wet.gain.setTargetAtTime(k==='reverb'?mx*(.65+v.amount/180):mx,now,.012);m.dry.gain.setTargetAtTime(1-mx,now,.012)}}
  }
 }
 stop(){
  if(this.nativeActive||(this.nativeIdleClock&&!this.nativeRec)){this.nativeTracks=[];this.nativeActive=false;this.nativeIdleClock=false;this.playing=false;void this.native?.halt()}
  if(this.endTimer)clearTimeout(this.endTimer);this.endTimer=undefined;
  // Fade the whole session bus out over ~20 ms and release the nodes shortly after, instead of cutting the sources mid-waveform.
  const old={sources:this.sources,extras:this.extras,bus:this.bus};
  this.sources=[];this.extras=[];this.live.clear();this.playing=false;this.sends=undefined;this.liveRevBuses=new Map();this.liveSpringBuses=new Map();this.bus=undefined;
  if(old.bus)this.retire(old,this.ctx.currentTime,this.liveRevTail&&!this.recording?.4:.02);
  else{for(const s of old.sources){try{s.stop()}catch{}}for(const e of old.extras){try{e.stop()}catch{}}}
  if(!this.recording)this.releaseAwake();
 }
 /** Validated offline frame count for a session. Offline rendering allocates the full stereo mix in memory, so
  * unusually long sessions are refused instead of letting a phone tab or WebView be killed by OOM. */
 private sessionFrames(tracks:Track[],rate:number){
  if(!tracks.length)throw new Error('Nothing to render');
  const duration=Math.max(...tracks.map(t=>trackSpan(t).end));
  if(!Number.isFinite(duration)||duration<=0||duration>8*60)throw new Error('Session is too long to render safely on this device');
  const frameCount=Math.ceil((duration+Math.max(2.5,reverbTail(tracks)))*rate);
  if(!Number.isSafeInteger(frameCount)||frameCount>rate*8*60+rate*12)throw new Error('Render size exceeds the safe limit');
  return frameCount;
 }
 /** Connect every clip of one track (effects -> level -> pan) into `dest`. Shared by mix and stem rendering so both sound identical. */
 private wireTrack(off:OfflineAudioContext,t:Track,dest:AudioNode,sends?:SendBuses,beatPocket=false){
  for(const clip of trackClips(t)){
   const r=trackRate({...t,pitchSemitones:clip.pitchSemitones??t.pitchSemitones,effects:clip.effects||t.effects});
   const src=off.createBufferSource();src.buffer=clip.buffer;src.playbackRate.value=r;
   const stoppables:AudioScheduledSourceNode[]=[];
   const trim=trimNode(off,t),edge=off.createGain(),clipFade=off.createGain();src.connect(edge);edge.connect(clipFade);clipFade.connect(trim);
   const effected=connectTrackEffects(off,trim,clip.effects||t.effects,0,stoppables,t.plugins);
    const processed=t.kind==='beat'&&beatPocket?applyBeatPocket(off,effected):effected;
   const gain=off.createGain();gain.gain.value=t.muted?0:t.volume*(clip.volume??1);
   const pan=off.createStereoPanner();pan.pan.value=clip.pan??t.pan;
   const volLane=laneOf(t,'volume'),panLane=laneOf(t,'pan'),ident=(sec:number)=>sec;
   if(volLane&&!t.muted)scheduleLane(gain.gain,volLane,v=>v*(clip.volume??1),0,0,ident);
   if(panLane){const cp=clip.pan??0;scheduleLane(pan.pan,panLane,v=>Math.max(-1,Math.min(1,cp+v)),0,0,ident)}
   processed.connect(gain);gain.connect(pan);pan.connect(dest);
   if(sends)tapSends(off,pan,t,sends);
   const span=startSource(src,0,clip.offsetMs,r,0,clipWindow(clip));if(span){edgeFades(edge,span.t0,span.t1);scheduleClipFade(clipFade,clip,span.t0,span.t1,r,Math.max(0,-clip.offsetMs/1000));}
  }
 }
 /** Render each track on its own, all the same length so they line up in a DAW. Stems are post-fader and post-layer-trim
  * (summing them gives the mix before the glue compressor, master EQ and limiter). They are handed to `onStem` one at a time
  * so only one stereo render is in memory at once. */
 async renderStems(tracks:Track[],sampleRate:44100|48000,onStem:(track:Track,buffer:AudioBuffer,index:number)=>Promise<void>|void,opts?:RenderOptions){
  const frames=this.sessionFrames(tracks,sampleRate);
  const level=MASTER_FADER*mixTrim(tracks.filter(t=>!t.muted).length);
  for(const [i,t] of tracks.entries()){
   const off=new OfflineAudioContext(2,frames,sampleRate),g=off.createGain();g.gain.value=level;g.connect(off.destination);
   const sends=hasSend(t)&&!t.muted?buildSendBuses(off,g):undefined;
   this.wireTrack(off,t,g,sends);
   let rendered=await renderInChunks(off,opts,i/tracks.length,1/tracks.length);if(t.volume>1)rendered=limitBuffer(this.ctx,rendered,.98);fadeEnds(rendered,.002,.02);
   await onStem(t,rendered,i);
  }
 }
 async renderMix(tracks:Track[],sampleRate:44100|48000=48000,mastering?:{targetLufs?:number;truePeakCeilingDbTP?:number;bypass?:boolean},opts?:RenderOptions){
  const rate=sampleRate;
  const frameCount=this.sessionFrames(tracks,rate);
  const off=new OfflineAudioContext(2,frameCount,rate);
  // Same topology and settings as the live graph: master fader -> layer trim -> glue compressor -> master EQ.
  // The limiter is the same worklet, run as a second pass below so loudness targeting can iterate without re-rendering tracks.
  const master=off.createGain();master.gain.value=MASTER_FADER;
  const trim=off.createGain();trim.gain.value=mixTrim(tracks.filter(t=>!t.muted).length);
  const mb=new MasterBus(off,false,this.masterBus.eq,this.masterBus.limiter);
  master.connect(trim);trim.connect(mb.input);mb.output.connect(off.destination);
  const sends=tracks.some(t=>hasSend(t)&&!t.muted)?buildSendBuses(off,master):undefined;
  for(const t of tracks)this.wireTrack(off,t,master,sends);
  const pre=await renderInChunks(off,opts,0,.85);
  // Review/preview/export without mastering: the mix is passed through untouched (no loudness target, no limiter).
  if(mastering?.bypass){fadeEnds(pre,.002,.02);opts?.onProgress?.(1);this.lastMaster=undefined;return pre}
  const ceilingDb=Math.min(0,mastering?.truePeakCeilingDbTP??this.masterBus.limiter.ceilingDb);
  const cfg={...this.masterBus.limiter,ceilingDb};
  let engine:'worklet'|'js'='worklet';
  const limit=async(gainDb:number):Promise<AudioBuffer>=>{
   if(opts?.signal?.aborted)throw new RenderCancelled();
   opts?.onProgress?.(.9);
   const viaWorklet=await limitOffline(pre,gainDb,cfg);
   if(viaWorklet)return viaWorklet;
   // AudioWorklet unavailable offline: fall back to the JS look-ahead limiter (sample-peak based, so keep a little extra margin).
   engine='js';
   const g=Math.pow(10,gainDb/20),gained=this.ctx.createBuffer(2,pre.length,pre.sampleRate);
   for(let c=0;c<2;c++){const s=pre.getChannelData(c),d=gained.getChannelData(c);for(let i=0;i<s.length;i++)d[i]=s[i]*g}
   return limitBuffer(this.ctx,gained,Math.pow(10,(ceilingDb-.3)/20));
  };
  const result:MasterResult<AudioBuffer>=await masterToTarget(pre,{targetLufs:mastering?.targetLufs,ceilingDbTP:ceilingDb},limit);
  this.lastMaster={lufsBefore:result.before.integratedLufs,lufs:result.report.integratedLufs,truePeakDbTP:result.report.truePeakDbTP,gainDb:result.gainDb,passes:result.passes,capped:result.capped,limiter:engine};
  fadeEnds(result.buffer,.002,.02);opts?.onProgress?.(1);
  return result.buffer;
 }
 dispose(){this.stop();this.meter.dispose();this.masterBus.dispose();void this.native?.shutdown();this.stream?.getTracks().forEach(t=>t.stop());void this.ctx.close()}
}

/** Pitch-shift a buffer while preserving its exact duration using windowed overlap-add.
 * This keeps generated harmony syllables on the same timeline as the source take. */
export function pitchShiftAligned(ctx:BaseAudioContext,source:AudioBuffer,semitones:number):AudioBuffer{
 const ratio=Math.pow(2,semitones/12),length=source.length,rate=source.sampleRate;
 if(Math.abs(semitones)<.001){const copy=ctx.createBuffer(source.numberOfChannels,length,rate);for(let c=0;c<source.numberOfChannels;c++)copy.getChannelData(c).set(source.getChannelData(c));return copy}
 const out=ctx.createBuffer(source.numberOfChannels,length,rate),windowSize=1024,hop=256,search=72;
 for(let ch=0;ch<source.numberOfChannels;ch++){
  const input=source.getChannelData(ch),shortLength=Math.max(windowSize,Math.ceil(length/ratio)),short=new Float32Array(shortLength);
  for(let i=0;i<shortLength;i++){const pos=i*ratio,a=Math.min(input.length-1,Math.floor(pos)),b=Math.min(input.length-1,a+1),f=pos-a;short[i]=input[a]*(1-f)+input[b]*f}
  const dst=out.getChannelData(ch),weight=new Float32Array(length);
  let previous=-1;
  for(let outPos=0,frame=0;outPos<length;outPos+=hop,frame++){
   const expected=Math.round(frame*hop/ratio);let chosen=Math.max(0,Math.min(short.length-windowSize,expected));
   if(previous>=0){let best=-Infinity;const lo=Math.max(0,expected-search),hi=Math.min(short.length-windowSize,expected+search);for(let candidate=lo;candidate<=hi;candidate+=4){let corr=0;for(let j=0;j<Math.min(128,windowSize-hop);j+=4)corr+=dst[outPos+j]*short[candidate+j];if(corr>best){best=corr;chosen=candidate}}}
   const count=Math.min(windowSize,length-outPos,short.length-chosen);if(count<=0)break;
   for(let j=0;j<count;j++){const w=.5-.5*Math.cos(2*Math.PI*j/(windowSize-1));dst[outPos+j]+=short[chosen+j]*w;weight[outPos+j]+=w}
   previous=chosen;
  }
  for(let i=0;i<length;i++)dst[i]=weight[i]>.0001?dst[i]/weight[i]:0;
 }
 return out;
}

const channelsOf=(b:AudioBuffer)=>Array.from({length:b.numberOfChannels},(_,i)=>b.getChannelData(i));
const toBuffer=(ctx:BaseAudioContext,chans:Float32Array[],sr:number):AudioBuffer=>{const out=ctx.createBuffer(chans.length,chans[0].length,sr);chans.forEach((c,i)=>out.copyToChannel(c as Float32Array<ArrayBuffer>,i));return out};
/** Persistent background workers keep expensive audio work away from the UI thread. */
type WorkerKind='vocal'|'wav';
/** What audio.worker.ts posts back: rendered channels for vocal jobs, an encoded file for wav jobs, or an error. */
type WorkerReply={jobId?:number;error?:string;channels?:ArrayBuffer[];wav?:ArrayBuffer;key?:{key:string;scale:'Major'|'Minor'};measure?:{level:number;brightness:number}};
const workerSlots:Record<WorkerKind,{worker?:Worker;nextId:number;pending:Map<number,{resolve:(value:WorkerReply)=>void;reject:(reason:Error)=>void}>}>={vocal:{nextId:1,pending:new Map()},wav:{nextId:1,pending:new Map()}};
function dispatchAudioWorker(kind:WorkerKind,payload:Record<string,unknown>,transfer:ArrayBuffer[]):Promise<WorkerReply>{
 const slot=workerSlots[kind];if(!slot.worker){const w=new Worker(new URL('./audio.worker.ts',import.meta.url),{type:'module'});slot.worker=w;
  w.onmessage=(e:MessageEvent<WorkerReply>)=>{const id=e.data?.jobId,job=id===undefined?undefined:slot.pending.get(id);if(id===undefined||!job)return;slot.pending.delete(id);if(e.data?.error)job.reject(new Error(e.data.error));else job.resolve(e.data)};
  w.onerror=e=>{for(const job of slot.pending.values())job.reject(new Error(e.message||'Audio worker failed'));slot.pending.clear();slot.worker=undefined};
 }
 const id=slot.nextId++;return new Promise((resolve,reject)=>{slot.pending.set(id,{resolve,reject});try{slot.worker!.postMessage({...payload,jobId:id},transfer)}catch(e){slot.pending.delete(id);reject(e instanceof Error?e:new Error('Could not start background audio processing'))}});
}
function runVocalWorker(payload:{type:'harmony'|'harmonize'|'autotune'|'shift'|'steady'|'level'|'polish'|'limit'|'clean'|'repair'|'levelLimit';clean?:number;power?:number;width?:number;semitones?:number;degrees?:number;octaves?:number;align?:boolean;fixed?:boolean;channels:Float32Array[];sampleRate:number;voices?:readonly (readonly [string,number,number,number])[];key?:string;scale?:string;strength?:number;retuneSpeedMs?:number}){
 return dispatchAudioWorker('vocal',payload as unknown as Record<string,unknown>,payload.channels.map(c=>c.buffer as ArrayBuffer)).then(e=>(e.channels??[]).map(b=>new Float32Array(b)));
}
export async function renderHarmonyStackAsync(ctx:BaseAudioContext,source:AudioBuffer,voices:readonly (readonly [string,number,number,number])[]):Promise<AudioBuffer>{
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'harmony',channels,sampleRate:source.sampleRate,voices});
 const out=ctx.createBuffer(2,source.length,source.sampleRate);out.copyToChannel(rendered[0],0);out.copyToChannel(rendered[1]||rendered[0],1);return out;
}
/** How one harmony voice is built from the lead take. `key`: follow the melody inside the song's key (`degrees` scale steps, +2 = a third above,
 *  plus `octaves`). `fixed`: move every note by the same `semitones`, whatever the key. */
export type HarmonyVoiceSpec={mode:'key';key:string;scale:string;degrees:number;octaves:number;semitones:number}|{mode:'fixed';semitones:number};
/** Renders ONE harmony voice of `source` as its own buffer. The result has exactly the source's length and sample rate and is time-locked to it
 *  (syllables start and stop with the original), so placing it on a track at the source clip's offset keeps it on top of the original take.
 *  It is mono on purpose: the voice's position in the stereo field is the track's pan, and mono halves the memory of a big stack. */
export async function harmonyVoiceBuffer(ctx:BaseAudioContext,source:AudioBuffer,voice:HarmonyVoiceSpec):Promise<AudioBuffer>{
 const n=source.length,mono=new Float32Array(n),chs=source.numberOfChannels;
 for(let c=0;c<chs;c++){const d=source.getChannelData(c);for(let i=0;i<n;i++)mono[i]+=d[i]/chs}
 const payload=voice.mode==='key'
  ?{type:'harmonize' as const,channels:[mono],sampleRate:source.sampleRate,key:voice.key,scale:voice.scale,degrees:voice.degrees,octaves:voice.octaves,semitones:voice.semitones}
  :{type:'harmonize' as const,channels:[mono],sampleRate:source.sampleRate,fixed:true,semitones:voice.semitones};
 const rendered=await runVocalWorker(payload);
 const out=ctx.createBuffer(1,n,source.sampleRate);out.copyToChannel(rendered[0]??mono,0);return out;
}
/** Constant pitch shift of a buffer (length and timing kept). Used by the Voice effects. */
export async function pitchShiftBuffer(ctx:BaseAudioContext,source:AudioBuffer,semitones:number):Promise<AudioBuffer>{
 if(!semitones)return source;
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'shift',channels,sampleRate:source.sampleRate,semitones});
 const out=ctx.createBuffer(source.numberOfChannels,source.length,source.sampleRate);rendered.forEach((c,i)=>out.copyToChannel(c,i));return out;
}
export async function autoTuneBuffer(ctx:BaseAudioContext,source:AudioBuffer,key:string,scale:string,strength=72,retuneSpeedMs=55):Promise<AudioBuffer>{
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'autotune',channels,sampleRate:source.sampleRate,key,scale,strength,retuneSpeedMs});
 const out=ctx.createBuffer(source.numberOfChannels,source.length,source.sampleRate);rendered.forEach((c,i)=>out.copyToChannel(c,i));return out;
}

/** Vocal leveler: turns loud words down and quiet words up toward one loudness (overall level kept, noise never lifted). Runs in the worker. `amount` 0-100. */
export async function levelVoiceBuffer(ctx:BaseAudioContext,source:AudioBuffer,amount=80):Promise<AudioBuffer>{
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'level',channels,sampleRate:source.sampleRate,strength:amount});
 const out=ctx.createBuffer(source.numberOfChannels,source.length,source.sampleRate);rendered.forEach((c,i)=>out.copyToChannel(c,i));return out;
}

/** Removes vocal shake: smooths pitch wobble and loudness wobble inside each note without snapping to a key. Runs in the worker. */
export async function steadyVoiceBuffer(ctx:BaseAudioContext,source:AudioBuffer,amount=80):Promise<AudioBuffer>{
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'steady',channels,sampleRate:source.sampleRate,strength:amount});
 const out=ctx.createBuffer(source.numberOfChannels,source.length,source.sampleRate);rendered.forEach((c,i)=>out.copyToChannel(c,i));return out;
}

export type WavBitDepth=16|24|32;
export async function audioBufferToWavAsync(buffer:AudioBuffer,options:{bitDepth?:WavBitDepth}={}):Promise<Blob>{
 const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>new Float32Array(buffer.getChannelData(i)));
 const bitDepth=options.bitDepth??16;
 return dispatchAudioWorker('wav',{type:'wav',channels:channels.map(c=>c.buffer),sampleRate:buffer.sampleRate,bitDepth},channels.map(c=>c.buffer)).then(e=>new Blob([e.wav??new ArrayBuffer(0)],{type:'audio/wav'}));
}
export function audioBufferToWav(buffer:AudioBuffer,options:{bitDepth?:WavBitDepth}={}){
 const channels=buffer.numberOfChannels,samples=buffer.length,rate=buffer.sampleRate,bits=options.bitDepth??16,bytes=bits/8,block=channels*bytes,dataSize=samples*block;
 const ab=new ArrayBuffer(44+dataSize),v=new DataView(ab);
 const str=(o:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
 str(0,'RIFF');v.setUint32(4,36+dataSize,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,bits===32?3:1,true);v.setUint16(22,channels,true);
 v.setUint32(24,rate,true);v.setUint32(28,rate*block,true);v.setUint16(32,block,true);v.setUint16(34,bits,true);str(36,'data');v.setUint32(40,dataSize,true);
 const data=Array.from({length:channels},(_,c)=>buffer.getChannelData(c));let at=44;
 for(let i=0;i<samples;i++)for(let c=0;c<channels;c++){
  const raw=data[c][i],finite=Number.isFinite(raw)?raw:0;
  if(bits===32){v.setFloat32(at,finite,true);at+=4}
  else {const x=Math.max(-1,Math.min(1,finite));
   if(bits===24){const d=(Math.random()-Math.random())/8388608,q=Math.max(-8388608,Math.min(8388607,Math.round((x+d)*8388607)));v.setUint8(at,q&255);v.setUint8(at+1,(q>>8)&255);v.setUint8(at+2,(q>>16)&255);at+=3}
   else {const d=(Math.random()-Math.random())/32768,q=Math.max(-32768,Math.min(32767,Math.round((x+d)*32767)));v.setInt16(at,q,true);at+=2}
  }
 }
 return new Blob([ab],{type:'audio/wav'});
}
/** Min/max peaks for drawing a real waveform. Cached per buffer. */
const peakCache=new WeakMap<AudioBuffer,Map<number,Float32Array>>();
export function getPeaks(buffer:AudioBuffer,bins:number){
 let m=peakCache.get(buffer);if(!m){m=new Map();peakCache.set(buffer,m)}
 const hit=m.get(bins);if(hit)return hit;
 const out=new Float32Array(bins),ch=buffer.getChannelData(0),step=Math.max(1,Math.floor(ch.length/bins));
 for(let b=0;b<bins;b++){let max=0;const from=b*step,to=Math.min(ch.length,from+step),stride=Math.max(1,Math.floor((to-from)/64));for(let i=from;i<to;i+=stride){const a=Math.abs(ch[i]);if(a>max)max=a}out[b]=max}
 if(m.size>=8)m.delete(m.keys().next().value!);   // pinch-zoom asks for many widths
 m.set(bins,out);return out;
}

/** In-place-safe linear/curved fade on a copy of the buffer. Durations in seconds. */
export function fadeBuffer(ctx:BaseAudioContext,src:AudioBuffer,fadeInSec:number,fadeOutSec:number):AudioBuffer{
 const out=ctx.createBuffer(src.numberOfChannels,src.length,src.sampleRate);
 const inN=Math.min(src.length,Math.floor(Math.max(0,fadeInSec)*src.sampleRate)),outN=Math.min(src.length,Math.floor(Math.max(0,fadeOutSec)*src.sampleRate));
 for(let c=0;c<src.numberOfChannels;c++){
  const d=out.getChannelData(c);d.set(src.getChannelData(c));
  for(let i=0;i<inN;i++){const f=i/inN;d[i]*=f*f*(3-2*f)}
  for(let i=0;i<outN;i++){const f=i/outN;d[src.length-1-i]*=f*f*(3-2*f)}
 }
 return out;
}

function fftInPlace(re:Float32Array,im:Float32Array,inverse:boolean){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){const tr=re[i];re[i]=re[j];re[j]=tr;const ti=im[i];im[i]=im[j];im[j]=ti}}
 for(let len=2;len<=n;len<<=1){
  const ang=2*Math.PI/len*(inverse?1:-1),wr=Math.cos(ang),wi=Math.sin(ang);
  for(let i=0;i<n;i+=len){let cr=1,ci=0;for(let k=0;k<len/2;k++){const a=i+k,b=a+len/2,xr=re[b]*cr-im[b]*ci,xi=re[b]*ci+im[b]*cr;re[b]=re[a]-xr;im[b]=im[a]-xi;re[a]+=xr;im[a]+=xi;const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t}}
 }
 if(inverse)for(let i=0;i<n;i++){re[i]/=n;im[i]/=n}
}

/** De-esser for one clip: the same sibilance control the effect rack uses, rendered into the clip. `amount` is 0-100. The compressor's ~6 ms look-ahead is trimmed so the clip keeps its timing. */
export async function deEssBuffer(ctx:BaseAudioContext,src:AudioBuffer,amount=50,preset='Soft S control'):Promise<AudioBuffer>{
 const lat=Math.round(.006*src.sampleRate),fx=defaultEffects();
 fx.deesser={...fx.deesser,enabled:true,amount:clamp(amount,0,100),mix:100,preset};
 const off=new OfflineAudioContext(src.numberOfChannels,src.length+lat,src.sampleRate),s=off.createBufferSource();
 s.buffer=src;connectTrackEffects(off,s,fx).connect(off.destination);s.start();
 const r=await off.startRendering(),out=ctx.createBuffer(src.numberOfChannels,src.length,src.sampleRate);
 for(let c=0;c<src.numberOfChannels;c++)out.getChannelData(c).set(r.getChannelData(c).subarray(lat,lat+src.length));
 return out;
}

/** Spectral-gate noise reduction. The noise profile is learned from the quietest
 * frames of the clip itself, then subtracted per frequency bin with time/frequency smoothing.
 * 2048-point frames (hop 512) keep vocal harmonics intact; the gain floor stays in 0.20-0.38 so consonants and tails are
 * never gated to nothing (that is what made the old 1024/256 version sound watery and robotic). */
export async function denoiseBuffer(ctx:BaseAudioContext,src:AudioBuffer,strength=0.65):Promise<AudioBuffer>{
 const N=2048,hop=512,bins=N/2+1,win=new Float32Array(N);
 for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/N);
 const out=ctx.createBuffer(src.numberOfChannels,src.length,src.sampleRate);
 // Stronger suppression at high settings while retaining a protective floor for voiced harmonics.
 const alpha=1.45+strength*3.15,floor=Math.max(.10,Math.min(.34,.34-strength*.24));
 for(let ch=0;ch<src.numberOfChannels;ch++){
  const x=src.getChannelData(ch),len=x.length,padded=len+N*2,sig=new Float32Array(padded);sig.set(x,N);
  const frames=Math.max(1,Math.floor((padded-N)/hop)+1);
  const re=new Float32Array(N),im=new Float32Array(N);
  const mags:Float32Array[]=new Array(frames),energy=new Float32Array(frames);
  const forward=(f:number)=>{const o=f*hop;for(let i=0;i<N;i++){re[i]=sig[o+i]*win[i];im[i]=0}fftInPlace(re,im,false)};
  for(let f=0;f<frames;f++){
   forward(f);const m=new Float32Array(bins);let e=0;for(let k=0;k<bins;k++){m[k]=Math.hypot(re[k],im[k]);e+=m[k]*m[k]}mags[f]=m;energy[f]=e;
   if(f%120===119)await new Promise(r=>setTimeout(r,0));
  }
  const order=Array.from(energy.keys()).sort((a,b)=>energy[a]-energy[b]),use=Math.max(3,Math.floor(frames*.12));
  const noise=new Float32Array(bins);for(let j=0;j<use;j++){const m=mags[order[Math.min(order.length-1,j)]];for(let k=0;k<bins;k++)noise[k]+=m[k]/use}
  const acc=new Float32Array(padded),norm=new Float32Array(padded),prevGain=new Float32Array(bins).fill(1),gain=new Float32Array(bins);
  for(let f=0;f<frames;f++){
   forward(f);const m=mags[f];
   for(let k=0;k<bins;k++){const g=m[k]>1e-9?1-alpha*noise[k]/m[k]:0;gain[k]=Math.max(floor,Math.min(1,g))}
   for(let k=0;k<bins;k++){const s=(gain[Math.max(0,k-1)]+gain[k]*2+gain[Math.min(bins-1,k+1)])/4,t=s<prevGain[k]?s:prevGain[k]*.6+s*.4;prevGain[k]=t;re[k]*=t;im[k]*=t;if(k>0&&k<N/2){re[N-k]=re[k];im[N-k]=-im[k]}}
   im[0]=0;im[N/2]=0;fftInPlace(re,im,true);
   const o=f*hop;for(let i=0;i<N;i++){acc[o+i]+=re[i]*win[i];norm[o+i]+=win[i]*win[i]}
   if(f%120===119)await new Promise(r=>setTimeout(r,0));
  }
  const d=out.getChannelData(ch);for(let i=0;i<len;i++){const n=norm[i+N];d[i]=n>1e-6?acc[i+N]/n:0}
 }
 return out;
}

/** Automatic denoise strength for a fresh take from its measured noise floor (noiseDb, see voiceFeatures).
 * Returns null (skip denoise completely) for clean takes (< -52 dB); otherwise 0.28 (just above clean) to 0.58 (very noisy). */
export function autoDenoiseStrength(noiseDb:number):number|null{
 if(!Number.isFinite(noiseDb))return .32;
 if(noiseDb<-52)return null;
 return clamp(.28+((noiseDb+52)/22)*.3,.28,.58);
}
/** Measures the take first, then denoises only as much as it needs (or not at all). */
export async function autoDenoiseBuffer(ctx:BaseAudioContext,src:AudioBuffer):Promise<AudioBuffer>{
 let strength:number|null=.32;try{strength=autoDenoiseStrength(analyseVoiceBuffer(src).noiseDb)}catch{}
 return strength===null?src:denoiseBuffer(ctx,src,strength);
}

/** Studio-style tidy-up for a raw take: remove DC offset, then a smooth downward expander that
 * lowers the room/breath floor between phrases without chopping word tails. Threshold is learned from the take. */
export function cleanVoiceBuffer(ctx:BaseAudioContext,src:AudioBuffer):AudioBuffer{
 return toBuffer(ctx,cleanVoiceChannels(channelsOf(src),src.sampleRate),src.sampleRate);
}

/** Transparent look-ahead peak limiter (3 ms look-ahead, 120 ms release, channel-linked). Replaces waveshaping
 * soft-clip so loud notes are turned down smoothly instead of being distorted. Runs on the calling thread: use the Async version on long takes. */
export function limitBuffer(ctx:BaseAudioContext,src:AudioBuffer,ceiling=.89):AudioBuffer{
 return toBuffer(ctx,limitChannels(channelsOf(src),src.sampleRate,ceiling),src.sampleRate);
}

/** Seconds into the buffer where the voice first starts (first window clearly above the take's noise floor), or 0. */
export function voiceOnsetSeconds(src:AudioBuffer):number{
 const x=src.getChannelData(0),sr=src.sampleRate,win=Math.max(64,Math.floor(sr*.01)),r:number[]=[];
 for(let o=0;o+win<=x.length;o+=win){let e=0;for(let i=o;i<o+win;i++)e+=x[i]*x[i];r.push(Math.sqrt(e/win))}
 if(r.length<4)return 0;
 const sorted=[...r].sort((a,b)=>a-b),floor=sorted[Math.floor(sorted.length*.1)],loud=sorted[Math.floor(sorted.length*.95)];
 if(loud<.004)return 0;
 const thr=Math.max(.004,floor*4,loud*.08);
 // require 3 consecutive windows above threshold so a click or breath does not count as the start
 for(let i=0;i+2<r.length;i++)if(r[i]>=thr&&r[i+1]>=thr&&r[i+2]>=thr)return i*win/sr;
 return 0;
}
/** Copy of a buffer starting at `fromSec`. */
export function sliceFrom(ctx:BaseAudioContext,src:AudioBuffer,fromSec:number):AudioBuffer{
 const from=Math.max(0,Math.min(src.length-1,Math.floor(fromSec*src.sampleRate)));
 if(!from)return src;
 const out=ctx.createBuffer(src.numberOfChannels,src.length-from,src.sampleRate);
 for(let c=0;c<src.numberOfChannels;c++)out.getChannelData(c).set(src.getChannelData(c).subarray(from));
 return out;
}

/** Loudness (RMS, 0..1) of the active part of a buffer: quiet gaps and silence are ignored so sparse vocals and full beats compare fairly. */
export function activeLevel(src:AudioBuffer):number{
 const sr=src.sampleRate,win=Math.max(64,Math.floor(sr*.02)),ch=src.numberOfChannels,r:number[]=[];
 for(let o=0;o+win<=src.length;o+=win){let e=0;for(let c=0;c<ch;c++){const x=src.getChannelData(c);for(let i=o;i<o+win;i++)e+=x[i]*x[i]}r.push(e/(win*ch))}
 if(!r.length)return 0;
 const s=[...r].sort((a,b)=>a-b),loud=s[Math.floor(s.length*.95)];if(loud<=1e-8)return 0;
 const thr=Math.max(4e-6,loud*.04);let sum=0,n=0;for(const v of r)if(v>=thr){sum+=v;n++}
 return n?Math.sqrt(sum/n):0;
}
/** Rough tone measure: high-frequency energy relative to total (small = dull / muffled, large = bright / harsh). */
export function spectralBrightness(src:AudioBuffer):number{
 const x=src.getChannelData(0);let d=0,e=0;for(let i=1;i<x.length;i++){const a=x[i]-x[i-1];d+=a*a;e+=x[i]*x[i]}
 return e>1e-9?d/e:0.08;
}
/** Estimates the musical key of an instrumental (chroma + Krumhansl-Schmuckler profiles). */
export function detectKey(src:AudioBuffer):{key:string;scale:'Major'|'Minor'}{
 return detectKeyChannels(channelsOf(src),src.sampleRate);
}

/**
 * Fixes a raw phone/laptop mic take before anything else touches it: rebuilds clipped peaks (distortion from a hot
 * input), removes DC offset and rumble, adds low-end body that small mics lack and tames the harsh 3 kHz band that
 * cheap mics exaggerate. Returns the share of clipped samples so the UI can tell the person to back off the mic.
 */
export function repairVoiceBuffer(ctx:BaseAudioContext,src:AudioBuffer):{buffer:AudioBuffer;clipped:number;bassBoostDb:number}{
 const r=repairVoiceChannels(channelsOf(src),src.sampleRate);
 return{buffer:toBuffer(ctx,r.channels,src.sampleRate),clipped:r.clipped,bassBoostDb:r.bassBoostDb};
}

// ---- Background (worker) versions: same maths as the functions above, but off the UI thread so a long take never freezes the screen ----
const channelCopies=(src:AudioBuffer)=>Array.from({length:src.numberOfChannels},(_,i)=>new Float32Array(src.getChannelData(i)));
export async function limitBufferAsync(ctx:BaseAudioContext,src:AudioBuffer,ceiling=.89):Promise<AudioBuffer>{
 return toBuffer(ctx,await runVocalWorker({type:'limit',channels:channelCopies(src),sampleRate:src.sampleRate,strength:ceiling}),src.sampleRate);
}
export async function cleanVoiceBufferAsync(ctx:BaseAudioContext,src:AudioBuffer):Promise<AudioBuffer>{
 return toBuffer(ctx,await runVocalWorker({type:'clean',channels:channelCopies(src),sampleRate:src.sampleRate}),src.sampleRate);
}
export async function repairVoiceBufferAsync(ctx:BaseAudioContext,src:AudioBuffer):Promise<AudioBuffer>{
 return toBuffer(ctx,await runVocalWorker({type:'repair',channels:channelCopies(src),sampleRate:src.sampleRate}),src.sampleRate);
}
/** Loud-and-limited pass used by Auto Clean (gain to a strong level, then look-ahead limit). */
export async function levelAndLimitBufferAsync(ctx:BaseAudioContext,src:AudioBuffer,ceiling=.89):Promise<AudioBuffer>{
 return toBuffer(ctx,await runVocalWorker({type:'levelLimit',channels:channelCopies(src),sampleRate:src.sampleRate,strength:ceiling}),src.sampleRate);
}
/** Musical key of a (possibly long) instrumental, computed in the background. */
export async function detectKeyAsync(src:AudioBuffer):Promise<{key:string;scale:'Major'|'Minor'}>{
 const r=await (()=>{const channels=channelCopies(src);return dispatchAudioWorker('vocal',{type:'detectKey',channels,sampleRate:src.sampleRate},channels.map(c=>c.buffer as ArrayBuffer))})();
 if(!r.key)throw new Error('Key detection failed');return r.key;
}
/** Active loudness and brightness of a buffer, measured in the background. */
export async function measureBufferAsync(src:AudioBuffer):Promise<{level:number;brightness:number}>{
 const r=await (()=>{const channels=channelCopies(src);return dispatchAudioWorker('vocal',{type:'measure',channels,sampleRate:src.sampleRate},channels.map(c=>c.buffer as ArrayBuffer))})();
 return r.measure??{level:0,brightness:.08};
}

/** Vocal polish for a finished take: cleanup between phrases, power (parallel compression + level) and stereo width.
 * Runs after pitch correction. Pure DSP lives in vocalPro.ts; this only converts AudioBuffers. */
/** Vocal polish (clean, power, width) on the audio worker, so a long take never freezes the UI. Input is copied, as for the other worker jobs. */
export async function polishVocalBuffer(ctx:BaseAudioContext,src:AudioBuffer,opts:{clean?:number;power?:number;width?:number}={}):Promise<AudioBuffer>{
 const channels=Array.from({length:src.numberOfChannels},(_,i)=>new Float32Array(src.getChannelData(i)));
 const rendered=await runVocalWorker({type:'polish',channels,sampleRate:src.sampleRate,clean:opts.clean??.7,power:opts.power??.6,width:opts.width??.6});
 const out=ctx.createBuffer(rendered.length,rendered[0].length,src.sampleRate);rendered.forEach((c,i)=>out.copyToChannel(c as Float32Array<ArrayBuffer>,i));return out;
}

/** Matches a take's spectral balance toward the reference balance (see micMatch.ts). */
export function matchedMicBuffer(ctx:BaseAudioContext,src:AudioBuffer):AudioBuffer{
 const chans:Float32Array[]=[];for(let c=0;c<src.numberOfChannels;c++)chans.push(new Float32Array(src.getChannelData(c)));
 // Noise floor of THIS take decides whether the 12.8 kHz air lift is allowed (clean takes only).
 let noiseDb:number|undefined;try{noiseDb=analyseVoiceBuffer(src).noiseDb}catch{}
 const out=matchMic(chans,src.sampleRate,undefined,noiseDb).chans;
 const buf=ctx.createBuffer(out.length,out[0].length,src.sampleRate);
 for(let c=0;c<out.length;c++)buf.copyToChannel(out[c] as Float32Array<ArrayBuffer>,c);
 return buf;
}

/** Starting sound for a new voice track, before the first take.
 * volume: track level (0-1). tuneStrength: note correction (0-100). tuneMix: how much of the corrected voice is mixed in (0-1): keep it at 1 (100% wet), because blending an untuned dry copy with the pitch-shifted copy comb-filters (metallic phasing). Naturalness comes from tuneStrength (55-95) and tuneRetuneMs (2-60).
 * reverb, delay, compression: effect amounts (0-100). */
export const RECORDING_DEFAULTS={volume:.72,tuneStrength:85,tuneRetuneMs:18,tuneMix:1,reverb:28,delay:12,compression:45};

/** Mixes a wet buffer over a dry one: mix 0 = dry only, 1 = wet only. */
export function blendBuffers(ctx:BaseAudioContext,dry:AudioBuffer,wet:AudioBuffer,mix:number):AudioBuffer{
 const m=Math.max(0,Math.min(1,mix)),n=Math.min(dry.length,wet.length),ch=wet.numberOfChannels;
 const out=ctx.createBuffer(ch,n,wet.sampleRate);
 for(let c=0;c<ch;c++){
  const w=wet.getChannelData(c),d=dry.getChannelData(Math.min(c,dry.numberOfChannels-1)),o=out.getChannelData(c);
  for(let i=0;i<n;i++)o[i]=d[i]*(1-m)+w[i]*m;
 }
 return out;
}

/** Voice analysis for a finished take: voiced share, noise floor, brightness. */
export function analyseVoiceBuffer(src:AudioBuffer):TakeReport{
 const x=src.getChannelData(0);
 return summarizeTake(analyseVoice(x,src.sampleRate,meydaSource));
}
