/**
 * Pure, array-based voice DSP (no AudioBuffer, no DOM) so the same code runs on the UI thread (small jobs, export)
 * and inside audio.worker.ts (anything that can freeze the screen on a long take).
 */

/** Transparent look-ahead peak limiter (3 ms look-ahead, 120 ms release, channel-linked). Returns new arrays. */
export function limitChannels(data:Float32Array[],sr:number,ceiling=.89):Float32Array[]{
 const n=data[0]?.length??0,ch=data.length,L=Math.max(8,Math.round(sr*.003)),rel=1-Math.exp(-1/(sr*.12));
 const req=new Float32Array(n).fill(1);
 let peak=0;
 for(let i=0;i<n;i++){let a=0;for(let c=0;c<ch;c++){const v=Math.abs(data[c][i]);if(v>a)a=v}if(a>peak)peak=a;req[i]=a>ceiling?ceiling/a:1}
 if(peak<=ceiling)return data.map(d=>new Float32Array(d));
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
 return data.map(x=>{const d=new Float32Array(n);for(let i=0;i<n;i++)d[i]=x[i]*gain[i];return d});
}

/** DC removal + smooth downward expander that lowers the room/breath floor between phrases. Returns new arrays. */
export function cleanVoiceChannels(data:Float32Array[],sr:number):Float32Array[]{
 const n=data[0]?.length??0,ref=data[0]??new Float32Array(0),win=Math.max(128,Math.floor(sr*.02)),rmsList:number[]=[];
 for(let o=0;o+win<=ref.length;o+=win){let e=0;for(let i=o;i<o+win;i++)e+=ref[i]*ref[i];rmsList.push(Math.sqrt(e/win))}
 const sorted=[...rmsList].sort((a,b)=>a-b),floor=sorted.length?sorted[Math.floor(sorted.length*.1)]:0,loud=sorted.length?sorted[Math.floor(sorted.length*.9)]:0;
 const thr=Math.max(.0015,floor*2.8),active=loud>thr*3;
 const att=1-Math.exp(-1/(sr*.004)),rel=1-Math.exp(-1/(sr*.18)),envA=1-Math.exp(-1/(sr*.01)),minGain=.3;
 let env=0,g=1;
 const gains=new Float32Array(n);
 for(let i=0;i<n;i++){
  const a=Math.abs(ref[i]);env+=(a-env)*(a>env?att:envA*.25);
  const target=!active||env>=thr?1:Math.max(minGain,Math.pow(env/thr,1.4));
  g+=(target-g)*(target>g?att:rel);gains[i]=g;
 }
 return data.map(x=>{const d=new Float32Array(n);let mean=0;for(let i=0;i<n;i++)mean+=x[i];mean/=Math.max(1,n);for(let i=0;i<n;i++)d[i]=(x[i]-mean)*gains[i];return d});
}

type BQ={b0:number;b1:number;b2:number;a1:number;a2:number};
function rbj(type:'hp'|'lowshelf'|'peak',sr:number,f:number,q:number,gainDb=0):BQ{
 const A=Math.pow(10,gainDb/40),w=2*Math.PI*f/sr,cs=Math.cos(w),sn=Math.sin(w),al=sn/(2*q);let b0,b1,b2,a0,a1,a2;
 if(type==='hp'){b0=(1+cs)/2;b1=-(1+cs);b2=(1+cs)/2;a0=1+al;a1=-2*cs;a2=1-al}
 else if(type==='peak'){b0=1+al*A;b1=-2*cs;b2=1-al*A;a0=1+al/A;a1=-2*cs;a2=1-al/A}
 else{const k=2*Math.sqrt(A)*al;b0=A*((A+1)-(A-1)*cs+k);b1=2*A*((A-1)-(A+1)*cs);b2=A*((A+1)-(A-1)*cs-k);a0=(A+1)+(A-1)*cs+k;a1=-2*((A-1)+(A+1)*cs);a2=(A+1)+(A-1)*cs-k}
 return{b0:b0/a0,b1:b1/a0,b2:b2/a0,a1:a1/a0,a2:a2/a0};
}
function runBQ(x:Float32Array,c:BQ){let x1=0,x2=0,y1=0,y2=0;for(let i=0;i<x.length;i++){const v=x[i],y=c.b0*v+c.b1*x1+c.b2*x2-c.a1*y1-c.a2*y2;x2=x1;x1=v;y2=y1;y1=y;x[i]=y}}

