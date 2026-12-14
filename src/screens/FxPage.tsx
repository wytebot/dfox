import {ArrowLeft,Crown} from 'lucide-react';
import {useEffect,useRef,useState} from 'react';
import {PanPopup} from '../components/PanCard';
import type {Studio} from '../useStudio';
import {IconButton,Control,Toggle} from '../components/ui';
import {cardChange,cardRemove,TELEPHONE_CARDS,type FxCard} from '../fxCards';
import type {Track} from '../audio';

const GROUPS:{label:string;cards:FxCard[]}[]=[
 {label:'Bass & Punch',cards:[
   {id:'bass-punch',name:'Bass & Punch',desc:'Heavy low end and tight attack',kind:'effect',strength:100,levels:{bass:70,transient:65},presets:{bass:'Massive deep',transient:'Punchy attack'}},
   {id:'bass-punch',name:'Deep Thump',pro:true,desc:'Deep chest weight with a clear attack',kind:'effect',strength:100,levels:{bass:80,transient:50},presets:{bass:'Deep bass',transient:'Punchy attack'}},
   {id:'bass-punch',name:'Warm Punch',pro:true,desc:'Warm body, soft and smooth attack',kind:'effect',strength:100,levels:{bass:55,transient:40},presets:{bass:'Warmth',transient:'Soft attack'}},
   {id:'bass-punch',name:'Club Slam',pro:true,desc:'Huge low end with a tight, short hit',kind:'effect',strength:100,levels:{bass:90,transient:70},presets:{bass:'Massive deep',transient:'Tight decay'}},
   {id:'bass-punch',name:'Tight Low End',pro:true,desc:'Lifted bass kept short and controlled',kind:'effect',strength:100,levels:{bass:60,transient:55},presets:{bass:'Bass lift',transient:'Tight decay'}},
 ]},
 {label:'Tune',cards:[
   {id:'tune',name:'Hard Tune',desc:'Snaps every note to the key',kind:'tune',strength:100},
   {id:'tune',name:'Natural Tune',desc:'Gentle correction, natural feel',kind:'tune',strength:70},
   {id:'tune',name:'Smooth Tune',desc:'Light correction',kind:'tune',strength:40},
   {id:'tune',name:'Studio Tune',pro:true,desc:'Firm, polished correction',kind:'tune',strength:85},
   {id:'tune',name:'Pop Tune',pro:true,desc:'Modern, clearly tuned lead',kind:'tune',strength:60},
   {id:'tune',name:'Gentle Polish',pro:true,desc:'Evens out the worst notes only',kind:'tune',strength:50},
   {id:'tune',name:'Subtle Tune',pro:true,desc:'Barely there, keeps every slide',kind:'tune',strength:25},
 ]},
 {label:'Voice',cards:[
   {id:'shift',name:'Baby Voice',desc:'Much higher, young sound',kind:'shift',strength:100,base:9},
   {id:'shift',name:'2% Helium',desc:'Light lift',kind:'shift',strength:100,base:2},
   {id:'shift',name:'Super High',desc:'Very high, bright sound',kind:'shift',strength:100,base:12},
   {id:'shift',name:'Get Low',desc:'Deeper sound',kind:'shift',strength:100,base:-5},
   {id:'shift',name:'Original Voice',desc:'Remove the voice shift',kind:'shift',strength:0,base:0},
   {id:'shift',name:'Slight Lift',pro:true,desc:'A touch brighter',kind:'shift',strength:100,base:1},
   {id:'shift',name:'Chipmunk',pro:true,desc:'Extreme high, cartoon sound',kind:'shift',strength:100,base:14},
   {id:'shift',name:'Deep Voice',pro:true,desc:'Noticeably deeper',kind:'shift',strength:100,base:-5},
   {id:'shift',name:'Giant',pro:true,desc:'Very deep, heavy sound',kind:'shift',strength:100,base:-6},
 ]},
 {label:'Punch & Bass',cards:[
   {id:'bass',name:'Bass',desc:'Low-end weight only',kind:'effect',strength:100,levels:{bass:70},presets:{bass:'Massive deep'}},
   {id:'punch',name:'Punch',desc:'Punchy attack with full chest body',kind:'effect',strength:100,levels:{transient:65,bass:60,saturation:35},presets:{transient:'Punchy attack',bass:'Bass lift',saturation:'Warm tape'}},
   {id:'bass',name:'Sub Bass',pro:true,desc:'Deep low end, extra weight',kind:'effect',strength:100,levels:{bass:80},presets:{bass:'Deep bass'}},
   {id:'bass',name:'Warm Bass',pro:true,desc:'Soft, rounded low end',kind:'effect',strength:100,levels:{bass:55},presets:{bass:'Warmth'}},
   {id:'punch',name:'Tight Punch',pro:true,desc:'Short, snappy hit with warm body',kind:'effect',strength:100,levels:{transient:60,bass:45,saturation:30},presets:{transient:'Tight decay',bass:'Warmth',saturation:'Warm tape'}},
   {id:'punch',name:'Soft Punch',pro:true,desc:'Smoother, rounder attack with full body',kind:'effect',strength:100,levels:{transient:50,bass:50,saturation:30},presets:{transient:'Soft attack',bass:'Warmth',saturation:'Warm tape'}},
 ]},
 {label:'Reverb',cards:[
   {id:'reverb',name:'Small club',desc:'Tight room, close and clear',kind:'effect',strength:100,mix:22,levels:{reverb:45},presets:{reverb:'Small club'}},
   {id:'reverb',name:'Medium room',desc:'Natural room space',kind:'effect',strength:100,mix:26,levels:{reverb:55},presets:{reverb:'Medium room'}},
   {id:'reverb',name:'Long and narrow',desc:'Smooth fade, far',kind:'effect',strength:100,mix:24,levels:{reverb:55},presets:{reverb:'Long and narrow'}},
   {id:'reverb',name:'Large hall',desc:'Same smooth fade, farther',kind:'effect',strength:100,mix:30,levels:{reverb:65},presets:{reverb:'Large hall'}},
   {id:'reverb',name:'Cathedral',desc:'Same smooth fade, farthest',kind:'effect',strength:100,mix:32,levels:{reverb:75},presets:{reverb:'Cathedral'}},
   {id:'spring',name:'Spring Reverb',desc:'Classic spring-tank boing, shimmer and flutter',kind:'effect',strength:100,mix:24,levels:{spring:55},presets:{spring:'Surf twang'}},
   {id:'reverb',name:'Subtle Air',pro:true,desc:'Just a touch of space',kind:'effect',strength:100,mix:12,levels:{reverb:35},presets:{reverb:'Small club'}},
   {id:'reverb',name:'Stereo Width',pro:true,desc:'Wide, open space around the voice',kind:'effect',strength:100,mix:28,levels:{reverb:55},presets:{reverb:'Stereo width'}},
   {id:'reverb',name:'Big Stage',pro:true,desc:'Large, lively hall sound',kind:'effect',strength:100,mix:24,levels:{reverb:55},presets:{reverb:'Large hall'}},
   {id:'reverb',name:'Dreamy Wash',pro:true,desc:'Huge, soft and floating',kind:'effect',strength:100,mix:40,levels:{reverb:80},presets:{reverb:'Cathedral'}},
 ]},
 {label:'Delay',cards:[
   {id:'delay',name:'Slapback',desc:'One quick, close echo',kind:'effect',strength:100,mix:24,timeMs:110,feedback:12,levels:{echo:45},presets:{echo:'Slapback'}},
   {id:'delay',name:'8th Note',desc:'Steady rhythmic repeats',kind:'effect',strength:100,mix:22,timeMs:240,feedback:30,levels:{echo:45},presets:{echo:'8th note bounce'}},
   {id:'delay',name:'Dotted Quarter',desc:'Long, swinging repeats',kind:'effect',strength:100,mix:22,timeMs:360,feedback:34,levels:{echo:45},presets:{echo:'Dotted quarter'}},
   {id:'delay',name:'Ping-Pong',desc:'Repeats bounce left and right',kind:'effect',strength:100,mix:24,timeMs:430,feedback:36,levels:{echo:50},presets:{echo:'Ping-pong'}},
   {id:'delay',name:'Triplet Bounce',pro:true,desc:'Quick rolling triplet repeats',kind:'effect',strength:100,mix:22,timeMs:320,feedback:32,levels:{echo:45},presets:{echo:'Triplet bounce'}},
   {id:'delay',name:'Right to Left',pro:true,desc:'Wide repeats that travel across the ears',kind:'effect',strength:100,mix:26,timeMs:420,feedback:38,levels:{echo:55},presets:{echo:'Right to left'}},
   {id:'delay',name:'Slinky',pro:true,desc:'Bouncy, springy repeats',kind:'effect',strength:100,mix:22,timeMs:310,feedback:34,levels:{echo:45},presets:{echo:'Slinky'}},
   {id:'delay',name:'Coin Drop',pro:true,desc:'Tight, fast, dropping repeats',kind:'effect',strength:100,mix:20,timeMs:160,feedback:40,levels:{echo:45},presets:{echo:'Coin drop'}},
   {id:'delay',name:'Long Tail',pro:true,desc:'Slow echo that fades far away',kind:'effect',strength:100,mix:28,timeMs:480,feedback:55,levels:{echo:60},presets:{echo:'Dotted quarter'}},
 ]},
 {label:'Panning',cards:[
   {id:'pan',name:'Panning',desc:'Place the voice left or right, or sweep it automatically',kind:'pan',strength:100},
   {id:'pan',name:'Hard Left',pro:true,desc:'Voice fully in the left ear',kind:'pan',strength:100,pos:-100,auto:false},
   {id:'pan',name:'Hard Right',pro:true,desc:'Voice fully in the right ear',kind:'pan',strength:100,pos:100,auto:false},
   {id:'pan',name:'Slow Sweep',pro:true,desc:'Slow automatic left–right movement',kind:'pan',strength:100,pos:0,auto:true,speed:2},
   {id:'pan',name:'Fast Flutter',pro:true,desc:'Quick automatic left–right movement',kind:'pan',strength:100,pos:0,auto:true,speed:8},
 ]},
 {label:'Vocal Doubler',cards:[
   {id:'chorus',name:'Original + Original',desc:'Natural double: a second, slightly time-shifted and detuned copy thickens the lead. Both stay on this track.',kind:'effect',strength:100,mix:48,levels:{chorus:38},presets:{chorus:'Doubler: Natural'}},
   {id:'chorus',name:'Original + Telephone',desc:'A second narrow-band telephone-style vocal sits behind the clean original.',kind:'effect',strength:100,mix:52,levels:{chorus:52},presets:{chorus:'Doubler: Telephone'}},
   {id:'chorus',name:'Original + Super High',desc:'A bright, higher, lightly detuned second voice layered under the original.',kind:'effect',strength:100,mix:48,levels:{chorus:58},presets:{chorus:'Doubler: Super High'}},
   {id:'chorus',name:'Original + Baby Voice',pro:true,desc:'A playful, higher and brighter second vocal layer.',kind:'effect',strength:100,mix:48,levels:{chorus:60},presets:{chorus:'Doubler: Baby Voice'}},
   {id:'chorus',name:'Original + Deep Voice',pro:true,desc:'A darker, lower-sounding second vocal layer.',kind:'effect',strength:100,mix:48,levels:{chorus:58},presets:{chorus:'Doubler: Deep Voice'}},
   {id:'chorus',name:'Original + Distant Voice',pro:true,desc:'A softened, distant second singer behind the dry lead.',kind:'effect',strength:100,mix:55,levels:{chorus:54},presets:{chorus:'Doubler: Distant Voice'}},
   {id:'chorus',name:'Original + Wide Chorus',pro:true,desc:'A stereo-spread, gently detuned second vocal for a wider doubled sound.',kind:'effect',strength:100,mix:58,levels:{chorus:64},presets:{chorus:'Doubler: Wide Chorus'}},
 ]},
 {label:'Telephone',cards:TELEPHONE_CARDS},
 {label:'Dynamics & Tone',cards:[
   {id:'comp',name:'Moderate Compression',desc:'Even, controlled level',kind:'effect',strength:100,levels:{compressor:50},presets:{compressor:'Moderate'}},
   {id:'eq',name:'Clarity EQ',desc:'Clear vocal tone',kind:'effect',strength:100,levels:{eq:50},presets:{eq:'Vocal clarity'}},
   {id:'comp',name:'Gentle Compression',pro:true,desc:'Light, natural leveling',kind:'effect',strength:100,levels:{compressor:30},presets:{compressor:'Gentle'}},
   {id:'comp',name:'Rap Punch Compression',pro:true,desc:'Fast, forward and tight',kind:'effect',strength:100,levels:{compressor:65},presets:{compressor:'Rap punch'}},
   {id:'eq',name:'Bright EQ',pro:true,desc:'Open, airy top end',kind:'effect',strength:100,levels:{eq:50},presets:{eq:'Brightness'}},
   {id:'eq',name:'Deep & Clear EQ',pro:true,desc:'Full low end with a clear top',kind:'effect',strength:100,levels:{eq:50},presets:{eq:'Deep & clear'}},
 ]},
];

