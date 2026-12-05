import {useEffect,useMemo,useRef} from 'react';
import type {CSSProperties} from 'react';
import {ArrowLeft,AudioLines,Download,Headphones,Layers,Menu,Mic2,MoreHorizontal,Music2,Pause,Play,Plus,RotateCcw,Save,Search,SlidersHorizontal,Sparkles,Volume2,VolumeX,Package,Copy,Scissors,Move,Settings2,Clock3,Settings,AudioWaveform,Activity,ChevronDown} from 'lucide-react';
import type {Studio as StudioState} from '../useStudio';
import {IconButton,Sheet,Control,Toggle,Waveform} from '../components/ui';
import {EffectKey,EffectState,Track,defaultEffects,trackSpan,NUDGE_MIN,NUDGE_MAX} from '../audio';
import {EFFECT_ART,EFFECT_ORDER,EFFECT_TAB,EFFECT_PRESETS,EFFECT_TITLE,AMOUNT_LABEL,PRESET_AMOUNT,CHOIR_SPEC,TRACK_COLORS,fmtTime} from '../lib';

const panFmt=(v:number)=>v===0?'Center':v<0?`L ${-v}`:`R ${v}`;
const nudgeFmt=(v:number)=>`${v>0?'+':''}${v} ms`;
const semi=(t:Track)=>t.pitchSemitones||0;

