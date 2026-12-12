type Payload={jobId?:number;type:'harmony'|'autotune'|'wav'|'shift'|'steady';semitones?:number;channels:ArrayBuffer[];sampleRate:number;voices?:Array<[string,number,number,number]>;key?:string;scale?:string;strength?:number;retuneSpeedMs?:number;bitDepth?:16|24|32};
const semitones:Record<string,number>={C:0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,F:5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11};
const scaleSteps:Record<string,number[]>={Major:[0,2,4,5,7,9,11],Minor:[0,2,3,5,7,8,10],'Harmonic Minor':[0,2,3,5,7,8,11],'Pentatonic Major':[0,2,4,7,9],'Pentatonic Minor':[0,3,5,7,10]};
function pitchShift(input:Float32Array,semitones:number){
 const ratio=Math.pow(2,semitones/12),n=input.length,out=new Float32Array(n),weight=new Float32Array(n),windowSize=1024,hop=256,search=72;
 const shortLength=Math.max(windowSize,Math.ceil(n/ratio)),short=new Float32Array(shortLength);
 for(let i=0;i<shortLength;i++){const pos=i*ratio,a=Math.min(n-1,Math.floor(pos)),b=Math.min(n-1,a+1),f=pos-a;short[i]=input[a]*(1-f)+input[b]*f}
 let previous=-1;
 for(let outPos=0,frame=0;outPos<n;outPos+=hop,frame++){
  const expected=Math.round(frame*hop/ratio);let chosen=Math.max(0,Math.min(short.length-windowSize,expected));
  if(previous>=0){let best=-Infinity;const lo=Math.max(0,expected-search),hi=Math.min(short.length-windowSize,expected+search);for(let c=lo;c<=hi;c+=4){let corr=0;for(let j=0;j<Math.min(128,windowSize-hop);j+=4)corr+=out[outPos+j]*short[c+j];if(corr>best){best=corr;chosen=c}}}
  const count=Math.min(windowSize,n-outPos,short.length-chosen);for(let j=0;j<count;j++){const w=.5-.5*Math.cos(2*Math.PI*j/(windowSize-1));out[outPos+j]+=short[chosen+j]*w;weight[outPos+j]+=w}previous=chosen;
 }
 for(let i=0;i<n;i++)out[i]=weight[i]>.0001?out[i]/weight[i]:0;return out;
}
/** YIN difference/CMND estimator. Returns Hz and a confidence score; silence,
 * breath and noisy/unvoiced consonants are deliberately left untouched. */
