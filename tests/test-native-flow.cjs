// Runtime test of src/nativeAudio.ts against a mocked DfoxAudio plugin and fetch (plain Node, no device, no npm install):
//   mkdir -p /tmp/t/node_modules/@capacitor/core && see tests/README.md "Native flow" for the stub, then:
//   tsc --ignoreConfig src/nativeAudio.ts --target es2022 --module commonjs --lib es2022,dom --outDir /tmp/t && node tests/test-native-flow.cjs
const path=require('path'),fs=require('fs');
const T=process.env.DFOX_T||'/tmp/t';
const cap=path.join(T,'node_modules/@capacitor/core');fs.mkdirSync(cap,{recursive:true});
fs.writeFileSync(path.join(cap,'index.js'),"exports.Capacitor={getPlatform:()=>'android',isPluginAvailable:()=>true};exports.registerPlugin=()=>globalThis.__plugin;");
fs.writeFileSync(path.join(cap,'package.json'),'{"main":"index.js"}');
fs.writeFileSync(path.join(T,'audio.js'),'');
let fails=0;const ok=(c,m)=>{if(!c){fails++;console.log('FAIL  '+m)}else console.log('ok    '+m)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// --- old synchronous fingerprint + fnv128, copied from the previous version: the new code must produce identical disk-cache keys ---
const hex8=n=>(n>>>0).toString(16).padStart(8,'0');
function fnv128(str){let a=0x811c9dc5,b=0x9747b28c,c=0xcbf29ce4,d=0x84222325;for(let i=0;i<str.length;i++){const x=str.charCodeAt(i);a=Math.imul(a^x,0x01000193);b=Math.imul(b^x,0x01000197);c=Math.imul(c^x,0x0100019b);d=Math.imul(d^x,0x010001a3)}return hex8(a)+hex8(b)+hex8(c)+hex8(d)}
function oldFp(buf){let h1=0x811c9dc5,h2=0x9747b28c;for(let ch=0;ch<buf.numberOfChannels;ch++){const d=buf.getChannelData(ch),u=new Uint32Array(d.buffer,d.byteOffset,d.length);for(let i=0;i<u.length;i++){const x=u[i];h1=Math.imul(h1^x,0x01000193);h2=Math.imul(h2^((x>>>13)|(x<<19)),0x01000197)}h1=Math.imul(h1^0xa5,0x01000193);h2=Math.imul(h2^0x5a,0x01000197)}return `${buf.numberOfChannels}:${buf.length}:${buf.sampleRate}:${hex8(h1)}${hex8(h2)}`}
function fakeBuf(chs,len,sr,seed){let s=seed;const data=[];for(let c=0;c<chs;c++){const f=new Float32Array(len);for(let i=0;i<len;i++){s=(Math.imul(s,1664525)+1013904223)>>>0;f[i]=(s/4294967296)*2-1}data.push(f)}
 if(chs===2&&seed%2===0)data[1].set(data[0]);   // even seed = dual-mono
 return{numberOfChannels:chs,length:len,sampleRate:sr,duration:len/sr,getChannelData:c=>data[c]}}

(async()=>{
 const calls={setMix:[],loadCached:[],readTake:0,start:0};let mixDelay=0;
 globalThis.__plugin={
  start:async()=>{calls.start++;return{sampleRate:44100,framesPerBurst:192,mmap:true,uploadPort:5555,uploadToken:'tok'}},
  loadCachedStem:async o=>{calls.loadCached.push(o);return{hit:false}},
  dropClip:async()=>{},loadClip:async()=>{},clipChunk:async()=>{},
  setMix:async o=>{if(mixDelay)await sleep(mixDelay);calls.setMix.push(o)},
  readTake:async({offsetFrames,frames})=>{calls.readTake++;const f=new Float32Array(frames).fill(0.5);return{data:Buffer.from(f.buffer).toString('base64')}},
 };
 const posts=[];
 globalThis.fetch=async(url,init)=>{
  if(String(url).includes('/stem')){posts.push({url:String(url),size:init.body.size,body:init.body,token:init.headers['X-Dfox-Token']});return{ok:true}}
  if(String(url).includes('/take')){const q=new URL(url).searchParams,n=+q.get('frames');return{ok:true,arrayBuffer:async()=>new Float32Array(n).fill(0.25).buffer}}
  throw new Error('unexpected '+url)};
 const{NativeMixer}=require(path.join(T,'nativeAudio.js'));
 const mk=clips=>{const tracks=clips.map((b,i)=>({id:'t'+i,volume:1,pan:0,effects:{},clips:[{id:'c'+i,buffer:b,offsetMs:0}]}));
  const m=new NativeMixer({clipsOf:t=>t.clips,rateOf:()=>1,renderStem:async()=>{throw new Error('raw layers need no render')},sampleRate:44100});return{m,tracks}};

 // 1. disk-cache keys are unchanged by the sliced hash; a stereo layer with identical channels is uploaded as mono; body is byte-exact
 {const stereo=fakeBuf(2,700000,44100,2),{m,tracks}=mk([stereo]);
  await m.prepare(tracks);
  const want=fnv128(`1|${oldFp(stereo)}||raw`);
  ok(calls.loadCached[0]&&calls.loadCached[0].keyHash===want,'keyHash identical to the previous synchronous fingerprint');
  const p=posts[0];ok(p&&p.url.includes('ch=1')&&p.url.includes('frames=700000')&&p.token==='tok','dual-mono stereo layer is uploaded as 1 channel');
  const buf=Buffer.from(await p.body.arrayBuffer()),f=new Float32Array(buf.buffer,buf.byteOffset,buf.length>>2);
  ok(p.size===700000*4&&f.length===700000,'upload body is exactly frames*channels*4 bytes ('+p.size+')');
  const src=stereo.getChannelData(0);let bad=0;for(let i=1000;i<699000;i+=997)if(f[i]!==src[i])bad++;
  ok(bad===0,'upload body samples equal the source (past the 4 ms edge fade)');ok(f[0]===0,'first sample is faded to 0 (no click)');}
 // 2. a true stereo layer stays 2-channel
 {posts.length=0;const st=fakeBuf(2,300000,44100,3),{m,tracks}=mk([st]);await m.prepare(tracks);
  ok(posts[0].url.includes('ch=2')&&posts[0].size===300000*8,'true stereo layer is uploaded as 2 channels');}
 // 3. the long loops yield: a 6 s stereo layer must not hold the thread for more than a slice at a time
 {const big=fakeBuf(2,44100*6,44100,5),{m,tracks}=mk([big]);let worst=0,last=performance.now(),run=true;
  (async()=>{while(run){await sleep(0);const n=performance.now();worst=Math.max(worst,n-last);last=n}})();
  await m.prepare(tracks);run=false;await sleep(5);
  ok(worst<60,'event loop never blocked more than 60 ms while preparing a 6 s stereo layer (worst '+worst.toFixed(1)+' ms)');}
 // 4. applyMix is coalesced: 60 rapid fader updates -> a handful of bridge calls, last state wins, every promise resolves
 {const{m,tracks}=mk([fakeBuf(1,50000,44100,7)]);await m.prepare(tracks);calls.setMix.length=0;mixDelay=15;
  const ps=[];for(let i=0;i<60;i++){const t=tracks.map(x=>({...x,volume:i/59}));ps.push(m.applyMix(t,10))}
  await Promise.all(ps);mixDelay=0;
  ok(calls.setMix.length<=3,'60 applyMix calls became '+calls.setMix.length+' setMix bridge calls');
  ok(Math.abs(calls.setMix.at(-1).items[0].gain-1)<1e-9,'the newest fader value is the one applied last');}
 // 5. take download: raw bytes over the loopback socket, bridge fallback when it fails
 {const{m}=mk([]);await m.ensureStarted();calls.readTake=0;const out=await m.readTake(1200000);
  ok(out.length===1200000&&out[0]===0.25&&out[1199999]===0.25&&calls.readTake===0,'take is read over /take without touching the Base64 bridge');
  const f0=globalThis.fetch;globalThis.fetch=async()=>{throw new Error('blocked')};
  const out2=await m.readTake(300000);ok(out2[0]===0.5&&calls.readTake>0,'take falls back to the Base64 bridge when the socket fails');globalThis.fetch=f0;}
 // 6. backpressure: stem work waits while the output is underrunning, then proceeds
 {const{m,tracks}=mk([fakeBuf(1,40000,44100,9)]);await m.ensureStarted();
  let t0=performance.now();await m.prepare(tracks);const calmMs=performance.now()-t0;
  const{m:m2,tracks:tr2}=mk([fakeBuf(1,40000,44100,11)]);await m2.ensureStarted();m2.noteHealth(5,true);
  t0=performance.now();await m2.prepare(tr2);const slowMs=performance.now()-t0;
  ok(slowMs>=1000&&slowMs<3500&&calmMs<300,'stem work backs off ~1.5 s after an underrun (healthy '+calmMs.toFixed(0)+' ms, after underrun '+slowMs.toFixed(0)+' ms)');}
 console.log(fails?fails+' check(s) failed':'all native flow checks passed');process.exit(fails?1:0);
})();
