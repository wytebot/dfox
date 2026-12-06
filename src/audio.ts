export type EffectKey = 'pitch'|'compressor'|'eq'|'echo'|'reverb'|'bass'|'chorus'|'gate'|'deesser'|'saturation'|'limiter'|'stereo'|'highpass'|'flanger'|'phaser'|'tremolo';
export type EffectState = {enabled:boolean; amount:number; mix:number; preset:string; timeMs?:number; feedback?:number; strength?:number;retuneSpeedMs?:number};
export type AudioClip = {id:string;buffer:AudioBuffer;offsetMs:number;effects?:Record<EffectKey,EffectState>;volume?:number;pan?:number;pitchSemitones?:number;dry?:AudioBuffer};
export type Track = {id:string;name:string;kind:'vocal'|'beat'|'choir';color:string;buffer:AudioBuffer;clips?:AudioClip[];volume:number;pan:number;muted:boolean;solo:boolean;pitchSemitones?:number;offsetMs?:number;effects:Record<EffectKey,EffectState>;createdAt:number};
export function trackClips(t:Track):AudioClip[]{return t.clips?.length?t.clips:[{id:`${t.id}:main`,buffer:t.buffer,offsetMs:t.offsetMs||0}]};
export const defaultEffects = ():Record<EffectKey,EffectState> => ({
 pitch:{enabled:false,amount:50,mix:100,preset:'Natural',strength:70,retuneSpeedMs:55}, compressor:{enabled:true,amount:35,mix:100,preset:'Vocal'}, eq:{enabled:true,amount:50,mix:100,preset:'Vocal clarity'}, echo:{enabled:false,amount:25,mix:24,preset:'8th note bounce',timeMs:240,feedback:32}, reverb:{enabled:false,amount:18,mix:12,preset:'Small club'}, bass:{enabled:false,amount:35,mix:35,preset:'Warmth'}, chorus:{enabled:false,amount:25,mix:25,preset:'Subtle double'}, gate:{enabled:false,amount:25,mix:100,preset:'Gentle'}, deesser:{enabled:false,amount:35,mix:100,preset:'Soft S control'}, saturation:{enabled:false,amount:18,mix:22,preset:'Warm tape'}, limiter:{enabled:false,amount:35,mix:100,preset:'Transparent peak'}, stereo:{enabled:false,amount:45,mix:45,preset:'Natural width'}, highpass:{enabled:true,amount:28,mix:100,preset:'Vocal rumble cut'}, flanger:{enabled:false,amount:35,mix:22,preset:'Classic sweep'}, phaser:{enabled:false,amount:38,mix:28,preset:'Warm phase'}, tremolo:{enabled:false,amount:28,mix:55,preset:'Soft pulse'}
});
/** Beats are instrumentals: every voice effect starts bypassed (still fully editable by hand). */
export const beatEffects=():Record<EffectKey,EffectState>=>{const e=defaultEffects();(Object.keys(e) as EffectKey[]).forEach(k=>{e[k]={...e[k],enabled:false}});return e};
/** A voice track waiting for its first recording holds a one-sample silent buffer. */
export const isEmptyTrack=(t:Track)=>trackClips(t).every(c=>c.buffer.length<=1);
export const NUDGE_MIN=-1000,NUDGE_MAX=2000;
export function trackRate(t:Pick<Track,'pitchSemitones'|'effects'>){const semis=(t.pitchSemitones||0)+(t.effects.pitch?.enabled?(t.effects.pitch.amount-50)*.24*((t.effects.pitch.strength??70)/100):0);return Math.pow(2,semis/12)}
export function trackSpan(t:Track){const clips=trackClips(t);const rates=clips.map(c=>trackRate({...t,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects}));const offset=Math.min(...clips.map(c=>c.offsetMs/1000));const end=Math.max(0,...clips.map((c,i)=>c.offsetMs/1000+c.buffer.duration/rates[i]));return{rate:rates[0]||1,offset,end}}
export const presets = [
 {name:'Afrobeats Lead',genre:'Afrobeats',desc:'Forward, warm lead with controlled ambience',values:{compressor:48,eq:55,reverb:18,echo:14,bass:28}},
 {name:'Amapiano Smooth',genre:'Amapiano',desc:'Soft top end, round low mids and space',values:{compressor:34,eq:42,reverb:32,echo:24,bass:36}},
 {name:'Rap Presence',genre:'Rap',desc:'Dry, present vocal with firm dynamics',values:{compressor:66,eq:65,reverb:8,echo:6,bass:18}},
 {name:'Trap Edge',genre:'Trap',desc:'Bright attack, tighter low end and rhythmic echo',values:{compressor:72,eq:72,reverb:15,echo:34,bass:22}},
 {name:'R&B Velvet',genre:'R&B',desc:'Smooth compression and lush stereo space',values:{compressor:42,eq:48,reverb:42,echo:26,bass:32}},
 {name:'Gospel Lead',genre:'Gospel',desc:'Open, sustained vocal with hall ambience',values:{compressor:40,eq:52,reverb:48,echo:12,bass:24}},
 {name:'Acoustic Natural',genre:'Acoustic',desc:'Gentle control with minimal colour',values:{compressor:22,eq:40,reverb:14,echo:4,bass:18}},
 {name:'Bright Pop',genre:'Pop',desc:'Clear upper mids and polished dynamics',values:{compressor:52,eq:70,reverb:22,echo:12,bass:20}},
 {name:'Soft Spoken',genre:'Spoken',desc:'Intelligible, close and restrained',values:{compressor:58,eq:62,reverb:4,echo:0,bass:14}},
 {name:'Dancehall Bounce',genre:'Dancehall',desc:'Punchy vocal with rhythmic delay and warm low mids',values:{compressor:62,eq:58,reverb:14,echo:42,bass:38,saturation:22,deesser:32}},
 {name:'UK Drill Focus',genre:'Drill',desc:'Dry, tight and forward with controlled low end',values:{compressor:76,eq:68,reverb:5,echo:8,bass:12,saturation:18,limiter:58}},
 {name:'Lo-fi Intimate',genre:'Lo-fi',desc:'Softened top end, gentle tape colour and close space',values:{compressor:38,eq:32,reverb:22,echo:16,bass:42,saturation:48,stereo:18}},
 {name:'Indie Air',genre:'Indie',desc:'Open vocal with restrained width and room ambience',values:{compressor:28,eq:62,reverb:34,echo:10,bass:18,chorus:24,stereo:46}},
 {name:'Soulful Lead',genre:'Soul',desc:'Smooth dynamics, warm body and expressive room',values:{compressor:44,eq:52,reverb:36,echo:22,bass:34,deesser:28}},
 {name:'Choir Bed',genre:'Choir',desc:'Soft layered-space starting point for harmony tracks',values:{compressor:32,eq:48,reverb:58,echo:12,bass:20,chorus:32,stereo:68}},
 {name:'Bright Female Pop',genre:'Pop',desc:'Clear presence, smooth sibilance and controlled air',values:{compressor:48,eq:72,reverb:20,echo:14,bass:14,deesser:48,limiter:42}},
 {name:'Afro Soul',genre:'Afro Soul',desc:'Warm rounded vocal with organic ambience',values:{compressor:40,eq:54,reverb:30,echo:18,bass:38,saturation:24,stereo:38}}
];
function effectMix(ctx:BaseAudioContext,last:AudioNode,node:AudioNode,state:EffectState):AudioNode {
 const wet=ctx.createGain(),dry=ctx.createGain(),sum=ctx.createGain();
 const mix=Math.max(0,Math.min(1,state.mix/100));wet.gain.value=mix;dry.gain.value=1-mix;
 last.connect(dry);dry.connect(sum);last.connect(node);node.connect(wet);wet.connect(sum);return sum;
}
const impulseCache=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>();
function impulse(ctx:BaseAudioContext,amount:number,preset:string){
 const cache=impulseCache.get(ctx)||new Map<string,AudioBuffer>();if(!impulseCache.has(ctx))impulseCache.set(ctx,cache);
 const live=typeof OfflineAudioContext==='undefined'||!(ctx instanceof OfflineAudioContext);
 const cacheKey=`${ctx.sampleRate}:${amount}:${preset}:${live?'live':'full'}`;const cached=cache.get(cacheKey);if(cached)return cached;
 const duration=preset==='Large hall'?3.8:preset==='Cathedral'?5.2:preset==='Long and narrow'?2.6:preset==='Stereo width'?1.8:preset==='Small club'?.9:preset==='Medium room'?1.35:1.1;
 const length=Math.max(1,Math.floor(ctx.sampleRate*duration*(.65+amount/180)*(live?.6:1))),b=ctx.createBuffer(2,length,ctx.sampleRate);
 for(let c=0;c<2;c++){const d=b.getChannelData(c);for(let i=0;i<length;i++){const z=Math.sin((i+1)*127.1+(c+1)*311.7)*43758.5453;const noise=(z-Math.floor(z))*2-1;d[i]=noise*Math.pow(1-i/length,2.2)*(c===0?1:.94)}}cache.set(cacheKey,b);return b;
}
export function connectTrackEffects(ctx:BaseAudioContext,source:AudioNode,fx:Record<EffectKey,EffectState>,when=0,stoppables:AudioScheduledSourceNode[]=[]){
 let last=source;
 const add=(key:EffectKey,node:AudioNode)=>{if(fx[key]?.enabled)last=effectMix(ctx,last,node,fx[key])};
 if(fx.highpass.enabled){const f=ctx.createBiquadFilter();f.type='highpass';f.frequency.value=fx.highpass.preset==='Plosive cleanup'?150:fx.highpass.preset==='Thin radio'?240:55+fx.highpass.amount*1.15;f.Q.value=.707;add('highpass',f)}
 if(fx.gate.enabled){const n=ctx.createDynamicsCompressor();n.threshold.value=-58+fx.gate.amount*.32;n.knee.value=4;n.ratio.value=fx.gate.preset==='Strong gate'?12:5;n.attack.value=.003;n.release.value=.09;add('gate',n)}
 if(fx.eq.enabled){const f=ctx.createBiquadFilter();const p=fx.eq.preset;f.type=p==='Telephone'?'bandpass':p==='Brightness'?'highshelf':p==='Low and high boost'?'lowshelf':'peaking';f.frequency.value=p==='Telephone'?1450:p==='Brightness'?4200:p==='Mid-range scoop'?650:p==='Low and high boost'?180:2800;f.Q.value=p==='Telephone'?1.15:.85;f.gain.value=p==='Mid-range scoop'?-3-fx.eq.amount*.07:p==='Low and high boost'?fx.eq.amount*.08:(fx.eq.amount-45)*.22;add('eq',f)}
 if(fx.bass.enabled){const f=ctx.createBiquadFilter();f.type='lowshelf';f.frequency.value=fx.bass.preset==='Deep bass'?65:fx.bass.preset==='Bass lift'?95:125;f.gain.value=fx.bass.amount*.14;add('bass',f)}
 if(fx.deesser.enabled){const f=ctx.createBiquadFilter();f.type='highshelf';f.frequency.value=fx.deesser.preset==='Air control'?9000:6200;f.gain.value=-(2+fx.deesser.amount*.13);add('deesser',f)}
 if(fx.compressor.enabled){const c=ctx.createDynamicsCompressor();c.threshold.value=-8-fx.compressor.amount*.42;c.knee.value=fx.compressor.preset==='Heavy'?4:18;c.ratio.value=fx.compressor.preset==='Gentle'?2:fx.compressor.preset==='Heavy'?8:fx.compressor.preset==='Rap punch'?6:2+fx.compressor.amount/16;c.attack.value=.003+(.03*(1-fx.compressor.amount/100));c.release.value=.08+fx.compressor.amount*.002;add('compressor',c)}
 if(fx.saturation.enabled){const sh=ctx.createWaveShaper();const curve=new Float32Array(2048);const drive=1+fx.saturation.amount*.09;for(let i=0;i<curve.length;i++){const x=i*2/(curve.length-1)-1;curve[i]=Math.tanh(x*drive)/Math.tanh(drive)}sh.curve=curve;sh.oversample='4x';add('saturation',sh)}
 if(fx.chorus.enabled){
  // Two independently modulated, panned delay voices create a real one-track doubler.
  const sum=ctx.createGain();
  for(let i=0;i<2;i++){const d=ctx.createDelay(.06),lfo=ctx.createOscillator(),depth=ctx.createGain(),pan=ctx.createStereoPanner();d.delayTime.value=i===0?.014:.022;lfo.frequency.value=(fx.chorus.preset==='Wide chorus'?.52:fx.chorus.preset==='Thick vocal'?.24:.31)*(i===0?1:1.37);depth.gain.value=.0007+fx.chorus.amount*.00009;lfo.connect(depth);depth.connect(d.delayTime);pan.pan.value=i===0?-.58:.58;last.connect(d);d.connect(pan);pan.connect(sum);lfo.start(when);stoppables.push(lfo)}
  last=effectMix(ctx,last,sum,fx.chorus);
 }
 if(fx.echo.enabled){const d=ctx.createDelay(1.5),fb=ctx.createGain();const presetTime=fx.echo.preset==='Right to left'?420:fx.echo.preset==='8th note bounce'?240:fx.echo.preset==='Resonant buzz'?90:fx.echo.preset==='Slinky'?310:fx.echo.preset==='Coin drop'?160:fx.echo.preset==='Slapback'?110:fx.echo.preset==='Dotted quarter'?360:fx.echo.preset==='Ping-pong'?430:fx.echo.preset==='Triplet bounce'?320:180;d.delayTime.value=Math.max(.02,Math.min(1.5,(fx.echo.timeMs??presetTime)/1000));fb.gain.value=Math.min(.78,Math.max(0,(fx.echo.feedback??Math.min(72,8+fx.echo.amount*.5))/100));d.connect(fb);fb.connect(d);add('echo',d)}
 if(fx.reverb.enabled){const c=ctx.createConvolver();c.buffer=impulse(ctx,fx.reverb.amount,fx.reverb.preset);add('reverb',c)}
 if(fx.stereo.enabled){
  const up=ctx.createGain();up.channelCount=2;up.channelCountMode='explicit';up.channelInterpretation='speakers';last.connect(up);
  const split=ctx.createChannelSplitter(2),merge=ctx.createChannelMerger(2),out=ctx.createGain();up.connect(split);
  const width=fx.stereo.preset==='Narrow centre'?.25:fx.stereo.preset==='Wide vocal'?1.8:.7;const a=(1+width)/2,b=(1-width)/2;
  const ll=ctx.createGain(),lr=ctx.createGain(),rl=ctx.createGain(),rr=ctx.createGain();ll.gain.value=a;lr.gain.value=b;rl.gain.value=b;rr.gain.value=a;
  split.connect(ll,0);split.connect(lr,0);split.connect(rl,1);split.connect(rr,1);ll.connect(merge,0,0);rl.connect(merge,0,0);lr.connect(merge,0,1);rr.connect(merge,0,1);merge.connect(out);
  const wet=ctx.createGain(),dry=ctx.createGain(),sum=ctx.createGain(),mix=fx.stereo.mix/100;wet.gain.value=mix;dry.gain.value=1-mix;out.connect(wet);wet.connect(sum);last.connect(dry);dry.connect(sum);last=sum;
 }
 if(fx.flanger.enabled){const d=ctx.createDelay(.05),lfo=ctx.createOscillator(),depth=ctx.createGain();d.delayTime.value=.006;lfo.frequency.value=.12+fx.flanger.amount*.012;depth.gain.value=.001+fx.flanger.amount*.00008;lfo.connect(depth);depth.connect(d.delayTime);lfo.start(when);stoppables.push(lfo);add('flanger',d)}
 if(fx.phaser.enabled){let chain:AudioNode=last;const lfo=ctx.createOscillator(),mod=ctx.createGain();lfo.frequency.value=.08+fx.phaser.amount*.006;mod.gain.value=120+fx.phaser.amount*8;lfo.connect(mod);for(let i=0;i<4;i++){const a=ctx.createBiquadFilter();a.type='allpass';a.frequency.value=500+i*420;mod.connect(a.frequency);chain.connect(a);chain=a}lfo.start(when);stoppables.push(lfo);last=effectMix(ctx,last,chain,fx.phaser)}
 if(fx.tremolo.enabled){const g=ctx.createGain(),lfo=ctx.createOscillator(),depth=ctx.createGain();g.gain.value=1;lfo.frequency.value=.8+fx.tremolo.amount*.08;depth.gain.value=.05+fx.tremolo.amount*.004;lfo.connect(depth);depth.connect(g.gain);lfo.start(when);stoppables.push(lfo);add('tremolo',g)}
 if(fx.limiter.enabled){const c=ctx.createDynamicsCompressor();c.threshold.value=-2-fx.limiter.amount*.12;c.knee.value=0;c.ratio.value=20;c.attack.value=.001;c.release.value=.06;add('limiter',c)}
 return last;
}
type Live={gain:GainNode;pan:StereoPannerNode;clipVolume:number;clipPan:number}[];
/** Start a source so that timeline position `seek` (seconds) plays at `when`. Handles positive and negative nudge. */
function startSource(src:AudioBufferSourceNode,when:number,offsetMs:number,rate:number,seek=0){
 const bufferStart=(seek-offsetMs/1000)*rate,dur=src.buffer!.duration;
 if(bufferStart>=dur)return false;
 if(bufferStart>=0)src.start(when,bufferStart);else src.start(when+(-bufferStart/rate),0);
 return true;
}
export class AudioStudio{
 ctx:AudioContext;master:GainNode;analyser:AnalyserNode;safetyLimiter:DynamicsCompressorNode;
 stream?:MediaStream;recorder?:MediaRecorder;monitorNode?:MediaStreamAudioSourceNode;monitorGain?:GainNode;
 chunks:Blob[]=[];recording=false;recordStart=0;playing=false;startAt=0;duration=0;
 private workletLoad?:Promise<void>;
 private workletCapture?:{source:MediaStreamAudioSourceNode;node:AudioWorkletNode;silent:GainNode;chunks:Float32Array[];onStop:(buffer:AudioBuffer)=>void|Promise<void>;onError?:(e:unknown)=>void};
 private sources:AudioBufferSourceNode[]=[];private extras:AudioScheduledSourceNode[]=[];private live=new Map<string,Live>();
 private endTimer?:number;private meterBuf:Float32Array<ArrayBuffer>;
 constructor(){
  this.ctx=new AudioContext({latencyHint:'balanced'});
  this.master=this.ctx.createGain();this.master.gain.value=.82;
  this.analyser=this.ctx.createAnalyser();this.analyser.fftSize=1024;this.meterBuf=new Float32Array(this.analyser.fftSize) as Float32Array<ArrayBuffer>;
  this.safetyLimiter=this.ctx.createDynamicsCompressor();
  const l=this.safetyLimiter;l.threshold.value=-1.2;l.knee.value=0;l.ratio.value=12;l.attack.value=.002;l.release.value=.12;
  this.master.connect(l);l.connect(this.analyser);this.analyser.connect(this.ctx.destination);
  // Opening the microphone can suspend/interrupt output on Android WebView and iOS; keep the beat running.
  this.ctx.onstatechange=()=>{if((this.playing||this.recording)&&this.ctx.state!=='running')void this.ctx.resume().catch(()=>{})};
 }
 /** Peak of the live mic input (0..1) and an optional one-shot warning when the mic itself clips. */
 inputPeak=0;clipWarned=false;onClip?:()=>void;
 /** Fixed centre playhead: timeline position (s) while stopped, where recording started, and the active cursor. */
 headSec=0;recordFrom=0;
 cursor(){return this.playing?this.position():this.headSec}
 async prepareRecorder(){if(!(this.ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined'))return;try{this.workletLoad??=this.ctx.audioWorklet.addModule('/audio-recorder.worklet.js');await this.workletLoad}catch{this.workletLoad=undefined}}
 async ready(){if(this.ctx.state!=='running')await this.ctx.resume()}
 /** Output level 0..1 (RMS-ish, for the meter). */
 level(){this.analyser.getFloatTimeDomainData(this.meterBuf);let s=0;for(let i=0;i<this.meterBuf.length;i++)s+=this.meterBuf[i]*this.meterBuf[i];return Math.min(1,Math.sqrt(s/this.meterBuf.length)*3.2)}
 /** Seconds since playback started (0 when stopped). */
 position(){return this.playing?Math.max(0,Math.min(this.duration,this.ctx.currentTime-this.startAt)):0}
 async requestMic(){
  await this.ready();
  if(this.stream?.active)return this.stream;
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Microphone unavailable');
  this.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:true,autoGainControl:false,channelCount:1},video:false});
  return this.stream;
 }
 /** Studio input stage: rumble/handling-noise cut (24 dB/oct high-pass at 85 Hz), hiss roll-off above 17 kHz.
  * Everything the mic hears goes through this BEFORE it is recorded or monitored, so the raw take is already clean. */
 inputChain(source:AudioNode){
  const hp1=this.ctx.createBiquadFilter(),hp2=this.ctx.createBiquadFilter(),lp=this.ctx.createBiquadFilter();
  hp1.type='highpass';hp1.frequency.value=85;hp1.Q.value=.707;
  hp2.type='highpass';hp2.frequency.value=85;hp2.Q.value=.707;
  lp.type='lowpass';lp.frequency.value=17000;lp.Q.value=.707;
  source.connect(hp1);hp1.connect(hp2);hp2.connect(lp);
  return {out:lp as AudioNode,nodes:[hp1,hp2,lp] as AudioNode[]};
 }
 async setMonitor(enabled:boolean){
  if(enabled){
   const stream=await this.requestMic();
   this.monitorNode?.disconnect();this.monitorGain?.disconnect();
   this.monitorNode=this.ctx.createMediaStreamSource(stream);this.monitorGain=this.ctx.createGain();this.monitorGain.gain.value=.18;
   const mc=this.inputChain(this.monitorNode);mc.out.connect(this.monitorGain);this.monitorGain.connect(this.master);
  }else{
   this.monitorNode?.disconnect();this.monitorGain?.disconnect();this.monitorNode=undefined;this.monitorGain=undefined;
   if(!this.recording){this.stream?.getTracks().forEach(t=>t.stop());this.stream=undefined}
  }
 }
 async record(onStop:(buffer:AudioBuffer)=>void|Promise<void>,onError?:(e:unknown)=>void){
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
    this.clipWarned=false;this.inputPeak=0;
    const capture={source,node,silent,chunks,onStop,onError};
    node.port.onmessage=event=>{
     const data=event.data as {type:string;buffer?:ArrayBuffer};
     if(data.type==='chunk'&&data.buffer){const c=new Float32Array(data.buffer);chunks.push(c);let pk=0;for(let i=0;i<c.length;i++){const a=c[i]<0?-c[i]:c[i];if(a>pk)pk=a}this.inputPeak=Math.max(pk,this.inputPeak*.9);if(pk>=.98&&!this.clipWarned){this.clipWarned=true;this.onClip?.()}}
     if(data.type==='flushed'){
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
  rec.start();this.recording=true;this.recordStart=performance.now();
 }
 stopRecord(){
  if(this.workletCapture){this.workletCapture.node.port.postMessage({type:'flush'});return}
  if(this.recorder&&this.recorder.state!=='inactive')this.recorder.stop();this.recording=false;
 }
 async importAudio(file:Blob){await this.ready();return this.ctx.decodeAudioData(await file.arrayBuffer())}
 private addTrack(track:Track,when:number,seek:number,audible:boolean){
  const liveNodes:Live=[];
  for(const clip of trackClips(track)){
   const rate=trackRate({...track,pitchSemitones:clip.pitchSemitones??track.pitchSemitones,effects:clip.effects||track.effects});
   const src=this.ctx.createBufferSource();src.buffer=clip.buffer;src.playbackRate.value=rate;
   const processed=connectTrackEffects(this.ctx,src,clip.effects||track.effects,when,this.extras);
   const gain=this.ctx.createGain();gain.gain.value=audible?track.volume*(clip.volume??1):0;
   const pan=this.ctx.createStereoPanner();pan.pan.value=clip.pan??track.pan;
   processed.connect(gain);gain.connect(pan);pan.connect(this.master);
   if(!startSource(src,when,clip.offsetMs,rate,seek)){src.disconnect();continue}
   this.sources.push(src);liveNodes.push({gain,pan,clipVolume:clip.volume??1,clipPan:clip.pan??0});
   src.onended=()=>{this.sources=this.sources.filter(s=>s!==src)};
  }
  if(liveNodes.length)this.live.set(track.id,liveNodes);
 }
 /** Starts playback. Resolves false when nothing is audible. */
 async play(tracks:Track[],onEnded?:()=>void,from=0){
  await this.ready();this.stop();
  const soloing=tracks.some(t=>t.solo),audibleOf=(t:Track)=>!t.muted&&(!soloing||t.solo);
  if(!tracks.some(audibleOf))return false;
  const when=this.ctx.currentTime+.06;
  // every track gets a (possibly silent) source so mute/solo can be toggled live without a restart
  for(const t of tracks)this.addTrack(t,when,from,audibleOf(t));
  this.playing=true;this.startAt=when-from;this.duration=Math.max(...tracks.map(t=>trackSpan(t).end));
  this.endTimer=window.setTimeout(()=>{this.stop();onEnded?.()},Math.max(0,this.duration-from)*1000+250);
  return true;
 }
 /** Apply volume / pan / mute / solo changes to a running session without restarting it. */
 updateLive(tracks:Track[]){
  if(!this.playing)return;
  const soloing=tracks.some(t=>t.solo);
  for(const t of tracks){
   const n=this.live.get(t.id);if(!n)continue;
   const audible=!t.muted&&(!soloing||t.solo);
   for(const node of n){node.gain.gain.setTargetAtTime(audible?t.volume*node.clipVolume:0,this.ctx.currentTime,.02);node.pan.pan.setTargetAtTime(Math.max(-1,Math.min(1,node.clipPan+t.pan)),this.ctx.currentTime,.02)}
  }
 }
 stop(){
  if(this.endTimer)clearTimeout(this.endTimer);this.endTimer=undefined;
  for(const s of this.sources){try{s.stop()}catch{}}
  for(const e of this.extras){try{e.stop()}catch{}}
  this.sources=[];this.extras=[];this.live.clear();this.playing=false;
 }
 async renderMix(tracks:Track[]){
  if(!tracks.length)throw new Error('Nothing to render');
  const rate=Math.max(44100,Math.min(96000,tracks[0].buffer.sampleRate||48000));
  const duration=Math.max(...tracks.map(t=>trackSpan(t).end));
  // Offline rendering allocates the full stereo mix in memory. Refuse unusually
  // long sessions instead of letting a phone tab or WebView be killed by OOM.
  if(!Number.isFinite(duration)||duration<=0||duration>8*60)throw new Error('Session is too long to render safely on this device');
  const frameCount=Math.ceil((duration+2.5)*rate);
  if(!Number.isSafeInteger(frameCount)||frameCount>rate*8*60+rate*3)throw new Error('Render size exceeds the safe limit');
  const off=new OfflineAudioContext(2,frameCount,rate);
  // A gentle bus compressor followed by a fast peak catcher protects against
  // summed tracks and keeps export headroom predictable on mobile devices.
  const bus=off.createDynamicsCompressor();
  bus.threshold.value=-14;bus.knee.value=8;bus.ratio.value=2.5;bus.attack.value=.012;bus.release.value=.18;
  const peak=off.createDynamicsCompressor();
  peak.threshold.value=-1.2;peak.knee.value=0;peak.ratio.value=20;peak.attack.value=.001;peak.release.value=.08;
  bus.connect(peak);peak.connect(off.destination);
  for(const t of tracks){
   for(const clip of trackClips(t)){
    const r=trackRate({...t,pitchSemitones:clip.pitchSemitones??t.pitchSemitones,effects:clip.effects||t.effects});
    const src=off.createBufferSource();src.buffer=clip.buffer;src.playbackRate.value=r;
    const stoppables:AudioScheduledSourceNode[]=[];
    const processed=connectTrackEffects(off,src,clip.effects||t.effects,0,stoppables);
    const gain=off.createGain();gain.gain.value=t.muted?0:t.volume*(clip.volume??1);
    const pan=off.createStereoPanner();pan.pan.value=clip.pan??t.pan;
    processed.connect(gain);gain.connect(pan);pan.connect(bus);
    startSource(src,0,clip.offsetMs,r,0);
   }
  }
  const rendered=await off.startRendering();
  // Conservative peak normalization after the bus chain; never boost quiet
  // material, and leave a little margin below full scale for codec conversion.
  let peakSample=0;
  for(let c=0;c<rendered.numberOfChannels;c++){
   const data=rendered.getChannelData(c);
   for(let i=0;i<data.length;i++)peakSample=Math.max(peakSample,Math.abs(data[i]));
  }
  if(peakSample>0.98){const gain=.98/peakSample;
   for(let c=0;c<rendered.numberOfChannels;c++){const data=rendered.getChannelData(c);for(let i=0;i<data.length;i++)data[i]*=gain;}
  }
  return rendered;
 }
 dispose(){this.stop();this.stream?.getTracks().forEach(t=>t.stop());void this.ctx.close()}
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

/** Persistent background workers keep expensive audio work away from the UI thread. */
type WorkerKind='vocal'|'wav';
const workerSlots:Record<WorkerKind,{worker?:Worker;nextId:number;pending:Map<number,{resolve:(value:any)=>void;reject:(reason:Error)=>void}>}>={vocal:{nextId:1,pending:new Map()},wav:{nextId:1,pending:new Map()}};
function dispatchAudioWorker(kind:WorkerKind,payload:Record<string,unknown>,transfer:ArrayBuffer[]):Promise<any>{
 const slot=workerSlots[kind];if(!slot.worker){const w=new Worker(new URL('./audio.worker.ts',import.meta.url),{type:'module'});slot.worker=w;
  w.onmessage=e=>{const id=e.data?.jobId,job=slot.pending.get(id);if(!job)return;slot.pending.delete(id);if(e.data?.error)job.reject(new Error(e.data.error));else job.resolve(e.data)};
  w.onerror=e=>{for(const job of slot.pending.values())job.reject(new Error(e.message||'Audio worker failed'));slot.pending.clear();slot.worker=undefined};
 }
 const id=slot.nextId++;return new Promise((resolve,reject)=>{slot.pending.set(id,{resolve,reject});try{slot.worker!.postMessage({...payload,jobId:id},transfer)}catch(e){slot.pending.delete(id);reject(e instanceof Error?e:new Error('Could not start background audio processing'))}});
}
function runVocalWorker(payload:{type:'harmony'|'autotune';channels:Float32Array[];sampleRate:number;voices?:readonly (readonly [string,number,number,number])[];key?:string;scale?:string;strength?:number;retuneSpeedMs?:number}){
 return dispatchAudioWorker('vocal',payload as unknown as Record<string,unknown>,payload.channels.map(c=>c.buffer)).then(e=>(e.channels as ArrayBuffer[]).map(b=>new Float32Array(b)));
}
export async function renderHarmonyStackAsync(ctx:BaseAudioContext,source:AudioBuffer,voices:readonly (readonly [string,number,number,number])[]):Promise<AudioBuffer>{
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'harmony',channels,sampleRate:source.sampleRate,voices});
 const out=ctx.createBuffer(2,source.length,source.sampleRate);out.copyToChannel(rendered[0],0);out.copyToChannel(rendered[1]||rendered[0],1);return out;
}
export async function autoTuneBuffer(ctx:BaseAudioContext,source:AudioBuffer,key:string,scale:string,strength=72,retuneSpeedMs=55):Promise<AudioBuffer>{
 const channels=Array.from({length:source.numberOfChannels},(_,i)=>new Float32Array(source.getChannelData(i)));
 const rendered=await runVocalWorker({type:'autotune',channels,sampleRate:source.sampleRate,key,scale,strength,retuneSpeedMs});
 const out=ctx.createBuffer(source.numberOfChannels,source.length,source.sampleRate);rendered.forEach((c,i)=>out.copyToChannel(c,i));return out;
}

export async function audioBufferToWavAsync(buffer:AudioBuffer):Promise<Blob>{
 const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>new Float32Array(buffer.getChannelData(i)));
 return dispatchAudioWorker('wav',{type:'wav',channels:channels.map(c=>c.buffer),sampleRate:buffer.sampleRate},channels.map(c=>c.buffer)).then(e=>new Blob([e.wav],{type:'audio/wav'}));
}
export function audioBufferToWav(buffer:AudioBuffer){
 const channels=buffer.numberOfChannels,samples=buffer.length,rate=buffer.sampleRate,bits=16,block=channels*bits/8,dataSize=samples*block;
 const ab=new ArrayBuffer(44+dataSize),v=new DataView(ab);
 const str=(o:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
 str(0,'RIFF');v.setUint32(4,36+dataSize,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,channels,true);
 v.setUint32(24,rate,true);v.setUint32(28,rate*block,true);v.setUint16(32,block,true);v.setUint16(34,bits,true);str(36,'data');v.setUint32(40,dataSize,true);
 const data:Float32Array[]=[];for(let c=0;c<channels;c++)data.push(buffer.getChannelData(c));
 let p=44;
 for(let i=0;i<samples;i++)for(let c=0;c<channels;c++){const x=Math.max(-1,Math.min(1,data[c][i]));v.setInt16(p,x<0?x*32768:x*32767,true);p+=2}
 return new Blob([ab],{type:'audio/wav'});
}
/** Min/max peaks for drawing a real waveform. Cached per buffer. */
const peakCache=new WeakMap<AudioBuffer,Map<number,Float32Array>>();
export function getPeaks(buffer:AudioBuffer,bins:number){
 let m=peakCache.get(buffer);if(!m){m=new Map();peakCache.set(buffer,m)}
 const hit=m.get(bins);if(hit)return hit;
 const out=new Float32Array(bins),ch=buffer.getChannelData(0),step=Math.max(1,Math.floor(ch.length/bins));
 for(let b=0;b<bins;b++){let max=0;const from=b*step,to=Math.min(ch.length,from+step),stride=Math.max(1,Math.floor((to-from)/64));for(let i=from;i<to;i+=stride){const a=Math.abs(ch[i]);if(a>max)max=a}out[b]=max}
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

/** Spectral-gate noise reduction. The noise profile is learned from the quietest
 * frames of the clip itself, then subtracted per frequency bin with time/frequency smoothing. */
export async function denoiseBuffer(ctx:BaseAudioContext,src:AudioBuffer,strength=0.65):Promise<AudioBuffer>{
 const N=1024,hop=256,bins=N/2+1,win=new Float32Array(N);
 for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/N);
 const out=ctx.createBuffer(src.numberOfChannels,src.length,src.sampleRate);
 const alpha=1.2+strength*2.2,floor=Math.max(.05,.32-strength*.26);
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

/** Studio-style tidy-up for a raw take: remove DC offset, then a smooth downward expander that
 * lowers the room/breath floor between phrases without chopping word tails. Threshold is learned from the take. */
export function cleanVoiceBuffer(ctx:BaseAudioContext,src:AudioBuffer):AudioBuffer{
 const out=ctx.createBuffer(src.numberOfChannels,src.length,src.sampleRate),sr=src.sampleRate;
 const ref=src.getChannelData(0),win=Math.max(128,Math.floor(sr*.02)),rmsList:number[]=[];
 for(let o=0;o+win<=ref.length;o+=win){let e=0;for(let i=o;i<o+win;i++)e+=ref[i]*ref[i];rmsList.push(Math.sqrt(e/win))}
 const sorted=[...rmsList].sort((a,b)=>a-b),floor=sorted.length?sorted[Math.floor(sorted.length*.1)]:0,loud=sorted.length?sorted[Math.floor(sorted.length*.9)]:0;
 // Only expand when the take clearly has a noise floor well below the voice.
 const thr=Math.max(.0015,floor*2.8),active=loud>thr*3;
 const att=1-Math.exp(-1/(sr*.004)),rel=1-Math.exp(-1/(sr*.18)),envA=1-Math.exp(-1/(sr*.01)),minGain=.3;
 let env=0,g=1;
 const gains=new Float32Array(src.length);
 for(let i=0;i<src.length;i++){
  const a=Math.abs(ref[i]);env+=(a-env)*(a>env?att:envA*.25);
  const target=!active||env>=thr?1:Math.max(minGain,Math.pow(env/thr,1.4));
  g+=(target-g)*(target>g?att:rel);gains[i]=g;
 }
 for(let c=0;c<src.numberOfChannels;c++){
  const x=src.getChannelData(c),d=out.getChannelData(c);let mean=0;for(let i=0;i<x.length;i++)mean+=x[i];mean/=Math.max(1,x.length);
  for(let i=0;i<x.length;i++)d[i]=(x[i]-mean)*gains[i];
 }
 return out;
}

/** Transparent look-ahead peak limiter (3 ms look-ahead, 120 ms release, channel-linked). Replaces waveshaping
 * soft-clip so loud notes are turned down smoothly instead of being distorted. */
export function limitBuffer(ctx:BaseAudioContext,src:AudioBuffer,ceiling=.89):AudioBuffer{
 const n=src.length,ch=src.numberOfChannels,sr=src.sampleRate,L=Math.max(8,Math.round(sr*.003)),rel=1-Math.exp(-1/(sr*.12));
 const req=new Float32Array(n).fill(1),data=[] as Float32Array[];
 for(let c=0;c<ch;c++)data.push(src.getChannelData(c));
 let peak=0;
 for(let i=0;i<n;i++){let a=0;for(let c=0;c<ch;c++){const v=Math.abs(data[c][i]);if(v>a)a=v}if(a>peak)peak=a;req[i]=a>ceiling?ceiling/a:1}
 const out=ctx.createBuffer(ch,n,sr);
 if(peak<=ceiling){for(let c=0;c<ch;c++)out.getChannelData(c).set(data[c]);return out}
 // sliding minimum of req over [i, i+L] (monotonic deque)
 const mn=new Float32Array(n),dq=new Int32Array(n+1);let h=0,t=0;
 for(let i=n-1;i>=-L;i--){
  if(i>=0){while(t>h&&req[dq[t-1]]>=req[i])t--;dq[t++]=i}
  const k=i<0?0:i;
  while(t>h&&dq[h]>k+L)h++;
  if(i>=0)mn[i]=req[dq[h]];
 }
 // causal box average over [i-L, i] keeps gain <= required gain at every sample, with a smooth attack ramp
 const gain=new Float32Array(n);let sum=0,g=1;
 for(let i=0;i<n;i++){
  sum+=mn[i];if(i>L)sum-=mn[i-L-1];
  const w=Math.min(i+1,L+1),sm=sum/w;
  g=sm<g?sm:g+(1-g)*rel;if(g>sm)g=sm;
  gain[i]=g;
 }
 for(let c=0;c<ch;c++){const d=out.getChannelData(c),x=data[c];for(let i=0;i<n;i++)d[i]=x[i]*gain[i]}
 return out;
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
