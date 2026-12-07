import {useEffect,useMemo,useRef,useState} from 'react';
import {Trash2,Eraser} from 'lucide-react';
import {AUTO_PARAMS,AUTO_RANGE,MAX_AUTO_POINTS,normalizePoints,valueAt,type AutoParam,type AutoPoint} from '../automation';
import type {Track} from '../audio';
import {trackSpan} from '../audio';

const W=640,H=170,PAD=10;
const fmtVal=(p:AutoParam,v:number)=>p==='volume'?`${Math.round(v*100)}%`:Math.abs(v)<.005?'Center':v<0?`L ${Math.round(-v*100)}`:`R ${Math.round(v*100)}`;
const fmtSec=(t:number)=>`${Math.floor(t/60)}:${(t%60).toFixed(1).padStart(4,'0')}`;

/** Volume / pan automation lanes for one track. Tap empty space to add a point, drag a point to move it,
 *  select a point and press Delete to remove it. Edits commit on release so a drag is one undo step. */
export default function AutomationEditor({track,headSec,onChange}:{track:Track;headSec:number;onChange:(param:AutoParam,pts:AutoPoint[]|undefined)=>void}){
 const [param,setParam]=useState<AutoParam>('volume');
 const saved=track.automation?.[param];
 const [draft,setDraft]=useState<AutoPoint[]|null>(null);
 const [sel,setSel]=useState<number|null>(null);
 const svg=useRef<SVGSVGElement>(null),drag=useRef<{index:number;moved:boolean}|null>(null);
 const pts=draft??saved??[];
 const range=AUTO_RANGE[param],staticValue=param==='volume'?track.volume:track.pan;
 useEffect(()=>{setDraft(null);setSel(null)},[param,track.id]);
 // Lane length: the track's audio, or the last point, whichever is longer (never shorter than 8 s so a short clip is still easy to edit).
 const length=useMemo(()=>{const end=trackSpan(track).end;return Math.max(8,Math.ceil(Math.max(end,pts.length?pts[pts.length-1].t:0)+1))},[track,pts]);
 const x=(t:number)=>PAD+(t/length)*(W-PAD*2);
 const y=(v:number)=>PAD+(1-(v-range.min)/(range.max-range.min))*(H-PAD*2);
 const fromEvent=(e:React.PointerEvent):AutoPoint=>{
  const r=svg.current!.getBoundingClientRect(),px=(e.clientX-r.left)/r.width*W,py=(e.clientY-r.top)/r.height*H;
  const t=Math.max(0,Math.min(length,((px-PAD)/(W-PAD*2))*length));
  let v=range.min+(1-(py-PAD)/(H-PAD*2))*(range.max-range.min);
  v=Math.max(range.min,Math.min(range.max,v));
  // Gentle snap to the neutral line so "back to 100% / centre" is easy to hit.
  if(Math.abs(v-range.neutral)<(range.max-range.min)*.025)v=range.neutral;
  return{t:Math.round(t*100)/100,v:Math.round(v*100)/100};
 };
 const hit=(e:React.PointerEvent):number=>{
  const r=svg.current!.getBoundingClientRect(),sx=W/r.width,px=(e.clientX-r.left)*sx,py=(e.clientY-r.top)*(H/r.height);
  let best=-1,bd=34;pts.forEach((p,i)=>{const d=Math.hypot(x(p.t)-px,y(p.v)-py);if(d<bd){bd=d;best=i}});return best;
 };
 const commit=(next:AutoPoint[]|null)=>{
  if(!next||!next.length){onChange(param,undefined);return}
  onChange(param,normalizePoints(param,next));
 };
 const down=(e:React.PointerEvent<SVGSVGElement>)=>{
  e.currentTarget.setPointerCapture?.(e.pointerId);
  const i=hit(e);
  if(i>=0){drag.current={index:i,moved:false};setSel(i);setDraft(pts.map(p=>({...p})));return}
  if(pts.length>=MAX_AUTO_POINTS)return;
  const p=fromEvent(e);
  // First point on an empty lane also pins the current fader level at the start, so the lane begins from where the fader is.
  const base=pts.length?pts.map(q=>({...q})):(p.t>.05?[{t:0,v:staticValue}]:[]);
  const next=[...base,p].sort((a,b)=>a.t-b.t),index=next.findIndex(q=>q===p);
  setDraft(next);setSel(index);drag.current={index,moved:true};
 };
 const move=(e:React.PointerEvent<SVGSVGElement>)=>{
  const g=drag.current;if(!g||!draft)return;
  const p=fromEvent(e),prev=draft[g.index-1],next=draft[g.index+1];
  const t=Math.max(prev?prev.t+.01:0,Math.min(next?next.t-.01:length,p.t));
  g.moved=true;setDraft(draft.map((q,i)=>i===g.index?{t,v:p.v}:q));
 };
 const up=()=>{const g=drag.current;drag.current=null;if(g&&g.moved&&draft)commit(draft);setDraft(null)};
 const removeSel=()=>{if(sel===null)return;const next=pts.filter((_,i)=>i!==sel);setSel(null);commit(next)};
 const nowV=valueAt(pts,headSec,staticValue);
 const path=pts.length?`M ${PAD} ${y(pts[0].v)} ${pts.map(p=>`L ${x(p.t)} ${y(p.v)}`).join(' ')} L ${W-PAD} ${y(pts[pts.length-1].v)}`:'';
 const ticks=Array.from({length:Math.floor(length/Math.max(1,Math.ceil(length/8)))+1},(_,i)=>i*Math.max(1,Math.ceil(length/8))).filter(t=>t<=length);
 return <div className="auto-editor">
  <div className="auto-tabs" role="tablist" aria-label="Automation parameter">{AUTO_PARAMS.map(k=><button type="button" role="tab" aria-selected={k===param} key={k} className={k===param?'chosen':''} onClick={()=>setParam(k)}>{AUTO_RANGE[k].label}{track.automation?.[k]?.length?<i aria-hidden="true"/>:null}</button>)}</div>
  <svg ref={svg} className="auto-lane" viewBox={`0 0 ${W} ${H}`} role="application" aria-label={`${range.label} automation lane. Tap to add a point, drag a point to move it.`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
   <rect x="0" y="0" width={W} height={H} rx="12" className="auto-bg"/>
   {ticks.map(t=><g key={t}><line x1={x(t)} x2={x(t)} y1={PAD} y2={H-PAD} className="auto-grid"/><text x={x(t)+3} y={H-14} className="auto-tick">{t}s</text></g>)}
   <line x1={PAD} x2={W-PAD} y1={y(range.neutral)} y2={y(range.neutral)} className="auto-neutral"/>
   {!pts.length&&<line x1={PAD} x2={W-PAD} y1={y(staticValue)} y2={y(staticValue)} className="auto-static"/>}
   {path&&<path d={path} className="auto-line"/>}
   <line x1={x(Math.min(headSec,length))} x2={x(Math.min(headSec,length))} y1={PAD} y2={H-PAD} className="auto-head"/>
   {pts.map((p,i)=><circle key={i} cx={x(p.t)} cy={y(p.v)} r={i===sel?9:7} className={i===sel?'auto-pt sel':'auto-pt'}/>)}
  </svg>
  <div className="auto-readout"><span>{sel!==null&&pts[sel]?`Point ${sel+1}: ${fmtSec(pts[sel].t)} · ${fmtVal(param,pts[sel].v)}`:pts.length?`At playhead: ${fmtVal(param,nowV)}`:`No points yet. Tap the lane to automate ${range.label.toLowerCase()}.`}</span>
   <span className="auto-actions">
    <button type="button" className="btn subtle sm" disabled={sel===null} onClick={removeSel}><Trash2 size={14}/> Point</button>
    <button type="button" className="btn subtle sm" disabled={!pts.length} onClick={()=>{setSel(null);onChange(param,undefined)}}><Eraser size={14}/> Clear</button>
   </span></div>
  {pts.length>0&&<p className="hint">This lane replaces the {range.label.toLowerCase()} fader while it has points. Before the first point and after the last it holds that point's value.</p>}
 </div>;
}
