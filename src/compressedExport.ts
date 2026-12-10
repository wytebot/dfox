/** MP3 / M4A (AAC-LC) export of a rendered mix.
 *  - MP3: lamejs (pure JS), encoded in small slices that yield to the UI so the app never freezes.
 *  - M4A: WebCodecs AudioEncoder (platform AAC encoder) + the small MP4 muxer below (no dependency).
 *  Both take the already-rendered, loudness-mastered AudioBuffer, so the file matches the preview. */

export type CompressedFormat='mp3'|'m4a';
export type CompressedKbps=128|192|256|320;
export const COMPRESSED_MIME:Record<CompressedFormat,string>={mp3:'audio/mpeg',m4a:'audio/mp4'};

const tick=()=>new Promise<void>(r=>setTimeout(r,0));

// ---------------------------------------------------------------- MP3
function toInt16(src:Float32Array,from:number,to:number){
 const out=new Int16Array(to-from);
 for(let i=from;i<to;i++){const v=src[i],x=Number.isFinite(v)?Math.max(-1,Math.min(1,v)):0;out[i-from]=x<0?Math.round(x*32768):Math.round(x*32767)}
 return out;
}
export async function encodeMp3(buffer:AudioBuffer,kbps:CompressedKbps,onProgress?:(done:number)=>void):Promise<Blob>{
 const {Mp3Encoder}=await import('@breezystack/lamejs');
 const channels=Math.min(2,buffer.numberOfChannels),enc=new Mp3Encoder(channels,buffer.sampleRate,kbps);
 const left=buffer.getChannelData(0),right=channels>1?buffer.getChannelData(1):null;
 const slice=1152*24,parts:Uint8Array[]=[];
 for(let at=0;at<buffer.length;at+=slice){
  const end=Math.min(buffer.length,at+slice),l=toInt16(left,at,end);
  const out=right?enc.encodeBuffer(l,toInt16(right,at,end)):enc.encodeBuffer(l);
  if(out.length)parts.push(new Uint8Array(out));
  onProgress?.(end/buffer.length);
  await tick();
 }
 const tail=enc.flush();if(tail.length)parts.push(new Uint8Array(tail));
 return new Blob(parts as BlobPart[],{type:COMPRESSED_MIME.mp3});
}

// ---------------------------------------------------------------- M4A
export type AacFrame={data:Uint8Array;durationSamples:number};

