import {useEffect,useMemo,useRef,useState} from 'react';
import type {CSSProperties} from 'react';
import {ArrowLeft,AudioLines,Download,Headphones,Layers,Menu,Mic2,MoreHorizontal,Music2,Pause,Play,Plus,RotateCcw,Save,Search,SlidersHorizontal,Sparkles,Volume2,VolumeX,Package,Copy,Move,Settings2,Clock3,Settings,AudioWaveform,Activity,ChevronDown} from 'lucide-react';
import type {Studio as StudioState} from '../useStudio';
import {IconButton,Sheet,Control,Toggle,Waveform,Picker} from '../components/ui';
import {EffectKey,EffectState,Track,defaultEffects,trackSpan,trackClips,trackRate,NUDGE_MIN,NUDGE_MAX} from '../audio';
import {EFFECT_ART,EFFECT_ORDER,EFFECT_TAB,EFFECT_PRESETS,EFFECT_TITLE,AMOUNT_LABEL,PRESET_AMOUNT,CHOIR_SPEC,TRACK_COLORS,fmtTime} from '../lib';

const panFmt=(v:number)=>v===0?'Center':v<0?`L ${-v}`:`R ${v}`;
const nudgeFmt=(v:number)=>`${v>0?'+':''}${v} ms`;
const semi=(t:Track)=>t.pitchSemitones||0;

