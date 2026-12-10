/**
 * Bridge to the native Android audio engine (Oboe, see /native). The native side only MIXES pre-rendered stems and
 * captures the microphone on the same hardware clock; all effects are still rendered by the JS engine (offline, full
 * quality, identical to export) into cached stems. If anything here is unavailable or fails, AudioStudio keeps
 * using the Web Audio path, so the app never loses audio.
 */
import {Capacitor,registerPlugin} from '@capacitor/core';
import type {AudioClip,Track} from './audio';

export interface DfoxAudioPlugin{
 start(o:{sampleRate:number}):Promise<{sampleRate:number;framesPerBurst:number;mmap:boolean;uploadPort?:number;uploadToken?:string}>;
 loadCachedStem(o:{id:number;keyHash:string}):Promise<{hit:boolean;channels?:number;sampleRate?:number;frames?:number}>;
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
export type NativePoll={playing:boolean;posSec:number;ended:boolean;inPeak:number;outPeak:number;recording:boolean;peakCount:number;restartNeeded:boolean;dropped:number;xruns:number;bufferFrames:number;peaks:number[]};
const Plugin=registerPlugin<DfoxAudioPlugin>('DfoxAudio');
export function nativeSupported(){try{return Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('DfoxAudio')}catch{return false}}

/** Which audio engine is really in use. Drives the small debug line in Studio Settings so a build can be verified on the phone. */
export type EngineKind='native-active'|'native-loading'|'native-failed'|'no-plugin'|'web';
export interface EngineStatus{kind:EngineKind;ok:boolean;text:string}
export function nativeEngineStatus(m?:NativeMixer):EngineStatus{
 let platform='web';try{platform=Capacitor.getPlatform()}catch{/* not running under Capacitor */}
 if(platform!=='android')return{kind:'web',ok:false,text:'browser audio (the native engine only runs in the Android app)'};
 if(!nativeSupported()||!m)return{kind:'no-plugin',ok:false,text:'browser audio: the DfoxAudio plugin is missing from this build (see native/README-ANDROID-INSTALL.md)'};
 if(m.failed)return{kind:'native-failed',ok:false,text:'browser audio: the native engine is installed but failed to start'};
 if(m.running&&m.info)return{kind:'native-active',ok:true,text:`native engine active · Oboe · ${m.info.framesPerBurst}-frame burst${m.info.mmap?' · MMAP':''}`};
 return{kind:'native-loading',ok:true,text:'native engine installed · starting…'};
}

const toBase64=(buf:ArrayBuffer)=>new Promise<string>((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]||'');r.onerror=()=>rej(r.error);r.readAsDataURL(new Blob([buf]))});
const mixTrim=(n:number)=>1/Math.sqrt(Math.max(1,(n+1)/2));
/** Bump whenever the offline renderer (effects, plugins, edge fades) changes: old on-disk stems then stop matching. */
const STEM_VERSION='1';   // unchanged: beat-pocket stems get their own key via stemSalt, so existing disk caches stay valid
const hex8=(n:number)=>(n>>>0).toString(16).padStart(8,'0');
/** Synchronous 128-bit FNV-1a style hash (four lanes, distinct bases and primes) -> 32 hex chars. */
function fnv128(str:string){
 let a=0x811c9dc5,b=0x9747b28c,c=0xcbf29ce4,d=0x84222325;
 for(let i=0;i<str.length;i++){const x=str.charCodeAt(i);a=Math.imul(a^x,0x01000193);b=Math.imul(b^x,0x01000197);c=Math.imul(c^x,0x0100019b);d=Math.imul(d^x,0x010001a3)}
 return hex8(a)+hex8(b)+hex8(c)+hex8(d);
}
/** Long loops run in ~6 ms slices (a third of a 60 fps frame), so taps, scrolling and the 25 Hz transport poll are served in between instead of freezing for 100+ ms on a slow phone. */
const SLICE_MS=6;
const yieldToUi=():Promise<void>=>{
 const sch=(globalThis as {scheduler?:{yield?:()=>Promise<void>}}).scheduler;
 return typeof sch?.yield==='function'?sch.yield():new Promise<void>(r=>setTimeout(r,0));
};
class Slicer{
 private t=performance.now();
 async maybe(){if(performance.now()-this.t>SLICE_MS){await yieldToUi();this.t=performance.now()}}
}
/** Content fingerprint of a decoded buffer. The in-memory buffer id is per-session, so the disk cache must be keyed on the audio itself.
 *  Same hash as before (stems already on disk stay valid), but computed in slices: hashing a 3-minute stereo take in one go froze the UI for 100+ ms. */
