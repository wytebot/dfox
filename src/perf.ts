/**
 * Adaptive live-audio device tiers. Uses cheap capability hints rather than a blocking
 * CPU benchmark on the UI thread (which can itself cause audio dropouts).
 */
export type PerfTier='high'|'mid'|'low';
let cached:PerfTier|undefined;
let safeModeOverride=false;
export function setAudioSafeMode(enabled:boolean){
 safeModeOverride=enabled;cached=undefined;
 try{localStorage.setItem('dfox.audio-safe-mode',enabled?'1':'0')}catch{}
}
export function isAudioSafeMode(){
 if(safeModeOverride)return true;
 try{return localStorage.getItem('dfox.audio-safe-mode')==='1'}catch{return false}
}
/**
 * Effects mode (Studio settings > Audio):
 *  - 'auto'   : the device tier decides (default).
 *  - 'smooth' : slow-device mode. Everything is tuned for no stutter or glitches, whatever effects are on:
 *               tier is forced to 'low', buffers are the largest, reverb/spring use one shared short room,
 *               extra convolvers and decorative effects are skipped in the LIVE graph, and edits are
 *               rendered into stems slowly in the background. Exports always keep the full-quality effects.
 */
export type FxMode='auto'|'smooth';
const FX_MODE_KEY='dfox.fx-mode';
let fxModeCache:FxMode|undefined;
export function getFxMode():FxMode{
 if(fxModeCache)return fxModeCache;
 try{fxModeCache=localStorage.getItem(FX_MODE_KEY)==='smooth'?'smooth':'auto'}catch{fxModeCache='auto'}
 return fxModeCache;
}
export function setFxMode(mode:FxMode){
 fxModeCache=mode;cached=undefined;
 try{localStorage.setItem(FX_MODE_KEY,mode)}catch{}
}
export const isSmoothFx=()=>getFxMode()==='smooth';
/** Hiss guard (Studio settings > Audio): on by default. Quiets mic hiss ("shhh" / untuned-radio noise) between words, live and in new takes. */
const HISS_KEY='dfox.hiss-guard';
export function isHissGuard():boolean{try{return localStorage.getItem(HISS_KEY)!=='0'}catch{return true}}
export function setHissGuard(on:boolean){try{localStorage.setItem(HISS_KEY,on?'1':'0')}catch{/* storage unavailable */}}
export function resetPerfTier(){cached=undefined}
export function perfTier():PerfTier{
 if(isAudioSafeMode()||isSmoothFx())return 'low';
 if(cached)return cached;
 let score=0;
 try{
  const nav=navigator as Navigator&{deviceMemory?:number};
  const mem=nav.deviceMemory||0,cores=nav.hardwareConcurrency||0;
  if(!mem)score+=2;else if(mem<=2)score+=4;else if(mem<=4)score+=2;
  if(!cores)score+=2;else if(cores<=2)score+=4;else if(cores<=4)score+=2;else if(cores<=6)score+=1;
  const latency=(window as Window&{__dfoxAudioLatency?:number}).__dfoxAudioLatency||0;
  if(latency>0.12)score+=3;else if(latency>0.08)score+=2;else if(latency>0.035)score+=1;
  // Data Saver is a useful low-resource hint on Android browsers. It is not treated as
  // proof of a slow CPU, but nudges the live graph toward extra headroom.
  const connection=(nav as Navigator&{connection?:{saveData?:boolean;effectiveType?:string}}).connection;
  if(connection?.saveData||connection?.effectiveType==='2g')score+=1;
 }catch{score+=2}
 return cached=score>=4?'low':score>=2?'mid':'high';
}

/** AudioContext latency hint per tier. 'interactive' underruns with heavy effect chains on many Android WebViews, so only slow phones go to 'playback' and everything else uses 'balanced'. */
/** User choice in Studio settings: lowest latency, balanced (device-tier default) or most stable. */
export type LatencyMode='lowest'|'balanced'|'stable';
const LATENCY_KEY='dfox.latency-mode';
export function getLatencyMode():LatencyMode{
 try{const v=localStorage.getItem(LATENCY_KEY);return v==='lowest'||v==='stable'?v:'balanced'}catch{return 'balanced'}
}
export function setLatencyMode(mode:LatencyMode){
 try{localStorage.setItem(LATENCY_KEY,mode)}catch{}
}
export function audioLatencyHint():AudioContextLatencyCategory{
 // Audio Safe Mode and Smooth effects mode always win: they ask for the largest, most stable buffers.
 if(isAudioSafeMode()||isSmoothFx())return 'playback';
 const mode=getLatencyMode();
 if(mode==='lowest')return 'interactive';
 if(mode==='stable')return 'playback';
 const t=perfTier();
 return t==='low'?'playback':'balanced';
}
/** Polling interval (ms) for the native engine bridge: slower devices pay less for each bridge round-trip. */
export function nativePollMs():number{const t=perfTier();return t==='low'?80:t==='mid'?55:40}
/** Metronome / scheduler lookahead (seconds): a busy main thread needs more headroom before the audio clock. */
export function schedulerLookahead():number{const t=perfTier();return t==='low'?.35:t==='mid'?.2:.12}
/** Highest canvas pixel ratio worth paying for. */
export function maxDpr():number{return perfTier()==='low'?1:2}

/**
 * Frame-time governor. Hardware hints cannot know how a phone behaves under load, so the UI loop reports each frame
 * delta here. Sustained slow frames raise `stress` (0..2) and heavy visuals are thinned out; steady fast frames lower it.
 * Stress 2 also switches the whole app to the cheap `low-end` look (no blur, no aurora, no long animations).
 */
let stress=0,avg=16.7,slow=0,fast=0,lastNow=0;
export function uiStress():number{return stress}
/** Draw every Nth frame for secondary visuals (readouts, live waveform, meters). */
export function uiStride():number{
 const base=perfTier()==='low'?3:perfTier()==='mid'?2:1;
 return Math.max(base,stress+1);
}
export function reportFrame(now:number){
 if(lastNow&&now>lastNow){
  const dt=Math.min(250,now-lastNow);
  if(dt<250){ // ignore tab-switch gaps
   avg=avg*.9+dt*.1;
   if(avg>34){slow++;fast=0}else if(avg<22){fast++;slow=0}else{slow=0;fast=0}
   if(slow>45&&stress<2){stress++;slow=0;applyStress()}
   else if(fast>360&&stress>0){stress--;fast=0;applyStress()}
  }
 }
 lastNow=now;
}
export function resetFrameClock(){lastNow=0}
function applyStress(){
 try{document.documentElement.classList.toggle('low-end',stress>=2||lowEndHardware())}catch{/* no DOM */}
}
export function lowEndHardware():boolean{
 try{
  if(isAudioSafeMode()||isSmoothFx())return true;
  const nav=navigator as Navigator&{deviceMemory?:number};
  return (nav.deviceMemory??8)<=3||(nav.hardwareConcurrency||8)<=4;
 }catch{return false}
}
