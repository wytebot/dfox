type Payload={jobId?:number;type:'harmony'|'autotune'|'wav';channels:ArrayBuffer[];sampleRate:number;voices?:Array<[string,number,number,number]>;key?:string;scale?:string;strength?:number;retuneSpeedMs?:number;bitDepth?:16|24|32};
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
function psolaTune(channels:Float32Array[],sr:number,sourceF0:number[],targetF0:number[],confidence:number[],hop:number){
 const n=channels[0].length,marks:number[]=[];let cursor=0;
 // Smooth the pulse-picking signal (not the audio being rendered). Raw peak
 // picking is extremely sensitive to breath/noise and can create jittery
 // pitch marks that sound like random octave jumps.
 const markSignal=new Float32Array(n),radius=7;let running=0;
 for(let i=0;i<n;i++){running+=channels[0][i];if(i>radius)running-=channels[0][i-radius-1];const count=Math.min(i+1,radius+1);markSignal[i]=running/count}
 while(cursor<n){const fi=Math.min(sourceF0.length-1,Math.floor(cursor/hop)),f=sourceF0[fi];if(!f){cursor+=Math.max(1,Math.floor(sr*.008));continue}
  const period=sr/f,search=Math.max(2,Math.floor(period*.22)),expected=Math.round(cursor),lo=Math.max(1,expected-search),hi=Math.min(n-2,expected+search);let peak=lo;
  for(let i=lo;i<=hi;i++)if(markSignal[i]>markSignal[peak])peak=i;
  marks.push(peak);cursor=peak+period;
 }
 if(marks.length<3)return channels.map(c=>new Float32Array(c));
 const out=channels.map(()=>new Float32Array(n)),weights=new Float32Array(n);let t=marks[0],markIndex=0,guard=0;
 while(t<n&&guard++<n){const fi=Math.min(sourceF0.length-1,Math.max(0,Math.floor(t/hop))),srcHz=sourceF0[fi],dstHz=targetF0[fi],conf=confidence[fi];
  if(!srcHz||!dstHz||conf<.42){t+=Math.max(1,Math.floor(sr*.006));continue}
  while(markIndex+1<marks.length&&Math.abs(marks[markIndex+1]-t)<=Math.abs(marks[markIndex]-t))markIndex++;
  const center=marks[markIndex],period=Math.max(24,Math.min(sr/65,Math.round(sr/srcHz))),half=Math.max(16,Math.floor(period));
  const outFrom=Math.max(0,Math.round(t)-half),outTo=Math.min(n,Math.round(t)+half);
  for(let oi=outFrom;oi<outTo;oi++){const rel=oi-Math.round(t),si=Math.max(0,Math.min(n-1,center+rel));const w=.5+.5*Math.cos(Math.PI*rel/half);weights[oi]+=w;for(let ch=0;ch<channels.length;ch++)out[ch][oi]+=channels[ch][si]*w}
  t+=sr/dstHz;
 }
 return channels.map((src,ch)=>{const dst=out[ch];for(let i=0;i<n;i++){if(weights[i]>.0001){const processed=dst[i]/weights[i];const wet=Math.min(1,weights[i])*.98;dst[i]=src[i]*(1-wet)+processed*wet}else dst[i]=src[i]}return dst});
}
function autoTune(channels:Float32Array[],sr:number,key:string,scale:string,strength:number,retuneSpeedMs=55){
 const tonic=semitones[key]??0,steps=scaleSteps[scale]||scaleSteps.Major,mono=new Float32Array(channels[0].length);
 for(const channel of channels)for(let i=0;i<mono.length;i++)mono[i]+=channel[i]/channels.length;
 const windowSize=Math.min(4096,Math.max(2048,Math.round(sr*.085))),hop=Math.max(256,Math.round(sr*.012));
 const f0:number[]=[],confidence:number[]=[];
 for(let start=0;start<mono.length;start+=hop){const center=Math.max(0,Math.min(mono.length-windowSize,start-Math.floor((windowSize-hop)/2)));const result=estimatePitch(mono,sr,center,Math.min(windowSize,mono.length-center));f0.push(result.hz);confidence.push(result.confidence)}
 // Reject octave jumps and isolated pitch spikes using a local median.
 const stable=f0.map((f,i)=>{if(!f||confidence[i]<.42)return 0;const local=f0.slice(Math.max(0,i-2),Math.min(f0.length,i+3)).filter(Boolean);if(local.length<2)return f;const med=median(local);return Math.abs(12*Math.log2(f/med))>5?med:f});
 const target:number[]=stable.map((f,i)=>{if(!f||confidence[i]<.42)return 0;const midi=69+12*Math.log2(f/440),note=nearestScaleNote(midi,tonic,steps),delta=(note-midi)*(1-Math.pow(1-Math.max(0,Math.min(100,strength))/100,2.2));return f*Math.pow(2,delta/12)});
 const maxCorrection=target.reduce((max,f,i)=>f&&stable[i]?Math.max(max,Math.abs(12*Math.log2(f/stable[i]))):max,0);
 if(maxCorrection<.025)return channels.map(c=>new Float32Array(c));
 // Retune speed is a smoothing time constant: fast settings follow note changes,
 // slower settings glide naturally. Smooth in cents, never across unvoiced gaps.
 const alpha=1-Math.exp(-hop/sr/(Math.max(5,retuneSpeedMs)/1000));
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
 if(p.type==='harmony'){
  const n=channels[0].length,left=new Float32Array(n),right=new Float32Array(n);for(const v of p.voices||[]){const shifted=channels.map(c=>pitchShift(c,v[1])),l=shifted[0],r=shifted[1]||l,angle=(v[2]+1)*Math.PI/4,lg=Math.cos(angle)*v[3],rg=Math.sin(angle)*v[3];for(let i=0;i<n;i++){left[i]+=l[i]*lg;right[i]+=r[i]*rg}}
  let peak=0;for(let i=0;i<n;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));if(peak>.92){const g=.92/peak;for(let i=0;i<n;i++){left[i]*=g;right[i]*=g}}out=[left,right];
 }else out=autoTune(channels,p.sampleRate,p.key||'C',p.scale||'Major',p.strength??72,p.retuneSpeedMs??55);
 const buffers=out.map(x=>x.buffer);post({jobId:p.jobId,channels:buffers},buffers);
 }catch(e){post({jobId:event.data?.jobId,error:e instanceof Error?e.message:'Vocal processing failed'})}};