const STRONG_TUNE:FxCard={id:'tune',name:'Strong Auto Tune',desc:'Short slide, heavy tune',kind:'tune',strength:0,heavy:true};

/** Strong Auto Tune slider: a short slide already gives a heavy, robotic tune (about 45% is full). Applies after a short pause. */
function AutoTuneSlider({s}:{s:Studio}){
 const track=s.currentTrack&&s.currentTrack.kind!=='beat'?s.currentTrack:null;
 const saved=track?.fxCards?.find(c=>c.kind==='tune'&&c.heavy)?.strength??0;
 const [v,setV]=useState(saved);
 const timer=useRef<number|undefined>(undefined);
 const latest=useRef<Track|null>(null);
 const sRef=useRef(s);sRef.current=s;
 useEffect(()=>{setV(saved)},[saved,track?.id]);
 useEffect(()=>()=>window.clearTimeout(timer.current),[]);
 const change=(n:number)=>{
  setV(n);
  const st=sRef.current,t=latest.current&&latest.current.id===st.currentTrack?.id?latest.current:st.ensureVoiceTrack();
  if(!t){st.notify('Select a vocal track first');return}
  st.setSelected(t.id);
  const card={...STRONG_TUNE,strength:n};
  const r=n>0?cardChange(t,card):cardRemove(t,card);
  latest.current={...t,...r.over};
  st.updateTrack(t.id,x=>({...x,...r.over}));
  if(r.bake){
   window.clearTimeout(timer.current);
   timer.current=window.setTimeout(()=>{if(latest.current)void sRef.current.bakeTrack(latest.current,r.bake!.strength,r.bake!.retune)},350);
  }
 };
 return <section className="vocal-pack-category">
  <b>Strong Auto Tune</b>
  <div className="card"><Control label="Auto Tune" value={v} min={0} max={100} format={n=>n===0?'Off':`${n}%`} onChange={change}/></div>
  <p className="hint">A short slide is already heavy. Around halfway is full, robotic tune.</p>
 </section>;
}

