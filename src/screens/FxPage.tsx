import {useRef} from 'react';
import {ArrowLeft} from 'lucide-react';
import type {Studio} from '../useStudio';
import {IconButton,Control} from '../components/ui';
import {cardChange,cardRemove,type FxCard} from '../fxCards';

/** Strength sliders: a small move already gives a heavy effect (see heavy() and volumeBoostDb() in fxCards.ts). */
const SLIDERS:FxCard[]=[
 {id:'bass-punch',name:'Bass & Punch',desc:'Heavy low end and tight attack',kind:'effect',strength:0,levels:{bass:100,transient:100},presets:{bass:'Massive deep',transient:'Punchy attack'}},
 {id:'volume',name:'Volume',desc:'Louder voice',kind:'volume',strength:0},
 {id:'tune',name:'Pitch Correction',desc:'Snaps notes to the key',kind:'tune',strength:0},
];

const GROUPS:{label:string;cards:FxCard[]}[]=[
 {label:'Bass & Punch',cards:[
   {id:'bass-punch',name:'Bass & Punch',desc:'Heavy low end and tight attack',kind:'effect',strength:100,levels:{bass:70,transient:65},presets:{bass:'Massive deep',transient:'Punchy attack'}},
 ]},
 {label:'Tune',cards:[
   {id:'tune',name:'Hard Tune',desc:'Snaps every note to the key',kind:'tune',strength:100},
   {id:'tune',name:'Natural Tune',desc:'Gentle correction, natural feel',kind:'tune',strength:70},
   {id:'tune',name:'Smooth Tune',desc:'Light correction',kind:'tune',strength:40},
 ]},
 {label:'Voice',cards:[
   {id:'shift',name:'Baby Voice',desc:'Higher, young sound',kind:'shift',strength:100,base:5},
   {id:'shift',name:'2% Helium',desc:'Light lift',kind:'shift',strength:100,base:2},
   {id:'shift',name:'Super High',desc:'Very high, bright sound. Speed stays the same',kind:'shift',strength:100,base:12},
   {id:'shift',name:'Get Low',desc:'Deeper sound',kind:'shift',strength:100,base:-3},
   {id:'shift',name:'Original Voice',desc:'Remove the voice shift',kind:'shift',strength:0,base:0},
 ]},
 {label:'Clean & Space',cards:[
   {id:'denoise',name:'Denoise',desc:'Reduce background noise',kind:'denoise',strength:65},
   {id:'behind',name:'Behind You',desc:'Darker, distant, roomy voice',kind:'effect',strength:100,levels:{voiceBehind:60},presets:{voiceBehind:'Behind you'}},
 ]},
 {label:'Punch & Bass',cards:[
   {id:'bass',name:'Bass',desc:'Low-end weight only',kind:'effect',strength:100,levels:{bass:70},presets:{bass:'Massive deep'}},
   {id:'punch',name:'Punch',desc:'Tight, punchy attack only',kind:'effect',strength:100,levels:{transient:65},presets:{transient:'Punchy attack'}},
 ]},
 {label:'Reverb',cards:[
   {id:'reverb',name:'Small club',desc:'Tight room, close and clear',kind:'effect',strength:100,mix:22,levels:{reverb:45},presets:{reverb:'Small club'}},
   {id:'reverb',name:'Medium room',desc:'Natural room space',kind:'effect',strength:100,mix:26,levels:{reverb:55},presets:{reverb:'Medium room'}},
   {id:'reverb',name:'Long and narrow',desc:'Smooth fade, far',kind:'effect',strength:100,mix:24,levels:{reverb:55},presets:{reverb:'Long and narrow'}},
   {id:'reverb',name:'Large hall',desc:'Same smooth fade, farther',kind:'effect',strength:100,mix:30,levels:{reverb:65},presets:{reverb:'Large hall'}},
   {id:'reverb',name:'Cathedral',desc:'Same smooth fade, farthest',kind:'effect',strength:100,mix:32,levels:{reverb:75},presets:{reverb:'Cathedral'}},
 ]},
 {label:'Dynamics & Tone',cards:[
   {id:'comp',name:'Moderate Compression',desc:'Even, controlled level',kind:'effect',strength:100,levels:{compressor:50},presets:{compressor:'Moderate'}},
   {id:'eq',name:'Clarity EQ',desc:'Clear vocal tone',kind:'effect',strength:100,levels:{eq:50},presets:{eq:'Vocal clarity'}},
 ]},
];

export function FxPage({s}:{s:Studio}){
 const timer=useRef<number|undefined>(undefined);
 const track=s.currentTrack&&s.currentTrack.kind!=='beat'?s.currentTrack:undefined;
 const slide=(card:FxCard,v:number)=>{
  const t=s.ensureVoiceTrack();
  if(!t){s.notify('Select a vocal track first');return}
  s.setSelected(t.id);
  const next={...card,strength:v},r=cardChange(t,next);
  s.updateTrack(t.id,x=>({...x,...r.over}));
  if(r.bake){
   const bake=r.bake,after={...t,...r.over};
   window.clearTimeout(timer.current);
   timer.current=window.setTimeout(()=>void s.bakeTrack(after,bake.strength,bake.retune),350);
  }
 };
 const value=(card:FxCard)=>track?.fxCards?.find(c=>c.id===card.id)?.strength??0;
 const apply=(card:FxCard)=>{
  const t=s.ensureVoiceTrack();
  if(!t){s.notify('Select a vocal track first');return}
  s.setSelected(t.id);
  const change=card.kind==='shift'&&card.base===0?cardRemove(t,card):cardChange(t,card);
  s.updateTrack(t.id,x=>({...x,...change.over}));
  if(change.bake)void s.bakeTrack({...t,...change.over},change.bake.strength,change.bake.retune);
  s.notify(card.kind==='shift'&&card.base===0?'Voice shift removed':`${card.name} on`);
 };
 return <main className="page fx-page">
  <header className="topbar"><IconButton label="Back to Studio" onClick={()=>s.setScreen('studio')}><ArrowLeft/></IconButton><b className="bar-title">Effects</b><span/></header>
  <section className="fx-sliders">
   {SLIDERS.map(c=><Control key={c.id} label={c.name} value={value(c)} min={0} max={100} format={v=>v===0?'Off':`${v}%`} onChange={v=>slide(c,v)}/>)}
  </section>
  {GROUPS.map(g=><section key={g.label} className="vocal-pack-category">
   <b>{g.label}</b>
   <div>{g.cards.map(c=><button type="button" key={c.name} className="vocal-chip" title={c.desc} onClick={()=>apply(c)}>{c.name}</button>)}</div>
  </section>)}
 </main>;
}