export default function Studio({s}:{s:StudioState}){
 const p=s.project;
 const tracks=p?.tracks||[];
 const len=useMemo(()=>{const m=Math.max(0,...tracks.map(t=>trackSpan(t).end));return Math.max(10,Math.ceil(m/5)*5)},[tracks]);
 const pxPerSecond=52;
 const timelineWidth=Math.max(560,(len+20)*pxPerSecond);
 const tick=len<=40?5:len<=120?15:30;
 const ticks=useMemo(()=>{const a:number[]=[];for(let t=0;t<=len;t+=tick)a.push(t);return a},[len,tick]);

 const timeRef=useRef<HTMLSpanElement>(null),headRef=useRef<HTMLDivElement>(null),meterRef=useRef<HTMLDivElement>(null);
 const holdTimer=useRef<number|undefined>(undefined),longPressed=useRef(false);
 useEffect(()=>{
  const e=s.engine;let raf=0;
  const frame=()=>{
   const live=e.recording||e.playing;
   const t=e.recording&&!e.playing?(performance.now()-e.recordStart)/1000:e.position();
   if(timeRef.current)timeRef.current.textContent=live?fmtTime(t):'00:00.0';
   if(headRef.current){headRef.current.style.opacity=live?'1':'0';headRef.current.style.left=`${t*pxPerSecond}px`}
   if(meterRef.current)meterRef.current.style.transform=`scaleX(${live||s.monitorOn?e.level():0})`;
   raf=requestAnimationFrame(frame);
  };
  frame();return()=>cancelAnimationFrame(raf);
 },[s.engine,len,s.monitorOn]);

 if(!p)return null;
 const cur=s.currentTrack;
 return <main className="page studio" onClick={e=>{const target=e.target as HTMLElement;if(!target.closest('button,input,textarea,select,.track-info,.clip,.track-buttons,.track-more'))s.setSelected(null)}}>
  <header className="topbar studio-top reference-top">
   <IconButton label="Back to projects" onClick={s.goLibrary}><ArrowLeft/></IconButton>
   <div className="studio-mode-switch"><button type="button" onClick={()=>s.setShowEffects(false)}><Mic2/></button><button type="button" className="mode-active" onClick={()=>s.setShowEffects(true)}><AudioWaveform/></button></div>
   <IconButton label="Studio settings" onClick={()=>s.setMenu(true)}><Settings/></IconButton>
  </header>

  <section className="transport-readout" aria-label="Transport">
   <span ref={timeRef} className={`time ${s.recording?'rec':''}`}>00:00.0</span>
   <div className="meter" aria-hidden="true"><div ref={meterRef}/></div>
   {s.recording&&<span className="rec-badge">● REC</span>}
  </section>

  <section className="timeline" aria-label="Timeline" style={{'--info-w':'104px','--timeline-width':`${timelineWidth}px`} as CSSProperties}>
   <div className="timeline-x">
   <div className="ruler" style={{width:timelineWidth+124}}><div className="ruler-spacer"/><div className="ruler-scale" style={{width:timelineWidth}}>{ticks.map(t=><span key={t} style={{left:`${t*pxPerSecond}px`}}>{fmtTime(t,false)}</span>)}</div></div>
   <div className="track-scroll"><div className="track-list" style={{width:timelineWidth+124}}>
    <button type="button" className="add-layer-row" onClick={s.pickBeat}><span>♛</span><b>Add Layer</b></button>
    {tracks.map(t=>{
     const span=trackSpan(t),start=Math.max(0,span.offset),width=Math.max(1.5,(span.end-start)*pxPerSecond);
     return <div key={t.id} className={`track-row ${cur?.id===t.id?'selected':''} ${t.muted?'is-muted':''} ${s.mergeSelection.includes(t.id)?'merge-selected':''}`} onPointerDown={()=>{longPressed.current=false;holdTimer.current=window.setTimeout(()=>{longPressed.current=true;s.setSelected(t.id);s.trackActions(t)},520)}} onPointerUp={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerLeave={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onContextMenu={e=>{e.preventDefault();s.setSelected(t.id);s.trackActions(t)}} draggable onDragStart={e=>{e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='move'}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const from=e.dataTransfer.getData('text/plain');if(from)s.reorderTrack(from,t.id)}}>
      <div className="track-info" onClick={()=>s.setSelected(t.id)}>
       <span className="track-icon" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={17}/>:t.kind==='choir'?<Layers size={17}/>:<Mic2 size={17}/>}</span>
       <div className="track-name"><b>{t.name}</b><small>{t.kind==='beat'?'Beat':t.kind==='choir'?`Choir ${semi(t)>0?'+':''}${semi(t)} st`:'Vocal'}</small></div>
       <button type="button" className="track-more" aria-label={`Actions for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.trackActions(t)}}><MoreHorizontal size={16}/></button>
       <div className="track-buttons">
        <button type="button" className={t.muted?'on':''} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}))}}>{t.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button>
        <button type="button" className={t.solo?'on solo':''} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,solo:!x.solo}))}}>S</button>
        <button type="button" className={s.armedTrackId===t.id?'arm-on':''} aria-pressed={s.armedTrackId===t.id} aria-label={s.armedTrackId===t.id?`Disarm ${t.name}`:`Arm ${t.name} for a new take`} onClick={e=>{e.stopPropagation();s.setArmedTrackId(s.armedTrackId===t.id?null:t.id);s.setSelected(t.id)}}>{s.armedTrackId===t.id?'● ARM':'ARM'}</button>
        <button type="button" aria-label={`Open mix for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.setShowEffects(true)}}><SlidersHorizontal size={14}/></button>
       </div>
      </div>
      <div className="track-lane"><button type="button" className={`clip ${cur?.id===t.id?'clip-selected':''}`} aria-label={`Select recording ${t.name}; edits apply only to this track`} aria-pressed={cur?.id===t.id} onPointerDown={e=>{e.stopPropagation();s.setSelected(t.id)}} onClick={e=>{e.stopPropagation();s.setSelected(t.id)}} style={{left:`${start*pxPerSecond}px`,width:`${width}px`,'--clip':t.color} as CSSProperties}>
       <Waveform buffer={t.buffer} color={t.color}/>
       {cur?.id===t.id&&<><span className="clip-handle clip-handle-left"/><span className="clip-handle clip-handle-right"/><span className="clip-selection-line"/></>}
      </button></div>
     </div>;
    })}
    {!tracks.length&&<div className="timeline-empty"><AudioLines size={30}/><b>Your timeline is ready</b><span>Record a vocal or add a beat to begin.</span></div>}
    <div className="playhead-layer"><div ref={headRef} className="playhead"/></div>
   </div></div></div>
  </section>

  <section className="studio-toolbar" aria-label="Editing toolbar">
   <IconButton label="Undo" onClick={()=>s.notify('Undo history is not available yet')}><RotateCcw/></IconButton>
   <IconButton label="Redo" onClick={()=>s.notify('Redo history is not available yet')}><RotateCcw className="redo-icon"/></IconButton>
   <IconButton label="Auto polish" onClick={()=>s.run('polish',s.autoPolish)}><Sparkles/></IconButton>
   <IconButton label="Split at playhead" onClick={()=>cur?s.splitTrack(cur):s.notify('Select a track first')}><Scissors/></IconButton>
   <IconButton label="Track mixer and effects" onClick={()=>s.setShowEffects(true)}><SlidersHorizontal/></IconButton>
   <IconButton label="Metronome and tempo" onClick={()=>s.setMenu(true)}><Activity/></IconButton>
  </section>

  <section className="fx-dock-sheet" aria-label="Effects and presets">
   <button className="fx-sheet-handle" type="button" aria-label="Expand effects" onClick={()=>s.setShowEffects(v=>!v)}><span/></button>
   <button type="button" className="preset-heading" onClick={()=>s.setShowEffects(true)}><span>Preset ({cur?.effects[s.effectTab]?.preset||'No Preset'})</span><ChevronDown size={16}/></button>
   <nav className="fx-icon-strip" aria-label="Effect chain">
    {EFFECT_ORDER.map(k=><button type="button" key={k} className={`fx-node ${s.effectTab===k?'active':''} ${cur?.effects[k]?.enabled?'enabled':''}`} onClick={()=>{s.setEffectTab(k);s.setShowEffects(true)}}>
      <span className="fx-node-circle">{effectGlyph(k)}</span><b>{EFFECT_TITLE[k]}</b><small>{cur?.effects[k]?.enabled?cur.effects[k].preset:'(Off)'}</small>
     </button>)}
   </nav>
   {cur&&<div className="fx-inline-controls">
    <div className="fx-inline-head"><b>{EFFECT_TITLE[s.effectTab]}</b><Toggle on={cur.effects[s.effectTab].enabled} label={`${EFFECT_TITLE[s.effectTab]} on or off`} onChange={v=>s.updateTrack(cur.id,x=>({...x,effects:{...x.effects,[s.effectTab]:{...x.effects[s.effectTab],enabled:v}}}))}/></div>
    <div className="chips">{EFFECT_PRESETS[s.effectTab].map(name=><button type="button" key={name} className={cur.effects[s.effectTab].preset===name?'selected':''} onClick={()=>{s.updateTrack(cur.id,x=>({...x,effects:{...x.effects,[s.effectTab]:{...x.effects[s.effectTab],preset:name,enabled:true,amount:PRESET_AMOUNT[name]??x.effects[s.effectTab].amount}}}));}}>{name}</button>)}</div>
   </div>}
  </section>

  <footer className="dock reference-dock">
   <button type="button" className={`dock-btn ${s.monitorOn?'active':''}`} aria-pressed={s.monitorOn} onClick={()=>{if(s.monitorOn)void s.toggleMonitor();else s.run('monitor',()=>{void s.toggleMonitor()})}}><Headphones/><small>Monitor</small></button>
   <button type="button" className={`record-btn ${s.recording?'recording':''}`} aria-label={s.recording?'Stop recording':'Start recording'} onClick={()=>{if(s.recording)void s.toggleRecord();else s.run('record',()=>{void s.toggleRecord()})}}><span/></button>
   <button type="button" className="add-beat-dock" onClick={s.pickBeat}><b>Add Beat</b><span><Plus/></span></button>
  </footer>

  {s.showEffects&&<EffectSheet s={s}/>}
  {s.showChoir&&<Sheet title="Choir Studio" eyebrow="Harmony generator" subtitle="Build layered harmony parts from one vocal take." onClose={()=>s.setShowChoir(false)}>
   <div className="choir-grid">{CHOIR_SPEC.map(([n,st],i)=><div key={n}><span style={{background:TRACK_COLORS[(i+1)%TRACK_COLORS.length]}}/><b>{n}</b><small>{st>0?'+':''}{st} st</small></div>)}</div>
   <p className="hint">Each part becomes its own track with separate volume, pan and effects. Pitch-shifted layers change length slightly; use Nudge to align them. Source: {cur&&cur.kind!=='beat'?cur.name:'select a vocal track first'}.</p>
   <button type="button" className="btn primary lg full" onClick={s.makeChoir}><Sparkles size={17}/> Generate five choir layers</button>
  </Sheet>}
 </main>;
}

