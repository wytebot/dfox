import {useEffect,useRef} from 'react';
import type {AudioStudio} from '../audio';
import {perfTier} from '../perf';
import {SPECTRUM_BARS,type MeterState} from '../meterTap';
import {TONAL_BANDS,dbToFraction} from '../metering';

/**
 * Studio metering panel: L/R peak + RMS with hold and clip latch, phase correlation, limiter gain reduction,
 * LUFS momentary / short-term, Meyda spectrum and tonal balance.
 * Everything is drawn on ONE canvas from a requestAnimationFrame loop that reads `engine.meter.state`;
 * there is no React state in here, so metering can never trigger a re-render during playback.
 */
const H=196;
type Palette={ok:string;warn:string;rec:string;accent:string;text:string;dim:string;faint:string;track:string};

function readPalette():Palette{
 const cs=getComputedStyle(document.documentElement),v=(n:string,f:string)=>cs.getPropertyValue(n).trim()||f;
 return{ok:v('--ok','#3ecf8e'),warn:'#f5c542',rec:v('--rec','#ff1a00'),accent:v('--accent','#2f7bff'),text:v('--text','#eceef4'),dim:v('--text-2','#a0a7b6'),faint:v('--text-3','#6b7280'),track:v('--surface-3','#202024')};
}
const fmtDb=(db:number)=>db<=-100?'-∞':db.toFixed(1);
const fmtLufs=(l:number)=>Number.isFinite(l)?l.toFixed(1):'-∞';

/** green below -12 dBFS, amber to -3, red above */
function segmentBar(g:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,frac:number,p:Palette,alpha=1){
 const a=dbToFraction(-12),b=dbToFraction(-3),end=Math.max(0,Math.min(1,frac));
 g.globalAlpha=alpha;
 const seg=(from:number,to:number,color:string)=>{const f=Math.min(end,to);if(f>from){g.fillStyle=color;g.fillRect(x+from*w,y,(f-from)*w,h)}};
 seg(0,a,p.ok);seg(a,b,p.warn);seg(b,1,p.rec);
 g.globalAlpha=1;
}

