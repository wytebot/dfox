import {useEffect,useState} from 'react';
import {AudioWaveform,Menu,MoreHorizontal,MoreVertical,Pause,Play,Music2,Plus,Search,ShieldCheck,Upload} from 'lucide-react';
import type {Studio} from '../useStudio';
import {IconButton,Waveform,StoredWaveform} from '../components/ui';
import {TRACK_COLORS,fmtDate,type Project} from '../lib';

/** Finished songs: tapping one plays the exported audio right here; the studio is not opened. */
function FinishedList({s,list}:{s:Studio;list:Project[]}){
 const [activeId,setActiveId]=useState<string|null>(null),[url,setUrl]=useState('');
 const blob=list.find(p=>p.id===activeId)?.mix?.blob;
 useEffect(()=>{
  if(!blob){setUrl('');return}
  const next=URL.createObjectURL(blob);setUrl(next);
  return()=>URL.revokeObjectURL(next);
 },[blob]);
 const toggle=(p:Project)=>{
  if(!p.mix){s.notify('No saved audio. Use ⋮ to reopen it and export again.');return}
  s.engine.stop();setActiveId(id=>id===p.id?null:p.id);
 };
 return <ul className="finished-list">{list.map(p=>{const on=activeId===p.id;return <li key={p.id}>
  <div className="finished-row">
   <button type="button" className="finished-play" aria-label={`${on?'Stop':'Play'} ${p.name}`} onClick={()=>toggle(p)}>
    <span className="finished-ico">{on?<Pause size={18}/>:<Play size={18}/>}</span>
    <span className="finished-name"><b>{p.name}</b><small>{fmtDate(p.updated)}{p.mix?` · ${p.mix.ext.toUpperCase()}`:''}</small></span>
   </button>
   <button type="button" className="finished-more" aria-label={`Options for ${p.name}`} onClick={()=>s.projectActions(p)}><MoreVertical size={20}/></button>
  </div>
  {on&&url&&<audio src={url} controls autoPlay onError={()=>s.notify('This file could not be played here. Use Download instead.')}/>}
 </li>})}</ul>;
}

export default function Library({s}:{s:Studio}){
 const q=s.query.trim().toLowerCase();
 const [tab,setTab]=useState<'unfinished'|'finished'>('unfinished');
 const inTab=s.projects.filter(p=>!!p.finished===(tab==='finished'));
 const list=inTab.filter(p=>p.name.toLowerCase().includes(q));
 return <main className="page library">
  <header className="topbar">
   <div className="brand"><div className="brand-mark"><AudioWaveform/></div><div><b>Onion</b><small>Vocal production studio</small></div></div>
   <div className="row gap-8">
    <IconButton label="Search Onion" onClick={()=>s.setShowSearch(true)}><Search/></IconButton>
    <IconButton label="Open menu" onClick={()=>s.setMenu(true)}><Menu/></IconButton>
   </div>
  </header>
  <section className="page-title">
   <div><h1>Projects</h1><p>{s.projects.length?`${s.projects.length} project${s.projects.length===1?'':'s'} on this device`:'Your sessions are stored on this device'}</p></div>
   <div className="row gap-8">
    <button type="button" className="btn subtle" onClick={()=>s.fileRef.current?.click()}><Upload size={16}/> Import</button>
    <button type="button" className="btn primary" onClick={s.newProject}><Plus size={16}/> New</button>
   </div>
  </section>
  <nav className="library-tabs" role="tablist" aria-label="Project status">{(['unfinished','finished'] as const).map(t=>{const n=s.projects.filter(p=>!!p.finished===(t==='finished')).length;return <button type="button" role="tab" key={t} aria-selected={tab===t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t==='finished'?'Finished':'Unfinished'}{s.loaded&&<small>{n}</small>}</button>})}</nav>
  {s.projects.length>0&&<div className="searchbox"><Search size={16}/><input value={s.query} onChange={e=>s.setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects"/></div>}
  {!s.loaded?<div className="empty"><p>Loading your projects…</p></div>
  :s.projects.length===0?<div className="empty">
    <div className="empty-icon"><Music2/></div><h2>Your studio starts here</h2>
    <p>Create a project, record a vocal or bring in a beat. Everything stays on this device.</p>
    <button type="button" className="btn primary lg" onClick={s.newProject}><Plus size={18}/> Create first project</button>
   </div>
  :list.length===0?<div className="empty"><p>{q&&inTab.length?`No ${tab} projects match “${s.query}”.`:tab==='finished'?'No finished projects yet. Export a project and it appears here.':'No unfinished projects.'}</p></div>
  :tab==='finished'?<FinishedList s={s} list={list}/>
  :<div className="project-grid">{list.map((p,i)=>{
    const first=p.tracks[0],saved=p.stored?.tracks?.[0],blob=saved?.clips?.[0]?.audio??saved?.audio;
    const count=p.stored?p.stored.tracks?.length??0:p.tracks.length,color=TRACK_COLORS[i%TRACK_COLORS.length];
    return <article className="project-card" key={p.id}>
     <button type="button" className="project-art" onClick={()=>{void s.openProject(p)}} aria-label={`Open ${p.name}`}>
      {first?<Waveform buffer={first.buffer} color={color}/>:blob?<StoredWaveform blob={blob} color={color}/>:<AudioWaveform size={30}/>}
     </button>
     <div className="project-meta">
      <button type="button" className="project-name" onClick={()=>{void s.openProject(p)}}>{p.name}</button>
      <small>{fmtDate(p.updated)} · {count} track{count===1?'':'s'}</small>
     </div>
     <button type="button" className="more-btn" aria-label={`Actions for ${p.name}`} onClick={()=>s.projectActions(p)}><MoreHorizontal size={18}/></button>
    </article>})}</div>}
  <div className="privacy-note"><ShieldCheck size={14}/> Saved locally on this device</div>
 </main>;
}