const u32=(n:number)=>new Uint8Array([(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255]);
const u16=(n:number)=>new Uint8Array([(n>>>8)&255,n&255]);
const ascii=(s:string)=>new Uint8Array([...s].map(c=>c.charCodeAt(0)));
function cat(...parts:Uint8Array[]){let n=0;for(const p of parts)n+=p.length;const out=new Uint8Array(n);let at=0;for(const p of parts){out.set(p,at);at+=p.length}return out}
const box=(type:string,...body:Uint8Array[])=>{const b=cat(...body);return cat(u32(8+b.length),ascii(type),b)};
const full=(type:string,version:number,flags:number,...body:Uint8Array[])=>box(type,new Uint8Array([version,(flags>>16)&255,(flags>>8)&255,flags&255]),...body);
const zeros=(n:number)=>new Uint8Array(n);
/** MPEG-4 descriptor with a one-byte-per-7-bits length. */
const desc=(tag:number,...body:Uint8Array[])=>{const b=cat(...body),len=b.length;return cat(new Uint8Array([tag,0x80|((len>>21)&127),0x80|((len>>14)&127),0x80|((len>>7)&127),len&127]),b)};

/** Wrap raw AAC-LC access units into a progressive-download (moov first) .m4a file. `asc` is the AudioSpecificConfig. */
export function muxM4a(frames:AacFrame[],asc:Uint8Array,sampleRate:number,channels:number,kbps:number):Uint8Array{
 const total=frames.reduce((a,f)=>a+f.durationSamples,0),count=frames.length;
 const maxFrame=frames.reduce((a,f)=>Math.max(a,f.data.length),0),mdatSize=frames.reduce((a,f)=>a+f.data.length,0);
 const ftyp=box('ftyp',ascii('M4A '),u32(0),ascii('M4A '),ascii('mp42'),ascii('isom'));
 // stts: run-length encode sample durations
 const runs:[number,number][]=[];for(const f of frames){const last=runs[runs.length-1];if(last&&last[1]===f.durationSamples)last[0]++;else runs.push([1,f.durationSamples])}
 const stts=full('stts',0,0,u32(runs.length),...runs.map(([c,d])=>cat(u32(c),u32(d))));
 const stsz=full('stsz',0,0,u32(0),u32(count),...frames.map(f=>u32(f.data.length)));
 const stsc=full('stsc',0,0,u32(1),u32(1),u32(count),u32(1)); // one chunk holding every sample
 const esds=full('esds',0,0,desc(3,u16(0),new Uint8Array([0]),desc(4,new Uint8Array([0x40,0x15]),new Uint8Array([0,0,0]),u32(Math.round(kbps*1000)),u32(Math.round(kbps*1000)),desc(5,asc)),desc(6,new Uint8Array([2]))));
 const mp4a=box('mp4a',zeros(6),u16(1),zeros(8),u16(channels),u16(16),u16(0),u16(0),u16(Math.min(65535,sampleRate)),u16(0),esds);
 const stsd=full('stsd',0,0,u32(1),mp4a);
 const stcoFor=(offset:number)=>full('stco',0,0,u32(1),u32(offset));
 const buildMoov=(chunkOffset:number)=>{
  const stbl=box('stbl',stsd,stts,stsc,stsz,stcoFor(chunkOffset));
  const dinf=box('dinf',full('dref',0,0,u32(1),full('url ',0,1)));
  const minf=box('minf',full('smhd',0,0,u16(0),u16(0)),dinf,stbl);
  const mdhd=full('mdhd',0,0,u32(0),u32(0),u32(sampleRate),u32(total),u16(0x55c4),u16(0));
  const hdlr=full('hdlr',0,0,u32(0),ascii('soun'),zeros(12),ascii('SoundHandler'),new Uint8Array([0]));
  const mdia=box('mdia',mdhd,hdlr,minf);
  const dur=Math.round(total/sampleRate*1000);
  const tkhd=full('tkhd',0,7,u32(0),u32(0),u32(1),u32(0),u32(dur),zeros(8),u16(0),u16(0),u16(0x0100),u16(0),
   u32(0x10000),u32(0),u32(0),u32(0),u32(0x10000),u32(0),u32(0),u32(0),u32(0x40000000),u32(0),u32(0));
  const mvhd=full('mvhd',0,0,u32(0),u32(0),u32(1000),u32(dur),u32(0x10000),u16(0x0100),zeros(10),
   u32(0x10000),u32(0),u32(0),u32(0),u32(0x10000),u32(0),u32(0),u32(0),u32(0x40000000),zeros(24),u32(2));
  return box('moov',mvhd,box('trak',tkhd,mdia));
 };
 const moovSize=buildMoov(0).length,dataStart=ftyp.length+moovSize+8;
 const moov=buildMoov(dataStart);
 const mdatHeader=cat(u32(8+mdatSize),ascii('mdat'));
 const out=new Uint8Array(ftyp.length+moov.length+mdatHeader.length+mdatSize);
 let at=0;for(const p of [ftyp,moov,mdatHeader]){out.set(p,at);at+=p.length}
 for(const f of frames){out.set(f.data,at);at+=f.data.length}
 void maxFrame;
 return out;
}

export function m4aSupported():boolean{return typeof AudioEncoder!=='undefined'&&typeof AudioData!=='undefined'}
async function pickAacConfig(sampleRate:number,channels:number,kbps:number):Promise<AudioEncoderConfig|null>{
 if(!m4aSupported())return null;
 const cfg:AudioEncoderConfig={codec:'mp4a.40.2',sampleRate,numberOfChannels:channels,bitrate:kbps*1000};
 try{const r=await AudioEncoder.isConfigSupported(cfg);return r.supported?(r.config??cfg):null}catch{return null}
}
/** True when this device/WebView can encode AAC (checked once, cached). */
let m4aCheck:Promise<boolean>|null=null;
export const m4aAvailable=()=>m4aCheck??(m4aCheck=pickAacConfig(44100,2,192).then(Boolean));

export async function encodeM4a(buffer:AudioBuffer,kbps:CompressedKbps,onProgress?:(done:number)=>void):Promise<Blob>{
 const channels=Math.min(2,buffer.numberOfChannels),sampleRate=buffer.sampleRate;
 const cfg=await pickAacConfig(sampleRate,channels,kbps);
 if(!cfg)throw new Error('AAC encoding is not available on this device');
 const frames:AacFrame[]=[];let asc:Uint8Array|null=null,failure:Error|null=null;
 const enc=new AudioEncoder({
  output:(chunk,meta)=>{
   const d=meta?.decoderConfig?.description;if(d&&!asc)asc=new Uint8Array(d instanceof ArrayBuffer?d:(d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset,(d as ArrayBufferView).byteOffset+(d as ArrayBufferView).byteLength));
   const data=new Uint8Array(chunk.byteLength);chunk.copyTo(data);frames.push({data,durationSamples:1024});
  },
  error:e=>{failure=e instanceof Error?e:new Error(String(e))}
 });
 enc.configure(cfg);
 const slice=4096*8,chans=Array.from({length:channels},(_,c)=>buffer.getChannelData(c));
 for(let at=0;at<buffer.length;at+=slice){
  if(failure)break;
  const n=Math.min(slice,buffer.length-at),planar=new Float32Array(n*channels);
  for(let c=0;c<channels;c++){const src=chans[c];for(let i=0;i<n;i++){const v=src[at+i];planar[c*n+i]=Number.isFinite(v)?Math.max(-1,Math.min(1,v)):0}}
  const data=new AudioData({format:'f32-planar',sampleRate,numberOfFrames:n,numberOfChannels:channels,timestamp:Math.round(at/sampleRate*1e6),data:planar});
  enc.encode(data);data.close();
  onProgress?.((at+n)/buffer.length);
  // Back-pressure so a long mix never queues hundreds of MB of PCM inside the encoder.
  while(enc.encodeQueueSize>16&&!failure)await new Promise(r=>setTimeout(r,4));
  await tick();
 }
 if(!failure)await enc.flush();
 enc.close();
 if(failure)throw failure;
 if(!asc||!frames.length)throw new Error('AAC encoder returned no audio');
 // Trim the final access unit's duration so the file length matches the mix exactly (no extra padded silence).
 const exact=buffer.length,have=frames.length*1024;
 if(have>exact){const over=have-exact,last=frames[frames.length-1];last.durationSamples=Math.max(1,1024-Math.min(1023,over))}
 return new Blob([muxM4a(frames,asc,sampleRate,channels,kbps) as BlobPart],{type:COMPRESSED_MIME.m4a});
}

export async function encodeCompressed(buffer:AudioBuffer,format:CompressedFormat,kbps:CompressedKbps,onProgress?:(done:number)=>void):Promise<Blob>{
 return format==='mp3'?encodeMp3(buffer,kbps,onProgress):encodeM4a(buffer,kbps,onProgress);
}
