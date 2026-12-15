/** Adaptive voice noise gate for finished takes (same algorithm as public/dfox-voice-gate.worklet.js, which runs it live).
 *  It learns the input's own noise floor (the lowest level of the last ~3 s), so it works at any recording gain: the gate opens about
 *  12 dB above that floor and closes to -30 dB between words. That removes hiss ("sss"), breath and room "ahhh" noise without touching the voice. */
export function voiceGateInPlace(chs:Float32Array[],sr:number):void{
 if(!chs.length)return;
 const n=chs[0].length;if(n<2)return;
 const cEnv=1-Math.exp(-1/(sr*.008)),aUp=1-Math.exp(-1/(sr*.004)),aDown=1-Math.exp(-1/(sr*.09));
 const block=Math.floor(sr*.05),holdMax=Math.floor(sr*.15),L=Math.max(1,Math.floor(sr*.002));
 const ring=new Float32Array(60);let filled=0,ri=0,bi=0,bmin=1,p=0,g=1,open=true,hold=holdMax,floorDb=-60,floorSet=false,blocks=0;
 const gains=new Float32Array(n);
 for(let i=0;i<n;i++){
  let x=0;for(let c=0;c<chs.length;c++){const v=Math.abs(chs[c][i]);if(v>x)x=v}
  p+=(x*x-p)*cEnv;if(p<bmin)bmin=p;
  if(++bi>=block){
   if(++blocks>2){ring[ri]=10*Math.log10(bmin+1e-12);ri=(ri+1)%ring.length;if(filled<ring.length)filled++}   // the first blocks are the envelope warming up
   bi=0;bmin=1;
   if(filled>=5){let m=0;for(let k=0;k<filled;k++)m=Math.min(m,ring[k]);m=Math.max(-75,Math.min(-25,m));
    // The floor drops at once but can only rise ~3 dB per second, so a long held note cannot drag it up under the voice.
    floorDb=!floorSet||filled<ring.length?m:m<floorDb?m:Math.min(m,floorDb+.15);floorSet=true}
  }
  const lv=10*Math.log10(p+1e-12);
  if(lv>floorDb+12){open=true;hold=holdMax}
  else if(open){if(lv>floorDb+9)hold=holdMax;else if(--hold<=0)open=false}
  const t=open?1:.03;g+=(t-g)*(t>g?aUp:aDown);gains[i]=g;
 }
 // The live gate delays the audio by L samples, so the gain that was computed for a sample L later applies to it (the gate opens just before the onset).
 for(const d of chs){for(let j=0;j<n;j++)d[j]*=gains[Math.min(n-1,j+L)]}
}