function effectGlyph(k:EffectKey){
 const glyph:Partial<Record<EffectKey,string>>={pitch:'〽',eq:'⌁',compressor:'▥',gate:'⌑',deesser:'≋',reverb:'◉',echo:'◌',chorus:'✳',saturation:'◒',stereo:'◎',limiter:'▤'};
 return <span aria-hidden="true">{glyph[k]||'◉'}</span>;
}

function EffectSheet({s}:{s:StudioState}){
 const t=s.currentTrack;
 return <Sheet title={t?.name||'No track selected'} eyebrow="Track processing" onClose={()=>s.setShowEffects(false)}
  actions={t&&<button type="button" className="btn subtle sm" onClick={()=>s.saveTrackSettings(t)}><Save size={14}/> Save</button>}>
  {!t?<div className="empty slim"><p>Record a vocal or add a beat, then select it to edit its mix and effects.</p></div>:<>
   <div className="card">
    <Control label="Volume" value={Math.round(t.volume*100)} max={200} onChange={v=>s.updateTrack(t.id,x=>({...x,volume:v/100}))}/>
    <Control label="Pan" value={Math.round(t.pan*100)} min={-100} max={100} format={panFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,pan:v/100}))}/>
    <Control label="Nudge (timing)" value={Math.round(t.offsetMs||0)} min={NUDGE_MIN} max={NUDGE_MAX} step={10} format={nudgeFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,offsetMs:v}))}/>
   </div>
   <div className="tuning-settings">
    <div className="tuning-head"><div><b>Auto-tune key settings</b><small>Set the musical key and scale used as your tuning reference</small></div><button type="button" className="btn subtle sm" onClick={()=>s.setShowTuneSettings(v=>!v)}><Settings2 size={15}/>{s.showTuneSettings?'Hide':'Settings'}</button></div>
    {s.showTuneSettings&&<div className="tuning-selects"><label>Key<select value={s.musicalKey} onChange={e=>s.setMusicalKey(e.target.value)}>{['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'].map(x=><option key={x}>{x}</option>)}</select></label><label>Scale<select value={s.musicalScale} onChange={e=>s.setMusicalScale(e.target.value as any)}>{['Major','Minor','Harmonic Minor','Pentatonic Major','Pentatonic Minor'].map(x=><option key={x}>{x}</option>)}</select></label></div>}
   </div>
   <nav className="fx-tabs" aria-label="Effects">{EFFECT_ORDER.map(k=><button type="button" key={k} className={`${s.effectTab===k?'chosen':''} ${t.effects[k].enabled?'enabled':''}`} aria-pressed={s.effectTab===k} onClick={()=>s.setEffectTab(k)}>{EFFECT_TAB[k]}</button>)}</nav>
   <div className="fx-card-list"><EffectPanel effect={s.effectTab} state={t.effects[s.effectTab]} onChange={patch=>s.updateTrack(t.id,x=>({...x,effects:{...x.effects,[s.effectTab]:{...x.effects[s.effectTab],...patch}}}))} onReset={()=>s.updateTrack(t.id,x=>({...x,effects:{...x.effects,[s.effectTab]:defaultEffects()[s.effectTab]}}))} onPreview={()=>s.previewTrack(t)} previewing={s.previewTrackId===t.id} /></div>
   <div className="row gap-8 pad-top">
    <button type="button" className="btn subtle" onClick={()=>s.resetTrackSettings(t.id)}><RotateCcw size={14}/> Reset track</button>
    <button type="button" className="btn subtle" onClick={()=>{s.setShowEffects(false);s.setShowChoir(true)}}><Layers size={14}/> Choir Studio</button>
   </div>
  </>}
 </Sheet>;
}

