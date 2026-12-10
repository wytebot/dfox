import {AudioWaveform,Menu,MoreHorizontal,Music2,Plus,Search,ShieldCheck,Upload} from 'lucide-react';
import type {Studio} from '../useStudio';
import {IconButton,Waveform,StoredWaveform} from '../components/ui';
import {TRACK_COLORS,fmtDate} from '../lib';

export default function Library({s}:{s:Studio}){
 const q=s.query.trim().toLowerCase();
 const list=s.projects.filter(p=>p.name.toLowerCase().includes(q));
 return <main className="page library">
  <header className="topbar">
   <div className="brand"><div className="brand-mark"><AudioWaveform/></div><div><b>DFox</b><small>Vocal production studio</small></div></div>
   <div className="row gap-8">
    <IconButton label="Search DFox" onClick={()=>s.setShowSearch(true)}><Search/></IconButton>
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
  {s.projects.length>0&&<div className="searchbox"><Search size={16}/><input value={s.query} onChange={e=>s.setQuery(e.target.value)} placeholder="Search projects" aria-label="Search projects"/></div>}
  {!s.loaded?<div className="empty"><p>Loading your projects…</p></div>
  :s.projects.length===0?<div className="empty">
    <div className="empty-icon"><Music2/></div><h2>Your studio starts here</h2>
    <p>Create a project, record a vocal or bring in a beat. Everything stays on this device.</p>
    <button type="button" className="btn primary lg" onClick={s.newProject}><Plus size={18}/> Create first project</button>
   </div>
  :list.length===0?<div className="empty"><p>No projects match “{s.query}”.</p></div>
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