const fpCache=new WeakMap<AudioBuffer,Promise<string>>();
function fingerprint(buf:AudioBuffer){
 let p=fpCache.get(buf);if(p)return p;
 p=(async()=>{
  const sl=new Slicer();let h1=0x811c9dc5,h2=0x9747b28c;
  for(let ch=0;ch<buf.numberOfChannels;ch++){
   const d=buf.getChannelData(ch),u=new Uint32Array(d.buffer,d.byteOffset,d.length);
   for(let i=0;i<u.length;i++){
    const x=u[i];h1=Math.imul(h1^x,0x01000193);h2=Math.imul(h2^((x>>>13)|(x<<19)),0x01000197);
    if((i&0xffff)===0xffff)await sl.maybe();
   }
   h1=Math.imul(h1^0xa5,0x01000193);h2=Math.imul(h2^0x5a,0x01000197);
  }
  return `${buf.numberOfChannels}:${buf.length}:${buf.sampleRate}:${hex8(h1)}${hex8(h2)}`;
 })();
 p.catch(()=>fpCache.delete(buf));fpCache.set(buf,p);return p;
}
/** Background stem work backs off while the audio output is breaking up (see calm()). */
const CALM_WINDOW_MS=1500,CALM_MAX_MS=3000;
const isAbort=(e:unknown)=>e instanceof DOMException&&e.name==='AbortError';
type Stem={id:number;key:string};
type Opts={clipsOf:(t:Track)=>AudioClip[];rateOf:(t:Track,c:AudioClip)=>number;renderStem:(c:AudioClip,t:Track)=>Promise<AudioBuffer>;sampleRate:number;/** Extra key text for stems whose render depends on session state (e.g. beat pocket). */stemSalt?:(t:Track)=>string};

export class NativeMixer{
 private gen=0;   // bumped by every prepare(); a superseded render stops before its next clip
 failed=false;sampleRate:number;info?:{framesPerBurst:number;mmap:boolean};
 /** True once the native engine has started and is serving audio. */
 get running(){return this.started}
 private started=false;private starting?:Promise<boolean>;private nextId=1;private bufSeq=0;
 private stems=new Map<string,Stem>();private clipLast=new Map<string,Stem>();private bufIds=new WeakMap<AudioBuffer,number>();
 private chain:Promise<unknown>=Promise.resolve();
 /** Stems still being rendered/uploaded for the newest prepare(); drives the "Preparing n…" badge. */
 onStatus?:(pending:number)=>void;private pending=0;
 private upload?:{port:number;token:string};private httpBlocked=false;private cacheOk=true;private abortUpload?:AbortController;
 private inFlight?:Promise<boolean>;private inFlightSig='';private latest:Track[]=[];private readyHooks=new Set<()=>void>();
 constructor(private o:Opts){this.sampleRate=o.sampleRate}

