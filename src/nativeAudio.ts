/**
 * Bridge to the native Android audio engine (Oboe, see /native). The native side only MIXES pre-rendered stems and
 * captures the microphone on the same hardware clock; all effects are still rendered by the JS engine (offline, full
 * quality, identical to export) into cached stems. If anything here is unavailable or fails, AudioStudio keeps
 * using the Web Audio path, so the app never loses audio.
 */
import {Capacitor,registerPlugin} from '@capacitor/core';
import type {AudioClip,Track} from './audio';

export interface DfoxAudioPlugin{
 start(o:{sampleRate:number}):Promise<{sampleRate:number;framesPerBurst:number;mmap:boolean}>;
 stop():Promise<void>;
 loadClip(o:{id:number;channels:number;sampleRate:number;frames:number}):Promise<void>;
 clipChunk(o:{id:number;offsetFrames:number;data:string}):Promise<void>;
 dropClip(o:{id:number}):Promise<void>;
 setMix(o:{items:{id:number;startSec:number;gain:number;pan:number}[];master:number;endSec:number}):Promise<void>;
 play(o:{fromSec:number}):Promise<void>;
 halt():Promise<void>;
 setLatencyOffset(o:{ms:number}):Promise<void>;
 recordStart():Promise<{takeStartSec:number;roundTripMs:number;outputMs:number;inputMs:number}>;
 recordStop():Promise<{frames:number}>;
 readTake(o:{offsetFrames:number;frames:number}):Promise<{data:string}>;
 freeTake():Promise<void>;
 poll(o:{peaksFrom:number}):Promise<NativePoll>;
}
export type NativePoll={playing:boolean;posSec:number;ended:boolean;inPeak:number;outPeak:number;recording:boolean;peakCount:number;restartNeeded:boolean;dropped:number;peaks:number[]};
const Plugin=registerPlugin<DfoxAudioPlugin>('DfoxAudio');
export function nativeSupported(){try{return Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('DfoxAudio')}catch{return false}}

const toBase64=(buf:ArrayBuffer)=>new Promise<string>((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]||'');r.onerror=()=>rej(r.error);r.readAsDataURL(new Blob([buf]))});
const mixTrim=(n:number)=>1/Math.sqrt(Math.max(1,(n+1)/2));
type Stem={id:number;key:string};
type Opts={clipsOf:(t:Track)=>AudioClip[];rateOf:(t:Track,c:AudioClip)=>number;renderStem:(c:AudioClip,t:Track)=>Promise<AudioBuffer>;sampleRate:number};

export class NativeMixer{
 private gen=0;   // bumped by every prepare(); a superseded render stops before its next clip
 failed=false;sampleRate:number;info?:{framesPerBurst:number;mmap:boolean};
 private started=false;private starting?:Promise<boolean>;private nextId=1;private bufSeq=0;
 private stems=new Map<string,Stem>();private clipLast=new Map<string,Stem>();private bufIds=new WeakMap<AudioBuffer,number>();
 private chain:Promise<unknown>=Promise.resolve();
 constructor(private o:Opts){this.sampleRate=o.sampleRate}

 ensureStarted(){
  if(this.failed)return Promise.resolve(false);
  if(this.started)return Promise.resolve(true);
  this.starting??=Plugin.start({sampleRate:this.o.sampleRate}).then(r=>{this.sampleRate=r.sampleRate;this.info=r;this.started=true;return true}).catch(()=>{this.failed=true;return false});
  return this.starting;
 }
 private keyOf(t:Track,c:AudioClip){
  const fx=(c.effects||t.effects) as Record<string,{enabled?:boolean}>,rate=this.o.rateOf(t,c);
  let id=this.bufIds.get(c.buffer);if(id===undefined){id=++this.bufSeq;this.bufIds.set(c.buffer,id)}
  const trim=t.trimDb||0,raw=Math.abs(rate-1)<1e-6&&Math.abs(trim)<1e-6&&!Object.values(fx).some(e=>e?.enabled);
  return{key:raw?`${id}|raw`:`${id}|${rate.toFixed(5)}|${trim.toFixed(2)}|${JSON.stringify(fx)}`,raw};
 }
 /** True when every layer already has a native stem, i.e. playing natively would be instant. */
 isWarm(tracks:Track[]){for(const t of tracks)for(const c of this.o.clipsOf(t))if(!this.stems.has(this.keyOf(t,c).key))return false;return this.started}
 /** Waits for any stem rendering already in progress (used so a record tap right after an edit still gets the native path). */
 settle(maxMs:number){return Promise.race([this.chain.catch(()=>{}),new Promise(r=>setTimeout(r,maxMs))])}