function estimatePitch(data:Float32Array,sr:number,start:number,size:number){
 const down=4,frame=Math.min(size,data.length-start),n=Math.floor(frame/down);
 if(n<256)return{hz:0,confidence:0};
 const minLag=Math.max(2,Math.floor(sr/(1000*down))),maxLag=Math.min(Math.floor(sr/(65*down)),Math.floor(n/2)-2);
 const x=new Float32Array(n);let mean=0;
 // Low-pass each decimation group before reducing the sample rate. Taking
 // every fourth sample directly aliases upper vocal harmonics into the F0
 // band and can create octave errors on bright/noisy recordings.
 for(let i=0;i<n;i++){let v=0,count=0;for(let j=0;j<down;j++){const at=start+i*down+j;if(at<data.length){v+=data[at];count++}}x[i]=count?v/count:0;mean+=x[i]}
 mean/=n;let energy=0;for(let i=0;i<n;i++){x[i]-=mean;energy+=x[i]*x[i]}
 if(energy/n<0.000012)return{hz:0,confidence:0};
 const diff=new Float32Array(maxLag+1),cmnd=new Float32Array(maxLag+1);let running=0;
 for(let lag=1;lag<=maxLag;lag++){let sum=0;for(let i=0;i<n-lag;i+=2){const d=x[i]-x[i+lag];sum+=d*d}diff[lag]=sum;running+=sum;cmnd[lag]=running?sum*lag/running:1}
 let chosen=-1;
 for(let lag=minLag;lag<=maxLag;lag++){if(cmnd[lag]<.16){while(lag+1<=maxLag&&cmnd[lag+1]<cmnd[lag])lag++;chosen=lag;break}}
 if(chosen<0){let best=.28;for(let lag=minLag;lag<=maxLag;lag++)if(cmnd[lag]<best){best=cmnd[lag];chosen=lag}}
 if(chosen<0)return{hz:0,confidence:0};
 // Octave guards. The first dip under the threshold can be a MULTIPLE of the true period: with a non-integer period the true-period dip
 // can sit just above the threshold, so the 2x lag wins on some frames and not others, and the pitch flickers between octaves.
 // (1) If the half-lag window holds a dip that is nearly as good, the shorter period is the real one.
 // (2) Otherwise, if the 2x-lag window is CLEARLY deeper (weak fundamental / strong 2nd harmonic), take the longer period.
 // A plain "2x is as good, so take it" rule would always pick 2x on any periodic signal (every multiple of T dips), i.e. an octave low.
 {let halved=false;
  const hl=chosen/2,lo1=Math.max(minLag,Math.floor(.9*hl)),hi1=Math.min(maxLag,Math.ceil(1.1*hl));
  if(hl>=minLag){let bestH=-1;for(let lag=lo1;lag<=hi1;lag++)if(bestH<0||cmnd[lag]<cmnd[bestH])bestH=lag;
   if(bestH>0&&cmnd[bestH]<cmnd[chosen]+.08&&cmnd[bestH]<.22){chosen=bestH;halved=true}}
  if(!halved&&1.1*2*chosen<=maxLag){const lo2=Math.max(minLag,Math.floor(.9*2*chosen)),hi2=Math.ceil(1.1*2*chosen);
   let best2=-1;for(let lag=lo2;lag<=hi2;lag++)if(best2<0||cmnd[lag]<cmnd[best2])best2=lag;
   if(best2>0&&cmnd[best2]+.1<cmnd[chosen]&&cmnd[best2]<.22)chosen=best2}}
 const a=cmnd[Math.max(minLag,chosen-1)],b=cmnd[chosen],c=cmnd[Math.min(maxLag,chosen+1)],den=2*(2*b-a-c);
 const offset=Math.abs(den)>.000001?Math.max(-.5,Math.min(.5,(c-a)/den)):0;
 const hz=sr/(down*(chosen+offset)),confidence=Math.max(0,Math.min(1,1-b));
 return hz>=65&&hz<=1000?{hz,confidence}:{hz:0,confidence:0};
}
function median(values:number[]){const a=[...values].sort((x,y)=>x-y);return a.length?a[Math.floor(a.length/2)]:0}
function nearestScaleNote(midi:number,tonic:number,steps:number[]){
 const octaveBase=Math.floor(midi/12),candidates:number[]=[];
 for(let octave=octaveBase-1;octave<=octaveBase+1;octave++)for(const st of steps)candidates.push(octave*12+tonic+st);
 let best=midi,dist=Infinity;for(const note of candidates){const delta=Math.abs(note-midi);if(delta<dist){dist=delta;best=note}}
 return best;
}
/** Pitch-synchronous overlap-add (PSOLA). It changes vocal period placement,
 * not the length of the source grains, which helps preserve vocal formants. */