/** Declip, rumble cut, low-end body and harshness control for a raw mic take. Returns new arrays. */
export function repairVoiceChannels(data:Float32Array[],sr:number):{channels:Float32Array[];clipped:number;bassBoostDb:number}{
 let clippedN=0,bassBoostDb=2.5;const total=(data[0]?.length??0)*data.length,out:Float32Array[]=[];
 for(let c=0;c<data.length;c++){
  const x=new Float32Array(data[c]);let peak=0,mean=0;for(let i=0;i<x.length;i++){const a=Math.abs(x[i]);if(a>peak)peak=a;mean+=x[i]}
  mean/=Math.max(1,x.length);for(let i=0;i<x.length;i++)x[i]-=mean;
  peak=Math.max(peak-Math.abs(mean),1e-6);
  if(peak>.9){
   const thr=peak*.985;let i=2;
   while(i<x.length-3){
    if(Math.abs(x[i])>=thr){
     let j=i;while(j+1<x.length-2&&Math.abs(x[j+1])>=thr&&Math.sign(x[j+1])===Math.sign(x[i]))j++;
     const n=j-i+1;
     if(n>=2&&n<=120){
      clippedN+=n;const p0=x[i-1],p1=x[j+1],m0=(x[i-1]-x[i-2]),m1=(x[j+2]-x[j+1]),len=n+1;
      for(let k=i;k<=j;k++){const t=(k-(i-1))/len,t2=t*t,t3=t2*t;const v=(2*t3-3*t2+1)*p0+(t3-2*t2+t)*m0*len+(-2*t3+3*t2)*p1+(t3-t2)*m1*len,lim=Math.max(1.2,peak*1.5);x[k]=Math.max(-lim,Math.min(lim,v))}
     }
     i=j+1;
    }else i++;
   }
  }
  runBQ(x,rbj('hp',sr,40,.707));
  if(c===0){let lo=0,all=0,lp=0;const a=1-Math.exp(-2*Math.PI*250/sr);for(let i=0;i<x.length;i++){lp+=(x[i]-lp)*a;lo+=lp*lp;all+=x[i]*x[i]}const ratio=all>0?lo/all:.4;bassBoostDb=ratio<.25?5:ratio<.4?3.5:2.5}
  runBQ(x,rbj('lowshelf',sr,140,.7,bassBoostDb));
  let d=0,e=0;for(let i=1;i<x.length;i++){const q=x[i]-x[i-1];d+=q*q;e+=x[i]*x[i]}
  if(e>0&&d/e>.14)runBQ(x,rbj('peak',sr,3300,1,-2.5));
  out.push(x);
 }
 return{channels:out,clipped:clippedN/Math.max(1,total),bassBoostDb};
}