export default function Studio({s}:{s:StudioState}){
 const p=s.project;
 const tracks=p?.tracks||[];
 const displayTracks=[...tracks.filter(t=>t.kind!=='beat'),...tracks.filter(t=>t.kind==='beat')];
 const len=useMemo(()=>{const m=Math.max(0,...tracks.map(t=>trackSpan(t).end));return Math.max(10,Math.ceil(m/5)*5)},[tracks]);
 const [pxPerSecond,setPxPerSecond]=useState(52);
 const [lyricsMode,setLyricsMode]=useState(false);
 const [lyrics,setLyrics]=useState('');
 const [selectedClipId,setSelectedClipId]=useState<string|undefined>(undefined);
 const [selectedClipIds,setSelectedClipIds]=useState<string[]>([]);
 const [clipMergeTrackId,setClipMergeTrackId]=useState<string|undefined>(undefined);
 const pinch=useRef<number|null>(null);
 const timelineWidth=Math.max(560,(len+20)*pxPerSecond);
 const tick=len<=40?5:len<=120?15:30;
 const ticks=useMemo(()=>{const a:number[]=[];for(let t=0;t<=len;t+=tick)a.push(t);return a},[len,tick]);

 const timeRef=useRef<HTMLSpanElement>(null),headRef=useRef<HTMLDivElement>(null),meterRef=useRef<HTMLDivElement>(null),timelineScrollRef=useRef<HTMLDivElement>(null);
 const holdTimer=useRef<number|undefined>(undefined),longPressed=useRef(false);
 const clipGesture=useRef<{id:string;clipId?:string;mode:'move'|'left'|'right';startX:number;offset:number;duration:number;moved:boolean}|null>(null);
 useEffect(()=>{
  const e=s.engine;let raf=0;
  const frame=()=>{
   const live=e.recording||e.playing;
   const t=e.recording&&!e.playing?(performance.now()-e.recordStart)/1000:e.position();
   if(timeRef.current)timeRef.current.textContent=live?fmtTime(t):'00:00.0';
   if(headRef.current){headRef.current.style.opacity='1';headRef.current.style.left=`${t*pxPerSecond}px`}
   if(live&&timelineScrollRef.current){const sc=timelineScrollRef.current;const x=t*pxPerSecond;const anchor=sc.clientWidth*.34;if(x>sc.scrollLeft+sc.clientWidth*.72||x<sc.scrollLeft+anchor*.25)sc.scrollLeft=Math.max(0,x-anchor)}
   if(meterRef.current)meterRef.current.style.transform=`scaleX(${live||s.monitorOn?e.level():0})`;
   raf=requestAnimationFrame(frame);
  };
  frame();return()=>cancelAnimationFrame(raf);
 },[s.engine,len,s.monitorOn,pxPerSecond]);

 if(!p)return null;
 const cur=s.currentTrack;
 return <main className="page studio" onClick={e=>{const target=e.target as HTMLElement;if(!target.closest('button,input,textarea,select,.track-row,.track-info,.track-lane,.clip,.track-buttons,.track-more'))s.setSelected(null)}}>
  <header className="topbar studio-top reference-top">
   <IconButton label="Back to projects" onClick={s.goLibrary}><ArrowLeft/></IconButton>
   <div className="studio-mode-switch"><button type="button" className={!lyricsMode?'mode-active':''} aria-label="Main Studio" aria-pressed={!lyricsMode} onClick={()=>setLyricsMode(false)}><AudioWaveform/></button><button type="button" className={lyricsMode?'mode-active':''} aria-label="Lyrics Studio" aria-pressed={lyricsMode} onClick={()=>setLyricsMode(true)}><Mic2/></button></div>
   <IconButton label="FX and Auto Tune" onClick={()=>{setLyricsMode(false);s.setEffectTab('pitch');s.setShowEffects(true)}}><Sparkles/></IconButton>
   <IconButton label="Studio settings" onClick={()=>s.setMenu(true)}><Settings/></IconButton>
  </header>

  <section className="transport-readout" aria-label="Transport">
   <span ref={timeRef} className={`time ${s.recording?'rec':''}`}>00:00.0</span>
   <div className="meter" aria-hidden="true"><div ref={meterRef}/></div>
   {s.recording&&<span className="rec-badge">● REC</span>}
  </section>

  <section className="timeline" aria-label="Timeline" onTouchStart={e=>{if(e.touches.length===2)pinch.current=Math.abs(e.touches[0].clientX-e.touches[1].clientX)}} onTouchMove={e=>{if(e.touches.length===2&&pinch.current!==null){const d=Math.abs(e.touches[0].clientX-e.touches[1].clientX);if(Math.abs(d-pinch.current)>18){setPxPerSecond(v=>Math.max(20,Math.min(120,v*(d>pinch.current! ? 1.08:.92))));pinch.current=d}}}} onTouchEnd={()=>{pinch.current=null}} style={{'--info-w':'104px','--timeline-width':`${timelineWidth}px`} as CSSProperties}>
   <div className="timeline-x" ref={timelineScrollRef}>
   <div className="ruler" style={{width:timelineWidth+124}}><div className="ruler-spacer"/><div className="ruler-scale" style={{width:timelineWidth}}>{ticks.map(t=><span key={t} style={{left:`${t*pxPerSecond}px`}}>{fmtTime(t,false)}</span>)}</div></div>
   <div className="track-scroll"><div className="track-list" style={{width:timelineWidth+124}}>
    <button type="button" className="add-layer-row" onClick={s.pickBeat}><span>♛</span><b>Add Layer</b></button>
    {displayTracks.map(t=>{
     const span=trackSpan(t),start=Math.max(0,span.offset),width=Math.max(1.5,(span.end-start)*pxPerSecond);
     return <div key={t.id} className={`track-row ${cur?.id===t.id?'selected':''} ${t.muted?'is-muted':''} ${s.mergeSelection.includes(t.id)?'merge-selected':''}`} onClick={e=>{const target=e.target as HTMLElement;if(longPressed.current){longPressed.current=false;return}if(target.closest('.clip,.track-buttons,.track-more'))return;if(s.engine.playing)void s.togglePlay();s.setSelected(t.id);s.trackActions(t)}} onPointerDown={()=>{longPressed.current=false;holdTimer.current=window.setTimeout(()=>{longPressed.current=true;s.setSelected(t.id);s.toggleMergeSelection(t);s.notify(s.mergeSelection.includes(t.id)?'Removed from merge selection':'Added to merge selection · long-press more clips to merge')},520)}} onPointerUp={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerLeave={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onContextMenu={e=>{e.preventDefault();s.setSelected(t.id);s.trackActions(t)}} draggable onDragStart={e=>{e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='move'}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const from=e.dataTransfer.getData('text/plain');if(from)s.reorderTrack(from,t.id)}}>
      <div className="track-info">
       <span className="track-icon" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={17}/>:t.kind==='choir'?<Layers size={17}/>:<Mic2 size={17}/>}</span>
       <div className="track-name"><b>{t.name}</b><small>{t.kind==='beat'?'Beat':t.kind==='choir'?`Choir ${semi(t)>0?'+':''}${semi(t)} st`:'Vocal'}</small></div>
       <button type="button" className="track-more" aria-label={`Actions for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.trackActions(t,selectedClipId)}}><MoreHorizontal size={16}/></button>
       <div className="track-buttons">
        <button type="button" className={t.muted?'on':''} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}))}}>{t.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button>
        <button type="button" className={t.solo?'on solo':''} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,solo:!x.solo}))}}>S</button>
        <button type="button" className={s.armedTrackId===t.id?'arm-on':''} aria-pressed={s.armedTrackId===t.id} aria-label={s.armedTrackId===t.id?`Disarm ${t.name}`:`Arm ${t.name} for a new take`} onClick={e=>{e.stopPropagation();s.setArmedTrackId(s.armedTrackId===t.id?null:t.id);s.setSelected(t.id)}}>{s.armedTrackId===t.id?'● ARM':'ARM'}</button>
        <button type="button" aria-label={`Open mix for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.setShowEffects(true)}}><SlidersHorizontal size={14}/></button>
       </div>
      </div>
      <div className="track-lane">{trackClips(t).map(c=>{
       const rate=trackRate({...t,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects});
       const clipStart=Math.max(0,c.offsetMs/1000),clipWidth=Math.max(1.5,c.buffer.duration/rate*pxPerSecond);
       return <button key={c.id} type="button" className={`clip ${cur?.id===t.id&&selectedClipId===c.id?'clip-selected':''} ${selectedClipIds.includes(c.id)?'merge-selected':''}`} aria-label={`Select clip in ${t.name}`} aria-pressed={cur?.id===t.id&&selectedClipId===c.id} onPointerDown={e=>{e.stopPropagation();(e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId);longPressed.current=false;const target=e.target as HTMLElement;const mode=target.closest('.clip-handle-left')?'left':target.closest('.clip-handle-right')?'right':'move';clipGesture.current={id:t.id,clipId:c.id,mode,startX:e.clientX,offset:c.offsetMs,duration:c.buffer.duration,moved:false};holdTimer.current=window.setTimeout(()=>{if(!clipGesture.current?.moved){longPressed.current=true;s.setSelected(t.id);setSelectedClipId(c.id);setSelectedClipIds(old=>clipMergeTrackId===t.id?(old.includes(c.id)?old.filter(id=>id!==c.id):[...old,c.id]):[c.id]);setClipMergeTrackId(t.id);s.notify('Clip selection updated · long-press more clips on this track to merge')}},520)}} onPointerMove={e=>{const g=clipGesture.current;if(!g||g.id!==t.id||g.clipId!==c.id)return;const dx=e.clientX-g.startX;if(Math.abs(dx)>5){g.moved=true;if(holdTimer.current)window.clearTimeout(holdTimer.current);const el=e.currentTarget as HTMLButtonElement;if(g.mode==='move')el.style.transform=`translateX(${dx}px)`;else if(g.mode==='left'){const d=Math.max(0,Math.min(g.duration-.01,dx/pxPerSecond));el.style.left=`${clipStart*pxPerSecond+d*pxPerSecond}px`;el.style.width=`${Math.max(1,(g.duration-d)*pxPerSecond)}px`}else{const d=Math.max(.01,Math.min(g.duration,g.duration+dx/pxPerSecond));el.style.width=`${Math.max(1,d*pxPerSecond)}px`}}}} onPointerUp={e=>{e.stopPropagation();if(holdTimer.current)window.clearTimeout(holdTimer.current);const g=clipGesture.current;clipGesture.current=null;if(g?.moved){const dx=e.clientX-g.startX,delta=dx/pxPerSecond;if(g.mode==='move')s.moveClip(t.id,delta,c.id);else if(g.mode==='left')s.trimTrack(t.id,Math.max(0,delta),g.duration,c.id);else s.trimTrack(t.id,0,Math.max(.01,g.duration+delta),c.id);(e.currentTarget as HTMLButtonElement).style.transform='';}else if(!longPressed.current){if(cur?.id===t.id&&selectedClipId===c.id){s.setSelected(null);setSelectedClipId(undefined)}else{s.setSelected(t.id);setSelectedClipId(c.id)}}(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId)}} onPointerCancel={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current);clipGesture.current=null}} onClick={e=>{e.stopPropagation();if(longPressed.current)longPressed.current=false}} style={{left:`${clipStart*pxPerSecond}px`,width:`${clipWidth}px`,'--clip':t.color} as CSSProperties}>
        <Waveform buffer={c.buffer} color={t.color}/>
        {cur?.id===t.id&&selectedClipId===c.id&&<><span className="clip-handle clip-handle-left"/><span className="clip-handle clip-handle-right"/><span className="clip-selection-line"/></>}
       </button>;
      })}</div>
     </div>;
    })}
    {!tracks.length&&<div className="timeline-empty"><AudioLines size={30}/><b>Your timeline is ready</b><span>Record a vocal or add a beat to begin.</span></div>}
    <div className="playhead-layer"><div ref={headRef} className="playhead"/></div>
   </div></div></div>
  </section>

  <section className="studio-toolbar" aria-label="Editing toolbar">
   <IconButton label="Undo" onClick={s.undo}><RotateCcw/></IconButton>
   <IconButton label="Redo" onClick={s.redo}><RotateCcw className="redo-icon"/></IconButton>
   <IconButton label={s.playing?'Pause tracks':'Play tracks'} pressed={s.playing} onClick={()=>void s.togglePlay()}>{s.playing?<Pause/>:<Play/>}</IconButton>
   <IconButton label="Compressor" onClick={()=>{setLyricsMode(false);s.setEffectTab('compressor');s.setShowEffects(true)}}><Activity/></IconButton>
   <IconButton label="Equalizer" onClick={()=>{setLyricsMode(false);s.setEffectTab('eq');s.setShowEffects(true)}}><SlidersHorizontal/></IconButton>
   <IconButton label="Echo" onClick={()=>{setLyricsMode(false);s.setEffectTab('echo');s.setShowEffects(true)}}><AudioWaveform/></IconButton>
   {selectedClipIds.length>1&&cur&&clipMergeTrackId===cur.id&&<IconButton label={`Merge ${selectedClipIds.length} selected clips`} onClick={()=>{void s.mergeClips(cur.id,selectedClipIds);setSelectedClipIds([]);setClipMergeTrackId(undefined)}}><Layers/></IconButton>}
   {s.mergeSelection.length>1&&<IconButton label={`Merge ${s.mergeSelection.length} selected tracks`} onClick={()=>void s.mergeSelectedTracks()}><Layers/></IconButton>}
  </section>

  {lyricsMode?<section className="lyrics-dock-sheet" aria-label="Lyrics writing"><div className="lyrics-head"><b>Lyrics Studio</b><span>Write and follow along while recording</span></div><textarea value={lyrics} onChange={e=>setLyrics(e.target.value)} placeholder={'Verse 1…\n\nChorus…\n\nVerse 2…'} /></section>:<section className="fx-dock-sheet" aria-label="Effects and presets">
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
  </section>}

  <footer className="dock reference-dock">
   <button type="button" className={`dock-btn ${s.monitorOn?'active':''}`} aria-pressed={s.monitorOn} onClick={()=>{if(s.monitorOn)void s.toggleMonitor();else s.run('monitor',()=>{void s.toggleMonitor()})}}><Headphones/><small>Monitor</small></button>
   <button type="button" className={`record-btn ${s.recording?'recording':''}`} aria-label={s.recording?'Stop recording':'Start recording'} onClick={()=>{if(s.recording)void s.toggleRecord();else s.run('record',()=>{void s.toggleRecord()})}}><span/></button>
   <button type="button" className="add-beat-dock" onClick={s.pickBeat}><b>Add Beat</b><span><Plus/></span></button>
  </footer>

  {s.showEffects&&<EffectSheet s={s}/>}
  {s.showChoir&&<Sheet title="Choir Studio" eyebrow="Harmony generator" subtitle="Create one aligned composite harmony clip from one vocal take." onClose={()=>s.setShowChoir(false)}>
   <div className="choir-grid">{CHOIR_SPEC.map(([n,st],i)=><div key={n}><span style={{background:TRACK_COLORS[(i+1)%TRACK_COLORS.length]}}/><b>{n}</b><small>{st>0?'+':''}{st} st</small></div>)}</div>
   <p className="hint">Five pitch-shifted voices are rendered into one clip with matched start and duration. Edit the resulting stack as a single track. Source: {cur&&cur.kind!=='beat'?cur.name:'select a vocal track first'}.</p>
   <button type="button" className="btn primary lg full" onClick={s.makeChoir}><Sparkles size={17}/> Generate one harmony track</button>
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
    <div className="tuning-head"><div><b>Auto-tune key settings</b><small>Set the musical key and scale used as your tuning reference</small></div><div className="row gap-8"><button type="button" className="btn primary sm" onClick={()=>void s.autoTune(t.effects.pitch.strength??72)}><Sparkles size={14}/> Apply Auto Tune</button><button type="button" className="btn subtle sm" onClick={()=>s.setShowTuneSettings(v=>!v)}><Settings2 size={15}/>{s.showTuneSettings?'Hide':'Settings'}</button></div></div>
    {s.showTuneSettings&&<div className="tuning-selects"><Picker label="Key" value={s.musicalKey} options={['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']} onChange={s.setMusicalKey}/><Picker label="Scale" value={s.musicalScale} options={['Major','Minor','Harmonic Minor','Pentatonic Major','Pentatonic Minor']} onChange={v=>s.setMusicalScale(v as any)}/></div>}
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
   <Control label="Correction amount" value={state.strength??70} onChange={v=>onChange({strength:v,enabled:true})}/>
   <Control label="Retune speed" value={state.retuneSpeedMs??55} min={5} max={500} step={5} format={v=>v<=20?`${v} ms · Fast`:`${v} ms · Smooth`} onChange={v=>onChange({retuneSpeedMs:v,enabled:true})}/>
  </>:<Control label={AMOUNT_LABEL[effect]} value={state.amount} onChange={v=>onChange({amount:v,enabled:true})}/>}
  {effect==='echo'&&<>
   <Control label="Delay time" value={state.timeMs??240} min={20} max={1200} step={10} format={v=>`${v} ms`} onChange={v=>onChange({timeMs:v,enabled:true})}/>
   <Control label="Feedback" value={state.feedback??32} onChange={v=>onChange({feedback:v,enabled:true})}/>
  </>}
  {effect!=='pitch'&&<Control label="Wet / dry mix" value={state.mix} onChange={v=>onChange({mix:v,enabled:true})}/>}
  <p className="hint">{effect==='pitch'?'Auto Tune uses YIN pitch detection and pitch-synchronous formant-aware grain processing off the UI thread. It leaves unvoiced consonants and uncertain frames largely untouched. Choose a key and scale, set correction amount and retune speed, then Apply Auto Tune to render the correction into this recording.':'Preview the selected track with the current settings. The effect stays open while you listen.'}</p>
 </article>;
}