function fundamentalEnvelope(x:Float32Array,sr:number,cutoffHz=700){
 const n=x.length,out=new Float32Array(n),alpha=1-Math.exp(-2*Math.PI*cutoffHz/sr);
 let y=0;for(let i=0;i<n;i++){y+=alpha*(x[i]-y);out[i]=y}
 y=0;for(let i=n-1;i>=0;i--){y+=alpha*(out[i]-y);out[i]=y}
 return out;
}
function psolaTune(channels:Float32Array[],sr:number,sourceF0:number[],targetF0:number[],confidence:number[],hop:number){
 const n=channels[0].length,marks:number[]=[];let cursor=0;
 // Smooth the pulse-picking signal (not the audio being rendered). Raw peak
 // picking is extremely sensitive to breath/noise and can create jittery
 // pitch marks that sound like random octave jumps.
 // Zero-phase ~700 Hz 1-pole low-pass (forward + backward pass): keeps the fundamental's pulse and removes upper formants,
 // so they cannot drag the pitch marks around, and the marks do not shift in time.
 const markSignal=fundamentalEnvelope(channels[0],sr);
 let markWasUnvoiced=true;
 while(cursor<n){const fi=Math.min(sourceF0.length-1,Math.floor(cursor/hop)),f=sourceF0[fi];if(!f){markWasUnvoiced=true;cursor+=Math.max(1,Math.floor(sr*.008));continue}
  const period=sr/f,search=Math.max(2,Math.floor(period*.22));let expected=Math.round(cursor),lo=Math.max(1,expected-search),hi=Math.min(n-2,expected+search);
  // Voiced onset: there is no previous mark to predict from, so anchor on the strongest pulse in the first full period [cursor, cursor+period].
  if(markWasUnvoiced){lo=Math.max(1,Math.round(cursor));hi=Math.min(n-2,Math.round(cursor+period));markWasUnvoiced=false}
  if(hi<lo)break;let peak=lo;
  for(let i=lo;i<=hi;i++)if(markSignal[i]>markSignal[peak])peak=i;
  marks.push(peak);cursor=peak+period;
 }
 if(marks.length<3)return channels.map(c=>new Float32Array(c));
 const out=channels.map(()=>new Float32Array(n)),weights=new Float32Array(n);let t=marks[0],markIndex=0,guard=0,wasUnvoiced=true;
 while(t<n&&guard++<n){const fi=Math.min(sourceF0.length-1,Math.max(0,Math.floor(t/hop))),srcHz=sourceF0[fi],dstHz=targetF0[fi],conf=confidence[fi];
  if(!srcHz||!dstHz||conf<VOICED_CONF){wasUnvoiced=true;t+=Math.max(1,Math.floor(sr*.006));continue}
  while(markIndex+1<marks.length&&Math.abs(marks[markIndex+1]-t)<=Math.abs(marks[markIndex]-t))markIndex++;
  // Unvoiced -> voiced: start the first grain exactly on a pitch mark so the onset is not placed at an arbitrary phase.
  if(wasUnvoiced){while(markIndex>0&&Math.abs(marks[markIndex-1]-t)<Math.abs(marks[markIndex]-t))markIndex--;t=marks[markIndex];wasUnvoiced=false}
  const center=marks[markIndex],period=Math.max(24,Math.min(sr/65,Math.round(sr/srcHz))),half=Math.max(16,Math.floor(period));
  const outFrom=Math.max(0,Math.round(t)-half),outTo=Math.min(n,Math.round(t)+half);
  for(let oi=outFrom;oi<outTo;oi++){const rel=oi-Math.round(t),si=Math.max(0,Math.min(n-1,center+rel));const w=.5+.5*Math.cos(Math.PI*rel/half);weights[oi]+=w;for(let ch=0;ch<channels.length;ch++)out[ch][oi]+=channels[ch][si]*w}
  t+=sr/dstHz;
 }
 return channels.map((src,ch)=>{const dst=out[ch];for(let i=0;i<n;i++){if(weights[i]>.0001){const processed=dst[i]/weights[i];const wet=Math.min(1,weights[i])*.98;dst[i]=src[i]*(1-wet)+processed*wet}else dst[i]=src[i]}return dst});
}
/** One voiced/unvoiced gate for analysis AND resynthesis. Using two different values made corrected and raw audio switch on and off, which stuttered. */
const VOICED_CONF=.30;
/** Share of the note error that is corrected. Heavy by design: 85% strength already snaps almost every note to the key. */
/** Smooth correction curve: 30–50% sounds natural, 70% is tight pop, 100% is hard tune. */
function correctionAmount(strength:number){return Math.pow(Math.max(0,Math.min(100,strength))/100,1.25)}
function autoTune(channels:Float32Array[],sr:number,key:string,scale:string,strength:number,retuneSpeedMs=55){
 const tonic=semitones[key]??0,steps=scaleSteps[scale]||scaleSteps.Major,mono=new Float32Array(channels[0].length);
 for(const channel of channels)for(let i=0;i<mono.length;i++)mono[i]+=channel[i]/channels.length;
 const windowSize=Math.min(4096,Math.max(2048,Math.round(sr*.085))),hop=Math.max(256,Math.round(sr*.012));
 const f0:number[]=[],confidence:number[]=[];
 for(let start=0;start<mono.length;start+=hop){const center=Math.max(0,Math.min(mono.length-windowSize,start-Math.floor((windowSize-hop)/2)));const result=estimatePitch(mono,sr,center,Math.min(windowSize,mono.length-center));f0.push(result.hz);confidence.push(result.confidence)}
 // Reject octave jumps and isolated pitch spikes using a local median.
 const stable=f0.map((f,i)=>{if(!f||confidence[i]<VOICED_CONF)return 0;const local=f0.slice(Math.max(0,i-2),Math.min(f0.length,i+3)).filter(Boolean);if(local.length<2)return f;const med=median(local);return Math.abs(12*Math.log2(f/med))>5?med:f});
 const target:number[]=stable.map((f,i)=>{if(!f||confidence[i]<VOICED_CONF)return 0;const midi=69+12*Math.log2(f/440),note=nearestScaleNote(midi,tonic,steps),delta=(note-midi)*correctionAmount(strength);return f*Math.pow(2,delta/12)});
 const maxCorrection=target.reduce((max,f,i)=>f&&stable[i]?Math.max(max,Math.abs(12*Math.log2(f/stable[i]))):max,0);
 if(maxCorrection<.025)return channels.map(c=>new Float32Array(c));
 // Retune speed is a smoothing time constant: fast settings follow note changes,
 // slower settings glide naturally. Smooth in cents, never across unvoiced gaps.
 const alpha=1-Math.exp(-hop/sr/(Math.max(2,Math.min(60,retuneSpeedMs))/1000));
 // Zero-phase smoothing of the correction (in cents) inside each voiced run. A forward-only
 // one-pole lags behind every note change and then overshoots; averaging a forward and a backward
 // pass removes that lag, so glides stay musical and note changes do not produce a sudden step.
 const corr=new Float32Array(target.length),valid=new Uint8Array(target.length);
 for(let i=0;i<target.length;i++){if(target[i]&&stable[i]){corr[i]=1200*Math.log2(target[i]/stable[i]);valid[i]=1}}
 const fwd=new Float32Array(corr.length),bwd=new Float32Array(corr.length);
 for(let i=0,y=0;i<corr.length;i++){if(!valid[i]){y=0;continue}y=i>0&&valid[i-1]?y+(corr[i]-y)*alpha:corr[i];fwd[i]=y}
 for(let i=corr.length-1,y=0;i>=0;i--){if(!valid[i]){y=0;continue}y=i<corr.length-1&&valid[i+1]?y+(corr[i]-y)*alpha:corr[i];bwd[i]=y}
 for(let i=0;i<target.length;i++)if(valid[i])target[i]=stable[i]*Math.pow(2,((fwd[i]+bwd[i])/2)/1200);
 return psolaTune(channels,sr,stable,target,confidence,hop);
}

