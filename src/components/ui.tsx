import {memo,useEffect,useRef,useState} from 'react';
import type {CSSProperties,PointerEvent as ReactPointerEvent,ReactNode} from 'react';
import {X,Check} from 'lucide-react';
import {getPeaks} from '../audio';
import {maxDpr} from '../perf';
import type {ModalState} from '../useStudio';

export function useEscape(onEscape:()=>void,active=true){
 useEffect(()=>{
  if(!active)return;
  const h=(e:KeyboardEvent)=>{if(e.key==='Escape')onEscape()};
  window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h);
 },[onEscape,active]);
}

/** Touch/pen taps run on finger-down instead of waiting for finger-up, so the button reacts at once. Mouse and keyboard still use click.
 *  Only for buttons that stay on screen after they run (a button that vanishes would let the follow-up click hit what is underneath). */
export function fastTap(run:()=>void){
 let at=0;
 return{
  onPointerDown:(e:ReactPointerEvent<HTMLElement>)=>{if(e.pointerType==='mouse'||!e.isPrimary||e.button>0)return;at=performance.now();run()},
  onClick:()=>{if(performance.now()-at<900){at=0;return}run()},
 };
}

export function IconButton({label,onClick,children,className='',pressed,fast=false}:{label:string;onClick:()=>void;children:ReactNode;className?:string;pressed?:boolean;fast?:boolean}){
 return <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} aria-pressed={pressed} {...(fast?fastTap(onClick):{onClick})}>{children}</button>;
}