function EffectPanel({effect,state,onChange,onReset,onPreview,previewing=false}:{effect:EffectKey;state:EffectState;onChange:(p:Partial<EffectState>)=>void;onReset:()=>void;onPreview:()=>void;previewing?:boolean}){
 const pitchFmt=(v:number)=>{const st=(v-50)*.24;return `${st>0?'+':''}${st.toFixed(1)} st`};
 return <article className={`fx-panel ${state.enabled?'fx-active':''}`}>
  <div className="fx-head">
   <div className="fx-thumb" style={{backgroundImage:`url(/images/studio-${EFFECT_ART[effect]}.webp)`}}/>
   <div className="fx-title"><b>{effect==='pitch'?'Pitch / tuning controls':EFFECT_TITLE[effect]}</b><small>{state.enabled?state.preset:'Bypassed'}</small></div>
   <button type="button" className="fx-preview" aria-label={previewing?'Stop preview':`Preview ${EFFECT_TITLE[effect]}`} onClick={onPreview}>{previewing?<Pause size={16}/>:<Play size={16}/>}<span>{previewing?'Stop':'Play'}</span></button>
   <button type="button" className="btn ghost sm" onClick={onReset}>Reset</button>
   <Toggle on={state.enabled} label={`${EFFECT_TITLE[effect]} on or off`} onChange={v=>onChange({enabled:v})}/>
  </div>
  <div className="chips">{EFFECT_PRESETS[effect].map(name=><button type="button" key={name} className={state.preset===name?'selected':''} onClick={()=>onChange({preset:name,enabled:true,amount:PRESET_AMOUNT[name]??state.amount})}>{name}</button>)}</div>
  {effect==='pitch'?<>
   <Control label="Pitch shift" value={state.amount} format={pitchFmt} onChange={v=>onChange({amount:v,enabled:true})}/>
   <Control label="Auto-tune strength" value={state.strength??70} onChange={v=>onChange({strength:v,enabled:true})}/>
  </>:<Control label={AMOUNT_LABEL[effect]} value={state.amount} onChange={v=>onChange({amount:v,enabled:true})}/>}
  {effect==='echo'&&<>
   <Control label="Delay time" value={state.timeMs??240} min={20} max={1200} step={10} format={v=>`${v} ms`} onChange={v=>onChange({timeMs:v,enabled:true})}/>
   <Control label="Feedback" value={state.feedback??32} onChange={v=>onChange({feedback:v,enabled:true})}/>
  </>}
  {effect!=='pitch'&&<Control label="Wet / dry mix" value={state.mix} onChange={v=>onChange({mix:v,enabled:true})}/>}
  <p className="hint">{effect==='pitch'?'Pitch shifting changes playback speed. Key and scale are saved as your tuning reference; note-by-note pitch detection is not part of this build.':'Preview the selected track with the current settings. The effect stays open while you listen.'}</p>
 </article>;
}
