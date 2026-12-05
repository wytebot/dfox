import {useEffect,useMemo,useRef} from 'react';
import type {CSSProperties} from 'react';
import {ArrowLeft,AudioLines,Download,Headphones,Layers,Menu,Mic2,MoreHorizontal,Music2,Pause,Play,Plus,RotateCcw,Save,Search,SlidersHorizontal,Sparkles,Volume2,VolumeX,Package} from 'lucide-react';
import type {Studio as StudioState} from '../useStudio';
import {IconButton,Sheet,Control,Toggle,Waveform} from '../components/ui';
import {EffectKey,EffectState,Track,defaultEffects,trackSpan,NUDGE_MIN,NUDGE_MAX} from '../audio';
import {EFFECT_ART,EFFECT_ORDER,EFFECT_PRESETS,EFFECT_TAB,EFFECT_TITLE,AMOUNT_LABEL,PRESET_AMOUNT,CHOIR_SPEC,TRACK_COLORS,fmtTime} from '../lib';

const panFmt=(v:number)=>v===0?'Center':v<0?`L ${-v}`:`R ${v}`;
const nudgeFmt=(v:number)=>`${v>0?'+':''}${v} ms`;
const semi=(t:Track)=>t.pitchSemitones||0;

export default function Studio({s}:{s:StudioState}){
 const p=s.project;
 const tracks=p?.tracks||[];
 const len=useMemo(()=>{const m=Math.max(0,...tracks.map(t=>trackSpan(t).end));return Math.max(10,Math.ceil(m/5)*5)},[tracks]);
 const tick=len<=40?5:len<=120?15:30;
 const ticks=useMemo(()=>{const a:number[]=[];for(let t=0;t<=len;t+=tick)a.push(t);return a},[len,tick]);

 const timeRef=useRef<HTMLSpanElement>(null),headRef=useRef<HTMLDivElement>(null),meterRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const e=s.engine;let raf=0;
  const frame=()=>{
   const live=e.recording||e.playing;
   const t=e.recording&&!e.playing?(performance.now()-e.recordStart)/1000:e.position();
   if(timeRef.current)timeRef.current.textContent=live?fmtTime(t):'00:00.0';
   if(headRef.current){headRef.current.style.opacity=live?'1':'0';headRef.current.style.left=`${Math.min(100,(t/len)*100)}%`}
   if(meterRef.current)meterRef.current.style.transform=`scaleX(${live||s.monitorOn?e.level():0})`;
   raf=requestAnimationFrame(frame);
  };
  frame();return()=>cancelAnimationFrame(raf);
 },[s.engine,len,s.monitorOn]);

 if(!p)return null;
 const cur=s.currentTrack;
 return <main className="page studio">
  <header className="topbar studio-top">
   <IconButton label="Back to projects" onClick={s.goLibrary}><ArrowLeft/></IconButton>
   <button type="button" className="session-title" onClick={()=>s.renameProject(p)} aria-label="Rename project"><b>{p.name}</b><small>{tracks.length} track{tracks.length===1?'':'s'} · autosaved</small></button>
   <IconButton label="Search DFox" onClick={()=>s.setShowSearch(true)}><Search/></IconButton>
   <IconButton label="Open menu" onClick={()=>s.setMenu(true)}><Menu/></IconButton>
  </header>

  <section className="transport-readout" aria-label="Transport">
   <span ref={timeRef} className={`time ${s.recording?'rec':''}`}>00:00.0</span>
   <div className="meter" aria-hidden="true"><div ref={meterRef}/></div>
   {s.recording&&<span className="rec-badge">● REC</span>}
  </section>

  <section className="timeline" aria-label="Timeline" style={{'--info-w':'124px'} as CSSProperties}>
   <div className="ruler"><div className="ruler-spacer"/><div className="ruler-scale">{ticks.map(t=><span key={t} style={{left:`${(t/len)*100}%`}}>{fmtTime(t,false)}</span>)}</div></div>
   <div className="track-scroll"><div className="track-list">
    {tracks.map(t=>{
     const span=trackSpan(t),start=Math.max(0,span.offset),width=Math.max(1.5,((span.end-start)/len)*100);
     return <div key={t.id} className={`track-row ${cur?.id===t.id?'selected':''} ${t.muted?'is-muted':''}`} onClick={()=>s.setSelected(t.id)}>
      <div className="track-info">
       <span className="track-icon" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={17}/>:t.kind==='choir'?<Layers size={17}/>:<Mic2 size={17}/>}</span>
       <div className="track-name"><b>{t.name}</b><small>{t.kind==='beat'?'Beat':t.kind==='choir'?`Choir ${semi(t)>0?'+':''}${semi(t)} st`:'Vocal'}</small></div>
       <button type="button" className="track-more" aria-label={`Actions for ${t.name}`} onClick={e=>{e.stopPropagation();s.trackActions(t)}}><MoreHorizontal size={16}/></button>
       <div className="track-buttons">
        <button type="button" className={t.muted?'on':''} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}))}}>{t.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button>
        <button type="button" className={t.solo?'on solo':''} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,solo:!x.solo}))}}>S</button>
        <button type="button" aria-label={`Open mix for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.setShowEffects(true)}}><SlidersHorizontal size={14}/></button>
       </div>
      </div>
      <div className="track-lane"><div className="clip" style={{left:`${(start/len)*100}%`,width:`${Math.min(width,100-(start/len)*100)}%`,'--clip':t.color} as CSSProperties}><Waveform buffer={t.buffer} color={t.color}/></div></div>
     </div>;
    })}
    {!tracks.length&&<div className="timeline-empty"><AudioLines size={30}/><b>Your timeline is ready</b><span>Record a vocal or add a beat to begin.</span></div>}
    <div className="playhead-layer"><div ref={headRef} className="playhead"/></div>
   </div></div>
  </section>

  <nav className="tools" aria-label="Studio tools">
   <button type="button" onClick={()=>s.run('polish',s.autoPolish)}><Sparkles size={16}/>Polish</button>
   <button type="button" onClick={()=>s.applyAudioEdit('normalize')} disabled={!cur}><AudioLines size={16}/>Normalize</button>
   <button type="button" onClick={()=>s.applyAudioEdit('fade-in')} disabled={!cur}><SlidersHorizontal size={16}/>Fade in</button>
   <button type="button" onClick={()=>s.applyAudioEdit('fade-out')} disabled={!cur}><SlidersHorizontal size={16}/>Fade out</button>
   <button type="button" onClick={()=>s.run('choir',()=>s.setShowChoir(true))}><Layers size={16}/>Choir</button>
   <button type="button" onClick={()=>s.setShowEffects(true)}><SlidersHorizontal size={16}/>Mix & FX</button>
   <button type="button" onClick={()=>cur?s.saveTrackSettings(cur):s.notify('Select a track first')}><Save size={16}/>Save settings</button>
   <button type="button" onClick={()=>s.run('export',s.previewMix)}><Download size={16}/>Preview & save</button>
   <button type="button" onClick={()=>s.run('archive',()=>{void s.exportProject()})}><Package size={16}/>Archive</button>
  </nav>

  <footer className="dock">
   <button type="button" className={`dock-btn ${s.monitorOn?'active':''}`} aria-pressed={s.monitorOn} onClick={()=>{if(s.monitorOn)void s.toggleMonitor();else s.run('monitor',()=>{void s.toggleMonitor()})}}><Headphones/><small>Monitor</small></button>
   <button type="button" className="dock-btn" onClick={s.pickBeat}><Plus/><small>Add beat</small></button>
   <button type="button" className={`record-btn ${s.recording?'recording':''}`} aria-label={s.recording?'Stop recording':'Start recording'} onClick={()=>{if(s.recording)void s.toggleRecord();else s.run('record',()=>{void s.toggleRecord()})}}><span/></button>
   <button type="button" className={`dock-btn ${s.playing&&!s.recording?'active':''}`} aria-label={s.playing?'Stop playback':'Play'} onClick={()=>{void s.togglePlay()}}>{s.playing&&!s.recording?<Pause/>:<Play/>}<small>{s.playing&&!s.recording?'Stop':'Play'}</small></button>
   <button type="button" className="dock-btn" onClick={()=>s.setShowEffects(true)}><SlidersHorizontal/><small>Mix</small></button>
  </footer>

  {s.showEffects&&<EffectSheet s={s}/>}
  {s.showChoir&&<Sheet title="Choir Studio" eyebrow="Harmony generator" subtitle="Build layered harmony parts from one vocal take." onClose={()=>s.setShowChoir(false)}>
   <div className="choir-grid">{CHOIR_SPEC.map(([n,st],i)=><div key={n}><span style={{background:TRACK_COLORS[(i+1)%TRACK_COLORS.length]}}/><b>{n}</b><small>{st>0?'+':''}{st} st</small></div>)}</div>
   <p className="hint">Each part becomes its own track with separate volume, pan and effects. Pitch-shifted layers change length slightly; use Nudge to align them. Source: {cur&&cur.kind!=='beat'?cur.name:'select a vocal track first'}.</p>
   <button type="button" className="btn primary lg full" onClick={s.makeChoir}><Sparkles size={17}/> Generate five choir layers</button>
  </Sheet>}
 </main>;
}

function EffectSheet({s}:{s:StudioState}){
 const t=s.currentTrack;
 const key=s.effectTab;
 return <Sheet title={t?.name||'No track selected'} eyebrow="Track processing" onClose={()=>s.setShowEffects(false)}
  actions={t&&<button type="button" className="btn subtle sm" onClick={()=>s.saveTrackSettings(t)}><Save size={14}/> Save</button>}>
  {!t?<div className="empty slim"><p>Record a vocal or add a beat, then select it to edit its mix and effects.</p></div>:<>
   <div className="card">
    <Control label="Volume" value={Math.round(t.volume*100)} onChange={v=>s.updateTrack(t.id,x=>({...x,volume:v/100}))}/>
    <Control label="Pan" value={Math.round(t.pan*100)} min={-100} max={100} format={panFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,pan:v/100}))}/>
    <Control label="Nudge (timing)" value={Math.round(t.offsetMs||0)} min={NUDGE_MIN} max={NUDGE_MAX} step={10} format={nudgeFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,offsetMs:v}))}/>
   </div>
   <div className="fx-tabs" role="tablist" aria-label="Effects">{EFFECT_ORDER.map(k=>
    <button type="button" role="tab" aria-selected={key===k} key={k} className={`${key===k?'chosen':''} ${t.effects[k].enabled?'enabled':''}`} onClick={()=>s.setEffectTab(k)}>{EFFECT_TAB[k]}</button>)}</div>
   <EffectPanel effect={key} state={t.effects[key]} onChange={patch=>s.setFx(key,patch)} onReset={()=>s.setFx(key,defaultEffects()[key])}/>
   <div className="row gap-8 pad-top">
    <button type="button" className="btn subtle" onClick={()=>s.resetTrackSettings(t.id)}><RotateCcw size={14}/> Reset track</button>
    <button type="button" className="btn subtle" onClick={()=>{s.setShowEffects(false);s.setShowChoir(true)}}><Layers size={14}/> Choir Studio</button>
   </div>
  </>}
 </Sheet>;
}

function EffectPanel({effect,state,onChange,onReset}:{effect:EffectKey;state:EffectState;onChange:(p:Partial<EffectState>)=>void;onReset:()=>void}){
 const pitchFmt=(v:number)=>{const st=(v-50)*.24;return `${st>0?'+':''}${st.toFixed(1)} st`};
 return <div className="fx-panel">
  <div className="fx-head">
   <div className="fx-thumb" style={{backgroundImage:`url(/images/studio-${EFFECT_ART[effect]}.webp)`}}/>
   <div className="fx-title"><b>{EFFECT_TITLE[effect]}</b><small>{state.enabled?state.preset:'Bypassed'}</small></div>
   <button type="button" className="btn ghost sm" onClick={onReset}>Reset</button>
   <Toggle on={state.enabled} label={`${EFFECT_TITLE[effect]} on or off`} onChange={v=>onChange({enabled:v})}/>
  </div>
  <div className="chips">{EFFECT_PRESETS[effect].map(name=>
   <button type="button" key={name} className={state.preset===name?'selected':''} onClick={()=>onChange({preset:name,enabled:true,amount:PRESET_AMOUNT[name]??state.amount})}>{name}</button>)}</div>
  <Control label={AMOUNT_LABEL[effect]} value={state.amount} format={effect==='pitch'?pitchFmt:undefined} onChange={v=>onChange({amount:v,enabled:true})}/>
  {effect!=='pitch'&&<Control label="Wet / dry mix" value={state.mix} onChange={v=>onChange({mix:v,enabled:true})}/>}
  <p className="hint">Changes are applied while the session plays. Toggle the switch to compare with the effect bypassed.</p>
 </div>;
}