export function FxPage({s}:{s:Studio}){
 const [panTrack,setPanTrack]=useState<string|null>(null);
 const open=s.project?.tracks.find(t=>t.id===panTrack),openCard=open?.fxCards?.find(c=>c.kind==='pan');
 const apply=(card:FxCard)=>{
  const t=s.ensureVoiceTrack();
  if(!t){s.notify('Select a vocal track first');return}
  s.setSelected(t.id);
  if(card.kind==='pan'){
   // Keep the existing settings; a new card starts from how the track sounds now, then opens straight away.
   const preset=card.pos!==undefined||card.auto!==undefined;
   if(preset||!t.fxCards?.some(c=>c.kind==='pan')){
    const fresh=preset?{...card,speed:card.speed??4}:{...card,pos:Math.round(t.pan*100),auto:!!t.effects.autopan?.enabled,speed:4};
    s.updateTrack(t.id,x=>({...x,...cardChange(x,fresh).over}));
   }
   setPanTrack(t.id);return;
  }
  const change=card.kind==='shift'&&card.base===0?cardRemove(t,card):cardChange(t,card);
  s.updateTrack(t.id,x=>({...x,...change.over}));
  if(change.bake)void s.bakeTrack({...t,...change.over},change.bake.strength,change.bake.retune);
  s.notify(card.kind==='shift'&&card.base===0?'Voice shift removed':`${card.name} on`);
 };
 return <main className="page">
  <header className="topbar"><IconButton label="Back to Studio" onClick={()=>s.setScreen('studio')}><ArrowLeft/></IconButton><b className="bar-title">Effects</b><span/></header>
  <section className="vocal-pack-category">
   <b>Auto Clean{!s.isPro&&<Crown size={13} className="chip-pro" aria-label="Pro: free to try, export needs Pro"/>}</b>
   <div className="card">
    <p className="hint">Loud, bassy, punchy, steady (no shake) and auto tuned. Tap Apply on the selected vocal, or switch it on for live monitoring and every new recording.</p>
    <button type="button" className="btn primary full" onClick={()=>void s.autoClean()}>Apply Auto Clean</button>
    <Toggle on={s.autoCleanOn} label="Auto Clean on live monitor and new recordings" onChange={s.setAutoCleanOn}/>
   </div>
  </section>
  <AutoTuneSlider s={s}/>
  {GROUPS.map(g=><section key={g.label} className="vocal-pack-category">
   <b>{g.label}</b>
   <div>{g.cards.map(c=><button type="button" key={c.name} className="vocal-chip" title={c.desc} onClick={()=>apply(c)}>{c.name}{c.pro&&!s.isPro&&<Crown size={11} className="chip-pro" aria-label="Pro effect: export requires Pro"/>}</button>)}</div>
   {g.label==='Vocal Doubler'&&s.currentTrack?.fxCards?.filter(c=>g.cards.some(option=>option.name===c.name)).map(card=><div className="card" key={`doubler-strength-${card.name}`}>
    <Control label={`${card.name} strength`} value={card.strength} min={0} max={100} format={v=>v===0?'Off':`${v}%`} onChange={v=>{
     const t=s.currentTrack;if(!t)return;
     const r=cardChange(t,{...card,strength:v});
     s.updateTrack(t.id,x=>({...x,...r.over}));
    }}/>
    <p className="hint">Adjusts the second voice only. Your original vocal stays at its original level.</p>
   </div>)}
  </section>)}
  {open&&openCard&&<PanPopup s={s} track={open} card={openCard} onClose={()=>setPanTrack(null)}/>}
 </main>;
}
