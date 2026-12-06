const SR=48000;
function run(path, x, key, scale, strength, retune){
  let reply=null; global.self={postMessage:m=>{reply=m}};
  delete require.cache[require.resolve(path)];
  require(path);
  global.self.onmessage({data:{type:'autotune',channels:[x.buffer.slice(0)],sampleRate:SR,key,scale,strength,retuneSpeedMs:retune}});
  if(!reply||reply.error) throw new Error(reply?.error||'no reply');
  return new Float32Array(reply.channels[0]);
}
// Pitch track per 20 ms frame, via autocorrelation with parabolic-free search (good enough for comparison).
function track(y){
  const hop=480,win=2400,minL=Math.floor(SR/500),maxL=Math.floor(SR/100),out=[];
  for(let o=0;o+win<=y.length;o+=hop){
    let best=0,bestL=0;
    for(let L=minL;L<=maxL;L++){let s=0,e1=0,e2=0;for(let i=0;i+L<win;i++){const a=y[o+i],b=y[o+i+L];s+=a*b;e1+=a*a;e2+=b*b}const r=s/Math.sqrt(e1*e2+1e-12);if(r>best){best=r;bestL=L}}
    out.push(bestL?SR/bestL:0);
  }
  return out;
}
let seed=3;const rnd=()=>((seed=(seed*16807)%2147483647)/2147483647)*2-1;
// Sung glide 220 Hz -> 260 Hz over 2 s, with vibrato-free but slightly noisy voice. C major: 220=A3 (in), 247=B3 (in), 262=C4 (in).
const N=SR*2,x=new Float32Array(N);let ph=0;
for(let i=0;i<N;i++){const t=i/SR,f=220+40*t/2;ph+=2*Math.PI*f/SR;x[i]=0.4*Math.sin(ph)+0.01*rnd()}
// Also a "wobbly" note sung near 233 Hz (between A3 and B3) to test snapping transitions.
const y2=new Float32Array(N);ph=0;for(let i=0;i<N;i++){const t=i/SR,f=233+6*Math.sin(2*Math.PI*3*t);ph+=2*Math.PI*f/SR;y2[i]=0.4*Math.sin(ph)}
function med5(tr){const o=[];for(let i=0;i<tr.length;i++){const w=tr.slice(Math.max(0,i-2),i+3).filter(Boolean).sort((a,b)=>a-b);o.push(w.length?w[Math.floor(w.length/2)]:0)}return o}
function stats(tr0){const tr=med5(tr0); // total variation (sum |Δcents|) and largest single jump, over voiced frames only
  let tv=0,mx=0;for(let i=1;i<tr.length;i++){if(!tr[i]||!tr[i-1])continue;const c=Math.abs(1200*Math.log2(tr[i]/tr[i-1]));tv+=c;if(c>mx)mx=c}return{tv:tv.toFixed(0),mx:mx.toFixed(1)}
}
for(const [label,sig] of [['glide 220→260',x],['wobble near 233',y2]]){
  for(const [name,p] of [['old','/tmp/t/old/audio.worker.js'],['new','/tmp/t/new/audio.worker.js']]){
    const out=run(p,sig,'C','Major',100,5);
    const tr=track(out),inTr=track(sig);
    const s=stats(tr),si=stats(inTr);
    console.log(`${label} [${name}]: output total-variation ${s.tv} cents, largest frame jump ${s.mx} cents (input: ${si.tv}, ${si.mx})`);
  }
}
