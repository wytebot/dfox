/* Onion voice noise gate. Learns the noise floor of the input by itself (lowest level of the last ~3 s), so it works at any mic gain:
 * the gate opens ~12 dB above the floor and closes to -30 dB between words, which removes hiss ("sss"), breath and room "ahhh" noise.
 * Keep in sync with src/voiceGate.ts (same algorithm, used offline for finished takes). */
class DfoxVoiceGate extends AudioWorkletProcessor{
 constructor(){
  super();
  const sr=sampleRate;
  this.cEnv=1-Math.exp(-1/(sr*.008));this.aUp=1-Math.exp(-1/(sr*.004));this.aDown=1-Math.exp(-1/(sr*.09));
  this.block=Math.floor(sr*.05);this.holdMax=Math.floor(sr*.15);this.L=Math.max(1,Math.floor(sr*.002));
  this.ring=new Float32Array(60);this.filled=0;this.ri=0;this.bi=0;this.bmin=1;this.p=0;this.g=1;this.open=true;this.hold=this.holdMax;this.floorDb=-60;this.floorSet=false;this.blocks=0;
  this.dl=[];this.di=0;
 }
 process(inputs,outputs){
  const inp=inputs[0],out=outputs[0];
  if(!inp||!inp.length){return true}
  const n=inp[0].length,chs=Math.min(inp.length,out.length);
  while(this.dl.length<chs)this.dl.push(new Float32Array(this.L));
  for(let i=0;i<n;i++){
   let x=0;for(let c=0;c<chs;c++){const v=Math.abs(inp[c][i]);if(v>x)x=v}
   this.p+=(x*x-this.p)*this.cEnv;
   if(this.p<this.bmin)this.bmin=this.p;
   if(++this.bi>=this.block){
    if(++this.blocks>2){this.ring[this.ri]=10*Math.log10(this.bmin+1e-12);this.ri=(this.ri+1)%this.ring.length;if(this.filled<this.ring.length)this.filled++}
    this.bi=0;this.bmin=1;
    if(this.filled>=5){let m=0;for(let k=0;k<this.filled;k++)m=Math.min(m,this.ring[k]);m=Math.max(-75,Math.min(-25,m));this.floorDb=!this.floorSet||this.filled<this.ring.length?m:m<this.floorDb?m:Math.min(m,this.floorDb+.15);this.floorSet=true}
   }
   const lv=10*Math.log10(this.p+1e-12);
   if(lv>this.floorDb+12){this.open=true;this.hold=this.holdMax}
   else if(this.open){if(lv>this.floorDb+9)this.hold=this.holdMax;else if(--this.hold<=0)this.open=false}
   const t=this.open?1:.03;this.g+=(t-this.g)*(t>this.g?this.aUp:this.aDown);
   for(let c=0;c<chs;c++){const d=this.dl[c],o=d[this.di];d[this.di]=inp[c][i];out[c][i]=o*this.g}
   this.di=(this.di+1)%this.L;
  }
  return true;
 }
}
registerProcessor('dfox-voice-gate',DfoxVoiceGate);