/** Loudness (RMS, 0..1) of the active part of the audio: quiet gaps are ignored. */
export function activeLevelChannels(data:Float32Array[],sr:number):number{
 const n=data[0]?.length??0,win=Math.max(64,Math.floor(sr*.02)),ch=data.length,r:number[]=[];
 for(let o=0;o+win<=n;o+=win){let e=0;for(let c=0;c<ch;c++){const x=data[c];for(let i=o;i<o+win;i++)e+=x[i]*x[i]}r.push(e/(win*ch))}
 if(!r.length)return 0;
 const s=[...r].sort((a,b)=>a-b),loud=s[Math.floor(s.length*.95)];if(loud<=1e-8)return 0;
 const thr=Math.max(4e-6,loud*.04);let sum=0,k=0;for(const v of r)if(v>=thr){sum+=v;k++}
 return k?Math.sqrt(sum/k):0;
}
/** High-frequency energy relative to total (small = dull, large = bright). */
export function brightnessOf(x:Float32Array):number{
 let d=0,e=0;for(let i=1;i<x.length;i++){const a=x[i]-x[i-1];d+=a*a;e+=x[i]*x[i]}
 return e>1e-9?d/e:0.08;
}

/** Bring the active part to a strong level (gain on every sample), then look-ahead limit. */
export function levelAndLimitChannels(data:Float32Array[],sr:number,ceiling=.89):Float32Array[]{
 const rms=activeLevelChannels(data,sr),gain=rms>0?Math.min(rms<.004?8:40,.125/rms):1;
 const scaled=data.map(x=>{const d=new Float32Array(x.length);for(let i=0;i<x.length;i++)d[i]=x[i]*gain;return d});
 return limitChannels(scaled,sr,ceiling);
}

/** Estimates the musical key (chroma + Krumhansl-Schmuckler profiles) from up to 45 s of the middle of the audio. */
export function detectKeyChannels(data:Float32Array[],sampleRate:number):{key:string;scale:'Major'|'Minor'}{
 const NAMES=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'],length=data[0]?.length??0;
 const f=Math.max(1,Math.floor(sampleRate/11025)),sr=sampleRate/f,N=4096;
 const total=Math.floor(length/f),maxLen=Math.min(total,Math.floor(sr*45)),start=Math.max(0,Math.floor((total-maxLen)/2));
 const mono=new Float32Array(maxLen),ch=data.length;
 for(let c=0;c<ch;c++){const d=data[c];for(let i=0;i<maxLen;i++){let s=0;const b=(start+i)*f;for(let k=0;k<f;k++)s+=d[b+k]||0;mono[i]+=s/(f*ch)}}
 const chroma=new Float64Array(12),win=new Float32Array(N);for(let i=0;i<N;i++)win[i]=.5-.5*Math.cos(2*Math.PI*i/N);
 const freqs:{m:number;coef:number}[]=[];for(let m=45;m<=84;m++){const hz=440*Math.pow(2,(m-69)/12);freqs.push({m,coef:2*Math.cos(2*Math.PI*hz/sr)})}
 const buf=new Float32Array(N);
 for(let o=0;o+N<=maxLen;o+=N*2){
  let rms=0;for(let i=0;i<N;i++){buf[i]=mono[o+i]*win[i];rms+=buf[i]*buf[i]}if(rms<1e-6)continue;
  for(const {m,coef} of freqs){let s1=0,s2=0;for(let i=0;i<N;i++){const s=buf[i]+coef*s1-s2;s2=s1;s1=s}chroma[m%12]+=Math.sqrt(Math.max(0,s1*s1+s2*s2-coef*s1*s2))/Math.sqrt(rms)}
 }
 const MAJ=[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],MIN=[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17];
 const corr=(p:number[],r:number)=>{let mc=0,mp=0;for(let i=0;i<12;i++){mc+=chroma[i];mp+=p[i]}mc/=12;mp/=12;let n=0,a=0,b=0;for(let i=0;i<12;i++){const x=chroma[(i+r)%12]-mc,y=p[i]-mp;n+=x*y;a+=x*x;b+=y*y}return a&&b?n/Math.sqrt(a*b):-1};
 let best=-2,key=0,scale:'Major'|'Minor'='Major';
 for(let r=0;r<12;r++){const a=corr(MAJ,r),b=corr(MIN,r);if(a>best){best=a;key=r;scale='Major'}if(b>best){best=b;key=r;scale='Minor'}}
 return{key:NAMES[key],scale};
}
