const SR=48000;
function run(path,x,key,scale,strength,retune){let reply=null;global.self={postMessage:m=>{reply=m}};delete require.cache[require.resolve(path)];require(path);global.self.onmessage({data:{type:'autotune',channels:[x.buffer.slice(0)],sampleRate:SR,key,scale,strength,retuneSpeedMs:retune}});return new Float32Array(reply.channels[0])}
function track(y){const hop=480,win=2400,minL=Math.floor(SR/500),maxL=Math.floor(SR/100),out=[];for(let o=0;o+win<=y.length;o+=hop){let best=0,bestL=0;for(let L=minL;L<=maxL;L++){let s=0,e1=0,e2=0;for(let i=0;i+L<win;i++){const a=y[o+i],b=y[o+i+L];s+=a*b;e1+=a*a;e2+=b*b}const r=s/Math.sqrt(e1*e2+1e-12);if(r>best){best=r;bestL=L}}out.push(bestL?SR/bestL:0)}return out}
const N=SR*2;
for(const hz of [225,233,240]){
  const x=new Float32Array(N).map((_,i)=>0.4*Math.sin(2*Math.PI*hz*i/SR));
  const y=run('/tmp/t/new/audio.worker.js',x,'C','Major',100,5);
  const tr=track(y).map(Math.round);
  const flick=tr.filter(f=>f&&f>0).length;
  const octErr=tr.filter(f=>f&&(Math.abs(f-tr[Math.floor(tr.length/2)]/2)<4||Math.abs(f-tr[Math.floor(tr.length/2)]*2)<8)).length;
  console.log(`pure ${hz} Hz → C major: median out ${tr.slice(20).sort((a,b)=>a-b)[Math.floor((tr.length-20)/2)]} Hz, octave-error frames ${octErr}/${tr.length}`);
  console.log('   ', tr.slice(20,50).join(' '));
}
