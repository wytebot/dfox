/**
 * Device performance tiers. Android phones range from flagship to 2 GB entry models, so the live audio graph
 * adapts: weaker devices get larger audio buffers, a lighter live effect chain and fewer UI updates, while the
 * exported mix is always rendered at full quality. Override with localStorage 'dfox.perf' = high | mid | low.
 */
export type PerfTier='high'|'mid'|'low';
let cached:PerfTier|undefined;
let safeModeOverride=false;
export function setAudioSafeMode(enabled:boolean){safeModeOverride=enabled;cached=undefined;try{localStorage.setItem('dfox.audio-safe-mode',enabled?'1':'0')}catch{}}
export function isAudioSafeMode(){if(safeModeOverride)return true;try{return localStorage.getItem('dfox.audio-safe-mode')==='1'}catch{return false}}
export function perfTier():PerfTier{
 if(isAudioSafeMode())return 'low';
 if(cached)return cached;
 try{const o=localStorage.getItem('dfox.perf');if(o==='high'||o==='mid'||o==='low')return cached=o}catch{}
 let score=0;
 try{
  const nav=navigator as Navigator&{deviceMemory?:number},mem=nav.deviceMemory||0,cores=nav.hardwareConcurrency||0;
  if(mem&&mem<=2)score+=2;else if(mem&&mem<=4)score+=1;
  if(cores&&cores<=4)score+=2;else if(cores&&cores<=6)score+=1;
  // short CPU probe (about 10–60 ms): slow SoCs take several times longer than flagship ones
  const t0=performance.now();let a=0;for(let i=1;i<2e6;i++)a+=Math.sin(i*.001)*Math.sqrt(i);
  const ms=performance.now()-t0+(a===Infinity?1:0);
  if(ms>90)score+=2;else if(ms>45)score+=1;
 }catch{}
 return cached=score>=4?'low':score>=2?'mid':'high';
}
