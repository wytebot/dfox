import {ArrowLeft,ChevronRight,Crown,FolderOpen,Headphones,HelpCircle,Menu,Mic2,ShieldCheck,Music2,RotateCcw,Save,Trash2,Upload,AudioLines} from 'lucide-react';
import type {ReactNode} from 'react';
import type {Studio} from '../useStudio';
import {IconButton} from '../components/ui';
import {PRESET_ART,tips,presetImage} from '../lib';
import {presets,EffectKey,EffectState} from '../audio';

function Bar({title,s}:{title:string;s:Studio}){
 return <header className="topbar"><IconButton label="Back" onClick={()=>s.setScreen('library')}><ArrowLeft/></IconButton><b className="bar-title">{title}</b><IconButton label="Open menu" onClick={()=>s.setMenu(true)}><Menu/></IconButton></header>;
}

export function Presets({s}:{s:Studio}){
 return <main className="page">
  <header className="topbar"><IconButton label="Back" onClick={()=>s.setScreen(s.project?'studio':'library')}><ArrowLeft/></IconButton><b className="bar-title">Vocal presets</b><IconButton label="Open menu" onClick={()=>s.setMenu(true)}><Menu/></IconButton></header>
  <section className="page-title col"><span className="eyebrow">Production starting points</span><h1>Find your sound</h1><p>{s.currentTrack&&s.currentTrack.kind!=='beat'?`Presets apply to “${s.currentTrack.name}”.`:'Presets apply to your voice. No recording needed: they set up an empty voice track you can try live.'}</p></section>
  <div className="preset-grid">{presets.map((p,i)=>
   <article className="preset-card" key={p.name} style={{backgroundImage:`linear-gradient(90deg,rgba(10,11,16,.94) 0%,rgba(10,11,16,.78) 55%,rgba(10,11,16,.35) 100%),url(${presetImage(p.name)}),url(/images/studio-${PRESET_ART[i%PRESET_ART.length]}.webp)`}}>
    <span className="chip">{p.genre}</span><b>{p.name}</b><small>{p.desc}</small>
    <div className="row gap-8">
     <button type="button" className="btn primary sm" onClick={()=>s.run('preset',()=>{const vt=s.ensureVoiceTrack();if(vt){s.applyPreset(p,vt);s.setScreen('fx')}else s.notify('Open a project first')})}>Apply <ChevronRight size={14}/></button>
     <button type="button" className="btn glass sm" onClick={()=>{if(!s.currentTrack){s.notify('Open a project and select a track first');return}s.resetTrackSettings(s.currentTrack.id);s.notify('Track returned to default settings')}}><RotateCcw size={13}/> Reset track</button>
    </div>
   </article>)}</div>
 </main>;
}

export function Beats({s}:{s:Studio}){
 return <main className="page"><Bar title="Beat library" s={s}/>
  <div className="empty"><div className="empty-icon"><Music2/></div><h2>Bring your own beat</h2>
   <p>Import a licensed instrumental from your device. Built-in beat packs can be added later with the right distribution rights.</p>
   <button type="button" className="btn primary lg" onClick={s.pickBeat}><Upload size={17}/> Import a beat</button></div></main>;
}

type Row={icon:ReactNode;label:string;onClick:()=>void};
function RowList({rows}:{rows:Row[]}){
 return <div className="list">{rows.map(r=><button type="button" key={r.label} onClick={r.onClick}><span className="list-icon">{r.icon}</span><span>{r.label}</span><ChevronRight size={16}/></button>)}</div>;
}