function draw(g:CanvasRenderingContext2D,w:number,st:MeterState,p:Palette){
 g.clearRect(0,0,w,H);
 g.font='10px ui-monospace,Menlo,Consolas,monospace';g.textBaseline='middle';
 const x0=16,x1=w-70,bw=x1-x0;
 // --- L / R peak + RMS ---
 for(let c=0;c<2;c++){
  const y=8+c*17;
  g.fillStyle=p.dim;g.textAlign='left';g.fillText(c?'R':'L',2,y+6);
  g.fillStyle=p.track;g.fillRect(x0,y,bw,12);
  segmentBar(g,x0,y,bw,12,dbToFraction(st.rmsDb[c]),p,.5);                 // RMS body
  segmentBar(g,x0,y+3,bw,6,dbToFraction(st.peakDb[c]),p);                  // peak
  const hx=x0+dbToFraction(st.holdDb[c])*bw;g.fillStyle=p.text;g.fillRect(Math.min(x1-2,hx),y,2,12); // peak hold
  g.fillStyle=st.clip[c]?p.rec:p.track;g.beginPath();g.arc(x1+10,y+6,5,0,Math.PI*2);g.fill();         // clip latch
  g.fillStyle=st.holdDb[c]>-0.1?p.rec:p.dim;g.textAlign='right';g.fillText(fmtDb(st.holdDb[c]),w-2,y+6);
 }
 // dB scale
 g.fillStyle=p.faint;g.textAlign='center';
 for(const db of [-48,-36,-24,-12,-6,0]){const x=x0+dbToFraction(db)*bw;g.fillRect(x,40,1,3);g.fillText(String(db),Math.min(x,x1-6),50)}
 // --- phase correlation + limiter gain reduction ---
 const y2=66,half=w/2;
 g.fillStyle=p.dim;g.textAlign='left';g.fillText('PHASE',2,y2+6);
 const cx0=40,cx1=half-14,cw=cx1-cx0;
 g.fillStyle=p.track;g.fillRect(cx0,y2,cw,12);
 g.fillStyle=p.faint;g.fillRect(cx0+cw/2,y2-2,1,16);
 const cpos=cx0+((st.correlation+1)/2)*cw;
 g.fillStyle=st.correlation<-0.2?p.rec:st.correlation<0.2?p.warn:p.ok;
 g.fillRect(Math.min(cpos,cx0+cw/2),y2+2,Math.abs(cpos-(cx0+cw/2)),8);g.fillRect(cpos-1,y2,3,12);
 g.fillStyle=p.faint;g.textAlign='left';g.fillText('-1',cx0,y2+22);g.textAlign='right';g.fillText('+1',cx1,y2+22);g.textAlign='center';g.fillText(st.native?'n/a':st.correlation.toFixed(2),cx0+cw/2,y2+22);
 const gx0=half+34,gx1=w-46,gw=gx1-gx0;
 g.fillStyle=p.dim;g.textAlign='left';g.fillText('LIMIT',half+2,y2+6);
 g.fillStyle=p.track;g.fillRect(gx0,y2,gw,12);
 const gr=Math.min(1,st.grDb/12);g.fillStyle=st.grDb>6?p.rec:p.warn;g.fillRect(gx1-gr*gw,y2,gr*gw,12);
 g.fillStyle=st.grDb>0.1?p.text:p.faint;g.textAlign='right';g.fillText(`-${st.grDb.toFixed(1)} dB`,w-2,y2+6);
 // --- loudness ---
 const y3=106;g.textAlign='left';g.fillStyle=p.dim;g.fillText('LUFS',2,y3);
 g.fillStyle=p.text;g.fillText(`M ${fmtLufs(st.lufsM)}   S ${fmtLufs(st.lufsS)}`,40,y3);
 g.fillStyle=p.faint;g.textAlign='right';g.fillText(st.native?'native engine · peak only':st.meyda?'Meyda FFT':'Analyser FFT',w-2,y3);
 // --- spectrum ---
 const sy=118,sh=48,gap=1,bwid=(w-4)/SPECTRUM_BARS;
 g.fillStyle=p.accent;
 for(let i=0;i<SPECTRUM_BARS;i++){
  const f=dbToFraction(st.spectrum[i],-90,-6),bh=f*sh;
  if(bh>0.5)g.fillRect(2+i*bwid,sy+sh-bh,Math.max(1,bwid-gap),bh);
 }
 g.fillStyle=p.faint;g.fillRect(2,sy+sh,w-4,1);
 // --- tonal balance ---
 const ty=sy+sh+4,cwid=(w-4)/TONAL_BANDS.length;g.textAlign='center';
 for(let b=0;b<TONAL_BANDS.length;b++){
  const f=dbToFraction(st.bands[b],-80,-20),cxm=2+b*cwid+cwid/2;
  g.fillStyle=p.track;g.fillRect(cxm-cwid/2+4,ty,cwid-8,5);
  g.fillStyle=p.accent;g.fillRect(cxm-cwid/2+4,ty,(cwid-8)*f,5);
  g.fillStyle=p.faint;g.fillText(TONAL_BANDS[b].name,cxm,ty+16);
 }
}

export default function MeterPanel({engine}:{engine:AudioStudio}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const cv=ref.current;if(!cv)return;
  const tap=engine.meter,palette=readPalette(),low=perfTier()==='low',every=low?2:1,specEvery=low?6:3;
  tap.reset();tap.setEnabled(true);
  let raf=0,frame=0,w=0,dpr=1;
  const resize=()=>{
   dpr=Math.min(2,window.devicePixelRatio||1);w=Math.max(120,Math.round(cv.clientWidth));
   cv.width=Math.round(w*dpr);cv.height=Math.round(H*dpr);
  };
  resize();
  const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(resize):undefined;ro?.observe(cv);
  const g=cv.getContext('2d');
  const loop=(now:number)=>{
   raf=requestAnimationFrame(loop);
   if(!g||document.hidden)return;
   frame++;if(frame%every)return;
   tap.update(now);
   if(frame%specEvery===0)tap.updateSpectrum(now);
   g.setTransform(dpr,0,0,dpr,0,0);
   draw(g,w,tap.state,palette);
  };
  raf=requestAnimationFrame(loop);
  return()=>{cancelAnimationFrame(raf);ro?.disconnect();tap.setEnabled(false)};
 },[engine]);
 return <section className="meter-panel" aria-label="Level meters, tap to reset clip"><canvas ref={ref} height={H} onPointerDown={()=>engine.meter.resetClip()}/></section>;
}