 /** Render (effects, pitch) and upload stems for every layer that lacks one. Serialised; safe to call often. */
 prepare(tracks:Track[]):Promise<boolean>{
  const my=++this.gen;
  const run=async()=>{
   if(!await this.ensureStarted())return false;
   for(const t of tracks)for(const c of this.o.clipsOf(t)){
    if(my!==this.gen)return false;   // a newer edit arrived: don't render or upload stale stems
    const k=this.keyOf(t,c);if(!this.stems.has(k.key))await this.build(t,c,k)
   }
   if(my!==this.gen)return false;
   await this.prune(tracks);return true;
  };
  const p=this.chain.then(run,run).catch(()=>false) as Promise<boolean>;this.chain=p;return p;
 }
 private async build(t:Track,c:AudioClip,k:{key:string;raw:boolean}){
  const src=k.raw?c.buffer:await this.o.renderStem(c,t);
  const frames=src.length,L=src.getChannelData(0),R=src.numberOfChannels>1?src.getChannelData(1):L;
  let mono=src.numberOfChannels===1;
  if(!mono){mono=true;for(let i=0;i<frames;i++)if(L[i]!==R[i]){mono=false;break}}   // mono stems keep the equal-power centre of the live path
  const ch=mono?1:2,id=this.nextId++;
  await Plugin.loadClip({id,channels:ch,sampleRate:src.sampleRate,frames});
  const step=65536,fadeN=Math.max(1,Math.round(.004*src.sampleRate));   // few-ms ramp at both stem edges so a clip never starts or ends on a click
  for(let off=0;off<frames;off+=step){
   const n=Math.min(step,frames-off),pcm=new Float32Array(n*ch);
   // Preserve the full float mix when moving rendered stems across the Capacitor bridge.
   // The former Int16 conversion discarded 16-bit precision before the native mixer.
   for(let i=0;i<n;i++){const at=off+i,g=Math.min(1,at/fadeN,(frames-1-at)/fadeN);pcm[i*ch]=Number.isFinite(L[at])?L[at]*g:0;if(ch===2)pcm[i*2+1]=Number.isFinite(R[at])?R[at]*g:0}
   await Plugin.clipChunk({id,offsetFrames:off,data:await toBase64(pcm.buffer)});
  }
  this.stems.set(k.key,{id,key:k.key});
 }
 private async prune(tracks:Track[]){
  const keep=new Set<number>();
  for(const t of tracks)for(const c of this.o.clipsOf(t)){const s=this.stems.get(this.keyOf(t,c).key);if(s)keep.add(s.id);const l=this.clipLast.get(c.id);if(l)keep.add(l.id)}
  const live=new Set<string>();for(const t of tracks)for(const c of this.o.clipsOf(t))live.add(c.id);
  for(const id of [...this.clipLast.keys()])if(!live.has(id))this.clipLast.delete(id);
  for(const [key,s] of this.stems)if(!keep.has(s.id)){this.stems.delete(key);await Plugin.dropClip({id:s.id}).catch(()=>{})}
 }
 /** Push levels/pan/mute/solo/positions to the running mix. Layers whose new stem is still rendering keep their previous one. */
 async applyMix(tracks:Track[],endSec:number){
  const soloing=tracks.some(t=>t.solo),aud=(t:Track)=>!t.muted&&(!soloing||t.solo);
  const items:{id:number;startSec:number;gain:number;pan:number}[]=[];
  for(const t of tracks)for(const c of this.o.clipsOf(t)){
   const s=this.stems.get(this.keyOf(t,c).key)||this.clipLast.get(c.id);if(!s)continue;
   this.clipLast.set(c.id,s);
   items.push({id:s.id,startSec:c.offsetMs/1000,gain:aud(t)?t.volume*(c.volume??1):0,pan:c.pan??t.pan});
  }
  await Plugin.setMix({items,master:.82*mixTrim(tracks.filter(aud).length),endSec});
 }
 play(fromSec:number){return Plugin.play({fromSec})}
 halt(){return Plugin.halt().catch(()=>{})}
 shutdown(){this.started=false;this.starting=undefined;return Plugin.stop().catch(()=>{})}
 poll(peaksFrom:number){return Plugin.poll({peaksFrom})}
 recordStart(){return Plugin.recordStart().catch(()=>undefined)}
 recordStop(){return Plugin.recordStop()}
 /** Fetch the finished take as Float32 PCM. */
 async readTake(frames:number){
  const out=new Float32Array(frames),step=262144;
  for(let off=0;off<frames;off+=step){
   const n=Math.min(step,frames-off),{data}=await Plugin.readTake({offsetFrames:off,frames:n}),bin=atob(data),bytes=new Uint8Array(bin.length);
   for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
   out.set(new Float32Array(bytes.buffer,0,Math.min(n,bytes.length>>2)),off);
  }
  return out;
 }
 freeTake(){return Plugin.freeTake().catch(()=>{})}
 setLatencyOffset(ms:number){return Plugin.setLatencyOffset({ms}).catch(()=>{})}
}