 ensureStarted(){
  if(this.failed)return Promise.resolve(false);
  if(this.started)return Promise.resolve(true);
  this.starting??=Plugin.start({sampleRate:this.o.sampleRate}).then(r=>{this.sampleRate=r.sampleRate;this.info=r;this.started=true;this.upload=r.uploadPort&&r.uploadToken?{port:r.uploadPort,token:r.uploadToken}:undefined;return true}).catch(()=>{this.failed=true;return false});
  return this.starting;
 }
 private keyOf(t:Track,c:AudioClip){
  const fx=(c.effects||t.effects) as Record<string,{enabled?:boolean}|undefined>,rate=this.o.rateOf(t,c);
  let id=this.bufIds.get(c.buffer);if(id===undefined){id=++this.bufSeq;this.bufIds.set(c.buffer,id)}
  // Only enabled effects matter, in a stable order. 'pitch' is skipped: it only changes playback rate, which rateOf already captures.
  const en=Object.keys(fx).filter(k=>k!=='pitch'&&fx[k]?.enabled).sort().map(k=>[k,fx[k]]);
  const pl=Object.entries(t.plugins||{}).filter(([,v])=>(v??0)>0).sort(([x],[y])=>x<y?-1:x>y?1:0);   // Mud cut / Presence / Air change the rendered stem too
  const salt=this.o.stemSalt?.(t)||'';
  const trim=t.trimDb||0,raw=!salt&&Math.abs(rate-1)<1e-6&&Math.abs(trim)<1e-6&&!en.length&&!pl.length;
  const canon=(_k:string,v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v as Record<string,unknown>).sort(([x],[y])=>x<y?-1:x>y?1:0)):v;
  return{key:raw?`${id}|raw`:`${id}|${rate.toFixed(5)}|${trim.toFixed(2)}|${JSON.stringify(en,canon)}|${JSON.stringify(pl)}|${salt}`,raw};
 }
 /** 1-sample placeholder clips carry no audio and never get a native stem. */
 private liveClips(t:Track){return this.o.clipsOf(t).filter(c=>c.buffer.length>1)}
 /** True when every layer already has a native stem, i.e. playing natively would be instant. */
 isWarm(tracks:Track[]){for(const t of tracks)for(const c of this.liveClips(t))if(!this.stems.has(this.keyOf(t,c).key))return false;return this.started}
 /** Waits for any stem rendering already in progress (used so a record tap right after an edit still gets the native path). */
 settle(maxMs:number){return Promise.race([this.chain.catch(()=>{}),new Promise(r=>setTimeout(r,maxMs))])}

 /** True while a prepare() is rendering or uploading stems. */
 get busy(){return this.inFlight!==undefined}
 private setPending(n:number){if(n!==this.pending){this.pending=n;this.onStatus?.(n)}}
 /** Unique keys of the non-empty layers that still lack a native stem. */
 private missingKeys(tracks:Track[]){const m=new Set<string>();for(const t of tracks)for(const c of this.liveClips(t)){const k=this.keyOf(t,c).key;if(!this.stems.has(k))m.add(k)}return [...m].sort()}
 private missing(tracks:Track[]){return this.missingKeys(tracks).join('\n')}
 /** Render (effects, pitch) and upload stems for every layer that lacks one. Serialised; safe to call often.
  *  `onStemReady` fires after each individual stem lands so the caller can fold it into a running mix. */
 prepare(tracks:Track[],onStemReady?:()=>void):Promise<boolean>{
  this.latest=tracks;
  const sig=this.missing(tracks);
  const join=(p:Promise<boolean>)=>{if(onStemReady){this.readyHooks.add(onStemReady);void p.finally(()=>this.readyHooks.delete(onStemReady))}return p};
  // Edits that need no new stem (volume / pan / mute / solo), or that need exactly what is already rendering, must not cancel the render.
  if(this.inFlight&&(!sig||sig===this.inFlightSig))return join(this.inFlight);
  const my=++this.gen;this.abortUpload?.abort();   // a newer edit supersedes whatever is uploading
  this.setPending(this.missingKeys(tracks).length);
  const run=async()=>{
   if(!await this.ensureStarted())return false;
   // Layers that need no offline render (raw) go first, so a cold start gets sound as early as possible.
   const todo:{t:Track;c:AudioClip;k:{key:string;raw:boolean}}[]=[];
   for(const t of tracks)for(const c of this.liveClips(t))todo.push({t,c,k:this.keyOf(t,c)});
   todo.sort((a,b)=>Number(b.k.raw)-Number(a.k.raw));   // Array.sort is stable
   for(const {t,c,k} of todo){
    if(my!==this.gen)return false;   // a newer edit needs different stems: don't render or upload stale ones
    if(this.stems.has(k.key))continue;
    await this.calm(my);
    if(my!==this.gen)return false;
    if(!await this.build(t,c,k,my))return false;
    if(my===this.gen)this.setPending(this.missingKeys(this.latest).length);
    for(const h of [...this.readyHooks])h();
   }
   if(my!==this.gen)return false;
   await this.prune(this.latest);return true;
  };
  const p=this.chain.then(run,run).catch(()=>false).then(ok=>{if(my===this.gen)this.setPending(0);return ok}) as Promise<boolean>;this.chain=p;
  this.inFlight=p;this.inFlightSig=sig;
  void p.finally(()=>{if(this.inFlight===p){this.inFlight=undefined;this.inFlightSig=''}});
  return join(p);
 }
 /** Returns false when superseded mid-render or mid-upload (the half-uploaded native clip is dropped). */
 private async build(t:Track,c:AudioClip,k:{key:string;raw:boolean},my:number){
  const id=this.nextId++;
  // Disk key = content fingerprint + the effect/rate/trim/plugin part of the key, so a stem survives app restarts.
  const keyHash=fnv128(`${STEM_VERSION}|${await fingerprint(c.buffer)}|${k.key.slice(k.key.indexOf('|'))}`);
  if(my!==this.gen)return false;
  if(this.cacheOk){
   try{const r=await Plugin.loadCachedStem({id,keyHash});if(r?.hit){this.stems.set(k.key,{id,key:k.key});return true}}
   catch{this.cacheOk=false}   // older native build without the cache: render as usual
  }
  if(my!==this.gen)return false;
  const src=k.raw?c.buffer:await this.o.renderStem(c,t);
  if(my!==this.gen)return false;
  const frames=src.length,L=src.getChannelData(0),R=src.numberOfChannels>1?src.getChannelData(1):L;
  let mono=src.numberOfChannels===1;
  if(!mono){   // mono stems keep the equal-power centre of the live path; checked in slices so a long layer never freezes the UI
   mono=true;const sl=new Slicer();
   for(let i=0;i<frames&&mono;i++){if(L[i]!==R[i])mono=false;else if((i&0x7fff)===0x7fff){await sl.maybe();if(my!==this.gen)return false}}
  }
  const ch=mono?1:2,fadeN=Math.max(1,Math.round(.004*src.sampleRate));   // few-ms ramp at both stem edges so a clip never starts or ends on a click
  const fill=(pcm:Float32Array,off:number,n:number)=>{
   // Full float precision across the bridge (no Int16 quantisation).
   for(let i=0;i<n;i++){const at=off+i,g=Math.min(1,at/fadeN,(frames-1-at)/fadeN);pcm[i*ch]=Number.isFinite(L[at])?L[at]*g:0;if(ch===2)pcm[i*2+1]=Number.isFinite(R[at])?R[at]*g:0}
  };
  const gone=async()=>{await Plugin.dropClip({id}).catch(()=>{});return false};
  // Fast path: raw Float32 PCM straight to the native side over a loopback socket (no Base64, no JSON, cached on disk).
  // Very large stems skip it so the whole stem never has to sit in one JS array.
  if(this.upload&&!this.httpBlocked&&frames*ch<=48_000_000){
   const ac=new AbortController();this.abortUpload=ac;
   try{
    // The body is assembled slice by slice as a Blob, which the browser keeps outside the JS heap: no 100+ MB Float32Array
    // allocation (a GC / out-of-memory risk on 3-4 GB phones) and no single long freeze of the UI thread.
    let body=new Blob([]);const sl=new Slicer(),slice=131072;
    for(let off=0;off<frames;off+=slice){
     const n=Math.min(slice,frames-off),pcm=new Float32Array(n*ch);fill(pcm,off,n);
     body=new Blob([body,pcm]);
     await sl.maybe();if(my!==this.gen)return false;
    }
    const url=`http://127.0.0.1:${this.upload.port}/stem?id=${id}&ch=${ch}&sr=${src.sampleRate}&frames=${frames}&keyHash=${keyHash}`;
    const res=await fetch(url,{method:'POST',headers:{'X-Dfox-Token':this.upload.token,'Content-Type':'application/octet-stream'},body,signal:ac.signal});
    if(res.ok){this.stems.set(k.key,{id,key:k.key});return true}
    // A refused request (bad status) falls through to the Base64 bridge for this stem only.
   }catch(e){
    if(isAbort(e)||my!==this.gen)return gone();
    this.httpBlocked=true;   // cleartext/mixed-content blocked or socket unreachable: use the bridge from now on
   }finally{if(this.abortUpload===ac)this.abortUpload=undefined}
  }
  // Fallback: chunked Base64 over the Capacitor bridge.
  await Plugin.loadClip({id,channels:ch,sampleRate:src.sampleRate,frames});
  const step=65536;
  for(let off=0;off<frames;off+=step){
   if(my!==this.gen)return gone();
   const n=Math.min(step,frames-off),pcm=new Float32Array(n*ch);fill(pcm,off,n);
   await Plugin.clipChunk({id,offsetFrames:off,data:await toBase64(pcm.buffer)});
  }
  if(my!==this.gen)return gone();
  this.stems.set(k.key,{id,key:k.key});return true;
 }
 private async prune(tracks:Track[]){
  const keep=new Set<number>();
  for(const t of tracks)for(const c of this.liveClips(t)){const s=this.stems.get(this.keyOf(t,c).key);if(s)keep.add(s.id);const l=this.clipLast.get(c.id);if(l)keep.add(l.id)}
  const live=new Set<string>();for(const t of tracks)for(const c of this.liveClips(t))live.add(c.id);
  for(const id of [...this.clipLast.keys()])if(!live.has(id))this.clipLast.delete(id);
  for(const [key,s] of this.stems)if(!keep.has(s.id)){this.stems.delete(key);await Plugin.dropClip({id:s.id}).catch(()=>{})}
 }
 /** Push levels/pan/mute/solo/positions to the running mix. Layers whose new stem is still rendering keep their previous one.
  *  Calls are coalesced: dragging a fader fires dozens of updates per second, and every bridge call is serialised with poll() on one
  *  native thread, so an unbounded queue made the playhead and meters lag. At most one setMix is in flight; the newest state waits
  *  and replaces anything queued behind it. Every caller's promise resolves once a mix at least as new as theirs has been applied. */
 applyMix(tracks:Track[],endSec:number):Promise<void>{
  return new Promise<void>((res,rej)=>{
   const w={res,rej};
   if(this.mixNext){this.mixNext.tracks=tracks;this.mixNext.endSec=endSec;this.mixNext.waiters.push(w)}
   else this.mixNext={tracks,endSec,waiters:[w]};
   void this.pumpMix();
  });
 }
 private mixBusy=false;private mixNext?:{tracks:Track[];endSec:number;waiters:{res:()=>void;rej:(e:unknown)=>void}[]};
 private async pumpMix(){
  if(this.mixBusy)return;this.mixBusy=true;
  try{
   while(this.mixNext){
    const job=this.mixNext;this.mixNext=undefined;
    try{await this.sendMix(job.tracks,job.endSec);for(const w of job.waiters)w.res()}
    catch(e){for(const w of job.waiters)w.rej(e)}
   }
  }finally{this.mixBusy=false}
 }
 private async sendMix(tracks:Track[],endSec:number){
  const soloing=tracks.some(t=>t.solo),aud=(t:Track)=>!t.muted&&(!soloing||t.solo);
  const items:{id:number;startSec:number;gain:number;pan:number}[]=[];
  for(const t of tracks)for(const c of this.liveClips(t)){
   const s=this.stems.get(this.keyOf(t,c).key)||this.clipLast.get(c.id);if(!s)continue;
   this.clipLast.set(c.id,s);
   items.push({id:s.id,startSec:c.offsetMs/1000,gain:aud(t)?t.volume*(c.volume??1):0,pan:c.pan??t.pan});
  }
  await Plugin.setMix({items,master:1.4*mixTrim(tracks.filter(aud).length),endSec});
 }
 private lastXruns=0;private lastXrunAt=-1e9;
 /** Fed by the transport poll. Remembers when the output last underran so background stem work can back off. */
 noteHealth(xruns:number,active:boolean){if(active&&xruns>this.lastXruns)this.lastXrunAt=performance.now();this.lastXruns=xruns}
 /** Rendering a stem competes with the audio thread for CPU on small phones. While the output is underrunning, wait (at most 3 s per stem) before starting the next one. */
 private async calm(my:number){
  for(let waited=0;waited<CALM_MAX_MS&&my===this.gen&&performance.now()-this.lastXrunAt<CALM_WINDOW_MS;waited+=250)await new Promise<void>(r=>setTimeout(r,250));
 }
 play(fromSec:number){return Plugin.play({fromSec})}
 halt(){return Plugin.halt().catch(()=>{})}
 shutdown(){this.abortUpload?.abort();this.started=false;this.starting=undefined;return Plugin.stop().catch(()=>{})}
 poll(peaksFrom:number){return Plugin.poll({peaksFrom})}
 recordStart(){return Plugin.recordStart().catch(()=>undefined)}
 recordStop(){return Plugin.recordStop()}
 /** Fetch the finished take as Float32 PCM. */
 async readTake(frames:number){
  const out=new Float32Array(frames);
  if(this.upload&&!this.httpBlocked&&this.takeHttpOk){
   try{await this.readTakeHttp(out,frames);return out}
   catch{this.takeHttpOk=false}   // older native build (no /take route) or a blocked socket: the Base64 bridge below still works
  }
  const step=262144,offsets:number[]=[];
  for(let off=0;off<frames;off+=step)offsets.push(off);
  // Chunks are fetched 3 at a time: a long take crosses the bridge in a fraction of the time it took one by one.
  const one=async(off:number)=>{
   const n=Math.min(step,frames-off),{data}=await Plugin.readTake({offsetFrames:off,frames:n}),bin=atob(data),bytes=new Uint8Array(bin.length);
   for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
   out.set(new Float32Array(bytes.buffer,0,Math.min(n,bytes.length>>2)),off);
  };
  for(let i=0;i<offsets.length;i+=3)await Promise.all(offsets.slice(i,i+3).map(one));
  return out;
 }
 private takeHttpOk=true;
 /** Zero-Base64 download of the take: raw Float32 over the same loopback socket the stems use (no 33% size overhead, no atob loop). */
 private async readTakeHttp(out:Float32Array,frames:number){
  const up=this.upload!,step=524288,offsets:number[]=[];
  for(let off=0;off<frames;off+=step)offsets.push(off);
  const one=async(off:number)=>{
   const n=Math.min(step,frames-off);
   const res=await fetch(`http://127.0.0.1:${up.port}/take?offset=${off}&frames=${n}`,{headers:{'X-Dfox-Token':up.token}});
   if(!res.ok)throw new Error(`take ${res.status}`);
   const buf=await res.arrayBuffer();
   if(buf.byteLength!==n*4)throw new Error('take size');
   out.set(new Float32Array(buf),off);
  };
  for(let i=0;i<offsets.length;i+=3)await Promise.all(offsets.slice(i,i+3).map(one));
 }
 freeTake(){return Plugin.freeTake().catch(()=>{})}
 setLatencyOffset(ms:number){return Plugin.setLatencyOffset({ms}).catch(()=>{})}
}