export function Toggle({on,onChange,label}:{on:boolean;onChange:(v:boolean)=>void;label:string}){
 return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on?'on':''}`} onClick={()=>onChange(!on)}><i/></button>;
}


export function Picker({label,value,options,onChange}:{label:string;value:string;options:readonly string[];onChange:(value:string)=>void}){
 const [open,setOpen]=useState(false);
 const root=useRef<HTMLDivElement>(null);
 useEscape(()=>setOpen(false),open);
 useEffect(()=>{
  if(!open)return;
  const outside=(e:PointerEvent)=>{if(root.current&&!root.current.contains(e.target as Node))setOpen(false)};
  window.addEventListener('pointerdown',outside);
  return()=>window.removeEventListener('pointerdown',outside);
 },[open]);
 return <div className={`studio-picker ${open?'is-open':''}`} ref={root}>
  <span className="studio-picker-label">{label}</span>
  <button type="button" className="studio-picker-trigger" aria-haspopup="listbox" aria-expanded={open} onClick={()=>setOpen(v=>!v)}><span>{value}</span><span className="picker-chevron">⌄</span></button>
  {open&&<div className="studio-picker-menu" role="listbox" aria-label={label}>{options.map(option=><button type="button" role="option" aria-selected={value===option} className={value===option?'chosen':''} key={option} onClick={()=>{onChange(option);setOpen(false)}}>{option}{value===option&&<Check size={15}/>}</button>)}</div>}
 </div>;
}

export function Control({label,value,min=0,max=100,step=1,format,onChange}:{label:string;value:number;min?:number;max?:number;step?:number;format?:(v:number)=>string;onChange:(v:number)=>void}){
 const pct=Math.max(0,Math.min(100,((value-min)/(max-min))*100));
 const from=min<0?Math.max(0,Math.min(100,((0-min)/(max-min))*100)):0;
 const lo=Math.min(from,pct),hi=Math.max(from,pct);
 return <label className="control">
  <span className="control-head"><span>{label}</span><output>{format?format(value):`${value}%`}</output></span>
  <input type="range" min={min} max={max} step={step} value={value} style={{'--lo':`${lo}%`,'--hi':`${hi}%`} as CSSProperties} onChange={e=>onChange(Number(e.target.value))}/>
 </label>;
}

export function Sheet({title,eyebrow,subtitle,onClose,actions,children}:{title:string;eyebrow?:string;subtitle?:string;onClose:()=>void;actions?:ReactNode;children:ReactNode}){
 useEscape(onClose);
 return <div className="backdrop sheet-backdrop" onClick={onClose}>
  <section className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={e=>e.stopPropagation()}>
   <div className="sheet-handle"/>
   <header className="sheet-head">
    <div>{eyebrow&&<span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
    <div className="row gap-8">{actions}<IconButton label="Close" onClick={onClose}><X/></IconButton></div>
   </header>
   {children}
  </section>
 </div>;
}

export function Modal({modal,onClose}:{modal:ModalState;onClose:()=>void}){
 const [value,setValue]=useState(modal.value||'');
 const inputRef=useRef<HTMLInputElement>(null);
 useEscape(onClose);
 useEffect(()=>{inputRef.current?.select()},[]);
 const confirm=()=>{onClose();modal.onConfirm?.(value)};
 return <div className="backdrop modal-backdrop" onClick={onClose}>
  <div className="modal" role="dialog" aria-modal="true" aria-label={modal.title} onClick={e=>e.stopPropagation()}>
   <h2>{modal.title}</h2>
   {modal.body&&<p>{modal.body}</p>}
   {modal.kind==='prompt'&&<input ref={inputRef} className="text-input" value={value} maxLength={60} placeholder={modal.placeholder} autoFocus onChange={e=>setValue(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')confirm()}}/>}
   {modal.kind==='actions'&&<div className="action-list">{modal.items?.map(it=><button type="button" key={it.label} className={it.danger?'danger':''} disabled={it.disabled} onClick={()=>{onClose();it.run()}}>{it.label}</button>)}</div>}
   <div className="modal-actions">
    {modal.kind==='info'&&<button type="button" className="btn primary" onClick={onClose} autoFocus>Close</button>}
    {modal.kind==='actions'&&<button type="button" className="btn ghost" onClick={onClose}>Cancel</button>}
    {(modal.kind==='tip'||modal.kind==='confirm'||modal.kind==='prompt')&&<>
     <button type="button" className="btn ghost" onClick={onClose}>{modal.kind==='tip'?'Not now':'Cancel'}</button>
     <button type="button" className={`btn ${modal.danger?'danger':'primary'}`} onClick={confirm} autoFocus={modal.kind!=='prompt'}>{modal.confirmLabel||'OK'}</button>
    </>}
   </div>
  </div>
 </div>;
}

export function Toast({text}:{text:string}){
 return <div className="toast" role="status" aria-live="polite"><Check size={16}/><span>{text}</span></div>;
}

/** A view of part of a buffer (no copy). Used so a cropped clip draws only the part that plays. */
const windowOf=(buffer:AudioBuffer,from?:number,to?:number):AudioBuffer=>{const a=from??0,b=Math.max(a,to??buffer.length);if(a===0&&b===buffer.length)return buffer;return{length:b-a,duration:(b-a)/buffer.sampleRate,sampleRate:buffer.sampleRate,numberOfChannels:buffer.numberOfChannels,getChannelData:(ch:number)=>buffer.getChannelData(ch).subarray(a,b)} as unknown as AudioBuffer};
export const Waveform=memo(function Waveform({buffer,color,from,to}:{buffer:AudioBuffer;color:string;from?:number;to?:number}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const c=ref.current;if(!c)return;
  let lastW=0,lastH=0,raf=0;
  const draw=()=>{
   raf=0;
   const w=c.clientWidth,h=c.clientHeight,dpr=window.devicePixelRatio||1;if(!w||!h)return;
   if(w===lastW&&h===lastH)return;lastW=w;lastH=h;
   const sc=Math.max(.25,Math.min(dpr,maxDpr(),4096/w));c.width=Math.max(1,Math.round(w*sc));c.height=Math.max(1,Math.round(h*sc));
   const g=c.getContext('2d');if(!g)return;
   g.setTransform(c.width/w,0,0,c.height/h,0,0);g.clearRect(0,0,w,h);
   const view=windowOf(buffer,from,to),bars=Math.max(8,Math.min(1400,Math.floor(w/3))),peaks=getPeaks(view,bars);
   let max=.05;for(const p of peaks)if(p>max)max=p;
   g.fillStyle=color;const mid=h/2;
   for(let i=0;i<bars;i++){const a=Math.max(1,(peaks[i]/max)*(h-6)/2);g.fillRect(i*(w/bars),mid-a,Math.max(1.5,w/bars-1.2),a*2)}
  };
  draw();
  // Pinch-zoom resizes every clip many times a second: coalesce to one repaint per frame, and skip no-op resizes.
  const ro=new ResizeObserver(()=>{if(!raf)raf=requestAnimationFrame(draw)});ro.observe(c);
  return()=>{ro.disconnect();if(raf)cancelAnimationFrame(raf)};
 },[buffer,color,from,to]);
 return <canvas ref={ref} className="wave-canvas" aria-hidden="true"/>;
});

/** Library thumbnail read straight from a saved WAV: samples 160 short slices, so nothing is decoded or kept in memory. */
const storedPeaks=new WeakMap<Blob,Promise<number[]>>();
async function wavPeaks(blob:Blob,bins=160){
 const head=new DataView(await blob.slice(0,44).arrayBuffer());
 if(head.byteLength<44||head.getUint16(34,true)!==16)return[];
 const block=head.getUint16(32,true),frames=Math.floor((blob.size-44)/block),out:number[]=[];
 for(let b=0;b<bins;b++){
  const at=44+Math.floor(b*frames/bins)*block,d=new DataView(await blob.slice(at,at+256*block).arrayBuffer());
  let max=0;for(let i=0;i+1<d.byteLength;i+=block)max=Math.max(max,Math.abs(d.getInt16(i,true))/32768);
  out.push(max);
 }
 return out;
}
export const StoredWaveform=memo(function StoredWaveform({blob,color}:{blob:Blob;color:string}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  let live=true,ro:ResizeObserver|undefined;
  let job=storedPeaks.get(blob);if(!job){job=wavPeaks(blob);storedPeaks.set(blob,job)}
  void job.then(peaks=>{
   const c=ref.current;if(!live||!c||!peaks.length)return;
   const draw=()=>{
    const w=c.clientWidth,h=c.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1);if(!w||!h)return;
    c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);
    const g=c.getContext('2d');if(!g)return;
    g.setTransform(dpr,0,0,dpr,0,0);g.fillStyle=color;
    const max=Math.max(.05,...peaks),bars=Math.max(8,Math.min(peaks.length,Math.floor(w/3)));
    for(let i=0;i<bars;i++){const a=Math.max(1,(peaks[Math.floor(i*peaks.length/bars)]/max)*(h-6)/2);g.fillRect(i*(w/bars),h/2-a,Math.max(1.5,w/bars-1.2),a*2)}
   };
   draw();ro=new ResizeObserver(draw);ro.observe(c);
  }).catch(()=>storedPeaks.delete(blob));
  return()=>{live=false;ro?.disconnect()};
 },[blob,color]);
 return <canvas ref={ref} className="wave-canvas" aria-hidden="true"/>;
});
