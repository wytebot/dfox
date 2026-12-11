import {Minus,Plus} from 'lucide-react';
import type {CSSProperties} from 'react';
import type {Track} from '../audio';
import type {Studio} from '../useStudio';
import {cardChange,cardRemove,panRateHz,PAN_SPEEDS,type FxCard} from '../fxCards';
import {Sheet,Toggle} from './ui';

const sideLabel=(v:number)=>v===0?'Center':`${v<0?'Left':'Right'} ${Math.abs(v)}%`;

/** Panning card: a left/right slider for placing the voice by hand, or Auto pan with a − / + speed control. */
export function PanPopup({s,track,card,onClose}:{s:Studio;track:Track;card:FxCard;onClose:()=>void}){
 const pos=card.pos??0,auto=!!card.auto,speed=card.speed??4,pct=(pos+100)/2;
 const set=(patch:Partial<FxCard>)=>s.updateTrack(track.id,t=>({...t,...cardChange(t,{...card,...patch}).over}));
 const remove=()=>{s.updateTrack(track.id,t=>({...t,...cardRemove(t,card).over}));onClose()};
 return <Sheet title={card.name} eyebrow={track.name} subtitle="Use headphones or stereo speakers to hear left and right." onClose={onClose}>
  <div className="card">
   <label className="control">
    <span className="control-head"><span>Left / Right</span><output>{auto?'Auto':sideLabel(pos)}</output></span>
    <input type="range" aria-label="Left or right position" min={-100} max={100} step={1} value={pos} disabled={auto} style={{'--lo':`${Math.min(50,pct)}%`,'--hi':`${Math.max(50,pct)}%`} as CSSProperties} onChange={e=>set({pos:Number(e.target.value)})} onDoubleClick={()=>set({pos:0})}/>
    <span className="pan-ends"><span>L</span><span>R</span></span>
   </label>
   <div className="pan-row"><span>Auto pan</span><Toggle on={auto} label="Auto pan on or off" onChange={v=>set({auto:v})}/></div>
   <div className="pan-row"><span>Speed <small>{speed} of {PAN_SPEEDS.length} · one left–right cycle every {(1/panRateHz(speed)).toFixed(1)} s</small></span>
    <span className="pan-speed">
     <button type="button" className="btn subtle" aria-label="Slower" disabled={speed<=1} onClick={()=>set({speed:speed-1})}><Minus size={18}/></button>
     <button type="button" className="btn subtle" aria-label="Faster" disabled={speed>=PAN_SPEEDS.length} onClick={()=>set({speed:speed+1})}><Plus size={18}/></button>
    </span>
   </div>
  </div>
  <button type="button" className="btn subtle full" onClick={remove}>Remove</button>
 </Sheet>;
}