/**
 * Voice steadiness (used by Auto Clean). Unlike Auto Tune it never snaps to a key: it only removes the SHAKE.
 *  1. Pitch: each voiced run is split into notes at real note changes (> ~0.6 semitone jump). Inside a note the pitch contour is
 *     averaged over ~130 ms, which flattens wobble, jitter and fast tremor-vibrato but keeps the note, its slides between
 *     notes and its slow expression. Each frame's correction is capped at 80 cents, so a wrong detection can never wreck a note.
 *  2. Level: a fast loudness wobble (unsteady breath / tremolo) is pulled toward the slow loudness curve, only where the
 *     voice is clearly above the noise floor, so background noise is never boosted.
 * `amount` 0..100 scales both. Silence, breaths and consonants (unvoiced frames) pass through untouched.
 */
function steadyVoice(channels:Float32Array[],sr:number,amount:number){
 const k=Math.max(0,Math.min(100,amount))/100,n=channels[0].length,mono=new Float32Array(n);
 for(const c of channels)for(let i=0;i<n;i++)mono[i]+=c[i]/channels.length;
 const windowSize=Math.min(4096,Math.max(2048,Math.round(sr*.085))),hop=Math.max(256,Math.round(sr*.012));
 const f0:number[]=[],conf:number[]=[];
 for(let start=0;start<n;start+=hop){const center=Math.max(0,Math.min(n-windowSize,start-Math.floor((windowSize-hop)/2)));const r=estimatePitch(mono,sr,center,Math.min(windowSize,n-center));f0.push(r.hz);conf.push(r.confidence)}
 const stable=f0.map((f,i)=>{if(!f||conf[i]<VOICED_CONF)return 0;const local=f0.slice(Math.max(0,i-2),Math.min(f0.length,i+3)).filter(Boolean);if(local.length<2)return f;const med=median(local);return Math.abs(12*Math.log2(f/med))>5?med:f});
 const m=stable.length,st=new Float32Array(m);                       // contour in semitones (0 = unvoiced)
 for(let i=0;i<m;i++)st[i]=stable[i]?12*Math.log2(stable[i]/440):0;
 const half=Math.max(2,Math.round(.065/(hop/sr))),slowHalf=Math.max(2,Math.round(.065/(hop/sr)));
 const target=stable.slice(),cents=new Float32Array(m),valid=new Uint8Array(m);
 let i=0;
 while(i<m){
  if(!stable[i]){i++;continue}
  let j=i;while(j<m&&stable[j])j++;                                 // voiced run [i,j)
  // split the run into notes: a frame starts a new note when it sits > 0.6 st from the running mean of the current note for 3 frames in a row
  const cuts:number[]=[i];let sum=st[i],cnt=1,far=0;
  for(let t=i+1;t<j;t++){
   const mean=sum/cnt;
   if(Math.abs(st[t]-mean)>.6){far++;if(far>=3){cuts.push(t-2);sum=st[t-2]+st[t-1]+st[t];cnt=3;far=0;continue}}else far=0;
   sum+=st[t];cnt++;
  }
  cuts.push(j);
  for(let c=0;c+1<cuts.length;c++){
   const a=cuts[c],b=cuts[c+1];
   for(let t=a;t<b;t++){
    const lo=Math.max(a,t-slowHalf),hi=Math.min(b-1,t+slowHalf);let s=0;for(let u=lo;u<=hi;u++)s+=st[u];
    const slow=s/(hi-lo+1);
    cents[t]=Math.max(-80,Math.min(80,(slow-st[t])*100*k));valid[t]=1;
   }
  }
  i=j;
 }
 let maxC=0;for(let t=0;t<m;t++)if(valid[t])maxC=Math.max(maxC,Math.abs(cents[t]));
 let out=channels.map(c=>new Float32Array(c));
 if(maxC>=2.5){                                                     // under 2.5 cents nobody hears a difference
  // Short zero-phase smoothing of the correction itself, so it never steps between neighbouring frames.
  const alpha=1-Math.exp(-hop/sr/.02),fwd=new Float32Array(m),bwd=new Float32Array(m);
  for(let t=0,y=0;t<m;t++){if(!valid[t]){y=0;continue}y=t>0&&valid[t-1]?y+(cents[t]-y)*alpha:cents[t];fwd[t]=y}
  for(let t=m-1,y=0;t>=0;t--){if(!valid[t]){y=0;continue}y=t<m-1&&valid[t+1]?y+(cents[t]-y)*alpha:cents[t];bwd[t]=y}
  for(let t=0;t<m;t++)if(valid[t])target[t]=stable[t]*Math.pow(2,((fwd[t]+bwd[t])/2)/1200);
  out=psolaTune(channels,sr,stable,target,conf,hop);
 }
 // ---- level steadiness ----
 const win=Math.max(64,Math.round(sr*.01)),frames=Math.floor(n/win);
 if(frames>20&&k>0){
  const env=new Float32Array(frames);
  for(let f=0;f<frames;f++){let e=0;for(let x=f*win;x<(f+1)*win;x++){const v=out[0][x];e+=v*v}env[f]=Math.sqrt(e/win)}
  const sorted=Array.from(env).sort((x,y)=>x-y),floor=sorted[Math.floor(sorted.length*.1)]||0,loud=sorted[Math.floor(sorted.length*.9)]||0,gate=Math.max(.004,Math.min(floor*4,loud*.3));
  const slowEnv=new Float32Array(env),aL=1-Math.exp(-1/15);       // ~150 ms at 10 ms frames
  for(let f=1,y=env[0];f<frames;f++){y+=(env[f]-y)*aL;slowEnv[f]=y}
  for(let f=frames-2,y=slowEnv[frames-1];f>=0;f--){y+=(slowEnv[f]-y)*aL;slowEnv[f]=y}
  const gain=new Float32Array(frames).fill(1);
  for(let f=0;f<frames;f++){if(env[f]>gate&&slowEnv[f]>gate)gain[f]=Math.max(.75,Math.min(1.3,Math.pow(slowEnv[f]/env[f],.75*k)))}
  // glide the per-frame gain to per-sample gain so there are no steps (no zipper noise)
  for(const ch of out){for(let f=0;f<frames;f++){const g0=gain[f],g1=f+1<frames?gain[f+1]:g0,base=f*win;for(let x=0;x<win;x++)ch[base+x]*=g0+(g1-g0)*x/win}}
 }
 return out;
}
/** Typed view of the worker's postMessage (the project's DOM-only lib has no worker global scope). */
const post=(message:unknown,transfer?:Transferable[])=>(self as unknown as {postMessage(m:unknown,t?:Transferable[]):void}).postMessage(message,transfer);
self.onmessage=(event:MessageEvent<Payload>)=>{try{const p=event.data,channels=p.channels.map(b=>new Float32Array(b));
 if(p.type==='wav'){
  const count=channels[0].length,channelCount=channels.length,bits=p.bitDepth??16,bytes=bits/8,block=channelCount*bytes,dataSize=count*block,ab=new ArrayBuffer(44+dataSize),v=new DataView(ab);
  const str=(o:number,s:string)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i))};
  str(0,'RIFF');v.setUint32(4,36+dataSize,true);str(8,'WAVE');str(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,bits===32?3:1,true);v.setUint16(22,channelCount,true);v.setUint32(24,p.sampleRate,true);v.setUint32(28,p.sampleRate*block,true);v.setUint16(32,block,true);v.setUint16(34,bits,true);str(36,'data');v.setUint32(40,dataSize,true);
  let at=44;
  for(let i=0;i<count;i++)for(let c=0;c<channelCount;c++){
   const raw=channels[c][i],finite=Number.isFinite(raw)?raw:0;
   if(bits===32){v.setFloat32(at,finite,true);at+=4}
   else {const x=Math.max(-1,Math.min(1,finite));
    if(bits===24){const d=(Math.random()-Math.random())/8388608,q=Math.max(-8388608,Math.min(8388607,Math.round((x+d)*8388607)));v.setUint8(at,q&255);v.setUint8(at+1,(q>>8)&255);v.setUint8(at+2,(q>>16)&255);at+=3}
    else {const d=(Math.random()-Math.random())/32768,q=Math.max(-32768,Math.min(32767,Math.round((x+d)*32767)));v.setInt16(at,q,true);at+=2}
   }
  }
  post({jobId:p.jobId,wav:ab},[ab]);return;
 }
 let out:Float32Array[];
 if(p.type==='shift'){out=channels.map(c=>pitchShift(c,p.semitones??0))}
 else if(p.type==='harmony'){
  const n=channels[0].length,left=new Float32Array(n),right=new Float32Array(n);for(const v of p.voices||[]){const shifted=channels.map(c=>pitchShift(c,v[1])),l=shifted[0],r=shifted[1]||l,angle=(v[2]+1)*Math.PI/4,lg=Math.cos(angle)*v[3],rg=Math.sin(angle)*v[3];for(let i=0;i<n;i++){left[i]+=l[i]*lg;right[i]+=r[i]*rg}}
  let peak=0;for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));if(peak>.92){const g=.92/peak;for(let i=0;i<n;i++){left[i]*=g;right[i]*=g}}out=[left,right];
 }else if(p.type==='steady'){out=steadyVoice(channels,p.sampleRate,p.strength??80)}
 else out=autoTune(channels,p.sampleRate,p.key||'C',p.scale||'Major',p.strength??72,p.retuneSpeedMs??55);
 const buffers=out.map(x=>x.buffer);post({jobId:p.jobId,channels:buffers},buffers);
 }catch(e){post({jobId:event.data?.jobId,error:e instanceof Error?e.message:'Vocal processing failed'})}};
