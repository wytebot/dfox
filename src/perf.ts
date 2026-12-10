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
export function resetPerfTier(){cached=undefined}
export function perfTier():PerfTier{
 if(isAudioSafeMode())return 'low';
 if(cached)return cached;
 let score=0;
 try{
  const nav=navigator as Navigator&{deviceMemory?:number};
  // Android WebView hides the real CPU: an 8-core budget phone looks like a flagship. Start cautious and let strong signals win.
  const ua=nav.userAgent||'';
  if(/Android/i.test(ua))score+=2;
  if(/infinix|tecno|itel|redmi 1|realme c|moto e|galaxy a0|\bsm-a0/i.test(ua))score+=2;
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
