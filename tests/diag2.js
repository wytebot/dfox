const SR=48000;
function run(path,x,key,scale,strength,retune){let reply=null;global.self={postMessage:m=>{reply=m}};delete require.cache[require.resolve(path)];require(path);global.self.onmessage({data:{type:'autotune',channels:[x.buffer.slice(0)],sampleRate:SR,key,scale,strength,retuneSpeedMs:retune}});return new Float32Array(reply.channels[0])}
function track(y){const hop=480,win=2400,minL=Math.floor(SR/500),maxL=Math.floor(SR/100),out=[];for(let o=0;o+win<=y.length;o+=hop){let best=0,bestL=0;for(let L=minL;L<=maxL;L++){let s=0,e1=0,e2=0;for(let i=0;i+L<win;i++){const a=y[o+i],b=y[o+i+L];s+=a*b;e1+=a*a;e2+=b*b}const r=s/Math.sqrt(e1*e2+1e-12);if(r>best){best=r;bestL=L}}out.push(bestL?SR/bestL:0)}return out}
const N=SR*2;
const pure=new Float32Array(N).map((_,i)=>0.4*Math.sin(2*Math.PI*247*i/SR));
console.log('tracker on untouched 247 Hz sine (ground truth 247):', track(pure).slice(10,30).map(Math.round).join(' '));
const out=run('/tmp/t/new/audio.worker.js',pure,'C','Major',100,5);
console.log('tracker on tuned 247 Hz (in C major, should be unchanged):', track(out).slice(10,30).map(Math.round).join(' '));
// Scan output: how far does the wave repeat at T and 2T?
const T=Math.round(SR/247);let a=0,b=0;for(let i=SR;i<SR+4*T;i++){a+=out[i]*out[i+T];b+=out[i]*out[i+2*T]}
console.log('autocorr at T vs 2T (higher 2T would mean period doubling):', (a/(4*T)).toFixed(4), (b/(4*T)).toFixed(4));
const inCorr=(()=>{let a=0,b=0;for(let i=SR;i<SR+4*T;i++){a+=pure[i]*pure[i+T];b+=pure[i]*pure[i+2*T]}return [a,b].map(v=>(v/(4*T)).toFixed(4))})();
console.log('input same measure:', inCorr.join(' '));