export function SettingsPage({s}:{s:Studio}){
 const info=(title:string,body:string)=>()=>s.setModal({kind:'info',title,body});
 return <main className="page"><Bar title="Settings" s={s}/>
  <p className="hint" style={{textAlign:"center",margin:"4px 0 8px"}}>Build {typeof __BUILD_ID__!=="undefined"?__BUILD_ID__:"dev"}</p>
  <RowList rows={[
   {icon:<Headphones/>,label:'Audio & latency',onClick:info('Audio & latency','Use wired headphones for the lowest monitoring delay. Android devices and Bluetooth routes differ in latency. Pick a supported input and close other apps that use the microphone.')},
   {icon:<span/>,label:`Haptic feedback: ${s.haptics?'On':'Off'}`,onClick:()=>s.toggleHaptics()},
   {icon:<span/>,label:'Calibrate mic timing',onClick:()=>void s.calibrateTiming()},
   {icon:<Crown/>,label:'DFox Pro',onClick:()=>s.setScreen('pro')},
   {icon:<FolderOpen/>,label:'Storage & backups',onClick:info('Storage & backups','Projects and recordings are stored locally. Keep free space for recording and exports, and export editable archives for manual backup.')},
   {icon:<HelpCircle/>,label:'Tutorials & help',onClick:()=>s.setScreen('help')},
   {icon:<span/>,label:'Privacy Policy',onClick:()=>s.showLegal('Privacy Policy')},
   {icon:<span/>,label:'Terms of Service',onClick:()=>s.showLegal('Terms of Service')},
   {icon:<span/>,label:'Licenses & Copyright',onClick:()=>s.showLegal('Licenses & Copyright')},
  ]}/></main>;
}

const TIP_TITLES:Record<string,string>={record:'Recording',beat:'Adding a beat',polish:'Vocal polish',choir:'Choir studio',export:'Exporting a mix',archive:'Project archives',preset:'Presets',monitor:'Input monitoring'};
export function Help({s}:{s:Studio}){
 return <main className="page"><Bar title="Help & tutorials" s={s}/>
  <RowList rows={Object.entries(tips).map(([k,v])=>({icon:<HelpCircle/>,label:TIP_TITLES[k]||k,onClick:()=>s.setModal({kind:'info',title:TIP_TITLES[k]||k,body:v})}))}/></main>;
}

export function ProjectSettings({s}:{s:Studio}){
 const p=s.project;if(!p)return null;
 const saved=p.savedSettings||[];
 return <main className="page">
  <header className="topbar"><IconButton label="Back to projects" onClick={()=>s.setScreen('library')}><ArrowLeft/></IconButton><b className="bar-title">{p.name}</b><IconButton label="Open menu" onClick={()=>s.setMenu(true)}><Menu/></IconButton></header>
  <section className="page-title col"><span className="eyebrow">Restore points</span><h1>Saved settings</h1><p>Every track’s mix and effects are saved automatically as you change them. Restoring replaces that track’s current mix and effects with the entry shown.</p></section>
  <div className="row gap-8 pad-x wrap">
   <button type="button" className="btn primary" onClick={()=>s.setScreen('studio')}><AudioLines size={16}/> Open studio</button>
   <button type="button" className="btn subtle" onClick={s.saveAllSettings}><Save size={16}/> Save all tracks</button>
   <button type="button" className="btn subtle" onClick={()=>s.renameProject(p)}>Rename</button>
  </div>
  <div className="list pad-top">{saved.map(item=>{
   const t=p.tracks.find(x=>x.id===item.trackId);
   const on=Object.values(item.effects as Record<EffectKey,EffectState>).filter(x=>x.enabled).length;
   return <div className="saved-card" key={item.id}>
    <div className="list-icon">{t?.kind==='beat'?<Music2/>:<Mic2/>}</div>
    <div className="saved-info"><b>{item.trackName}</b><small>{new Date(item.savedAt).toLocaleString()}</small><small>{on} effect{on===1?'':'s'} on · {Math.round(item.volume*100)}% volume</small></div>
    <button type="button" className="btn primary sm" onClick={()=>s.restoreTrackSettings(item)}>Restore</button>
    <IconButton label="Delete saved settings" onClick={()=>s.deleteSavedSettings(item.id)}><Trash2 size={16}/></IconButton>
   </div>})}
   {!saved.length&&<div className="empty slim"><div className="empty-icon"><Save/></div><h2>No saved settings yet</h2><p>Settings are saved automatically once a track exists.</p></div>}
  </div>
  {p.tracks.length>0&&<div className="list pad-top"><button type="button" onClick={s.resetAllTracks}><span className="list-icon"><RotateCcw/></span><span>Reset all tracks to default</span><ChevronRight size={16}/></button></div>}
 </main>;
}
