import {useState} from 'react';
import {AudioWaveform,Check,ChevronRight,Chrome,Crown,FolderOpen,HelpCircle,LogOut,Music2,Search,Settings,SlidersHorizontal,X} from 'lucide-react';
import type {Studio} from '../useStudio';
import {IconButton,useEscape} from './ui';
import type {Screen} from '../lib';
import {priceSummary,remainingLabel} from '../billing';

export function SideMenu({s}:{s:Studio}){
 const close=()=>s.setMenu(false);
 useEscape(close);
 const items:[Screen,string,typeof FolderOpen][]=[['library','Project Library',FolderOpen],['presets','Vocal Presets',SlidersHorizontal],['beats','Beat Library',Music2],['settings','Settings',Settings],['help','Help & Tutorials',HelpCircle]];
 return <div className="backdrop menu-backdrop" onClick={close}>
  <aside className="side-menu" role="dialog" aria-modal="true" aria-label="Menu" onClick={e=>e.stopPropagation()}>
   <div className="menu-head"><div className="brand-mark"><AudioWaveform/></div><b>DFox</b><IconButton label="Close menu" onClick={close}><X/></IconButton></div>
   {items.map(([id,name,Icon])=><button type="button" className="menu-item" key={id} onClick={()=>{s.setScreen(id);close()}}><Icon size={19}/><span>{name}</span><ChevronRight size={16}/></button>)}
   <div className="menu-divider"/>
   {['Privacy Policy','Terms of Service','Licenses & Copyright'].map(n=><button type="button" className="menu-item quiet" key={n} onClick={()=>{close();s.showLegal(n)}}><span>{n}</span></button>)}
   <div className="menu-spacer"/>
   <div className="menu-account">
    {s.user&&<div className="menu-user"><b>{s.user.displayName||'Signed in'}</b><span>{s.user.email}</span></div>}
    {s.user
     ?<button type="button" className="btn glass full" onClick={()=>{close();void s.signOutGoogle()}}><LogOut size={16}/> Sign out</button>
     :<button type="button" className="btn primary full" disabled={s.authBusy} onClick={()=>{void s.signInGoogle().then(close)}}><Chrome size={16}/> {s.authBusy?'Connecting…':'Sign in with Google'}</button>}
   </div>
   <div className="pro-card"><Crown size={18}/><b>DFox Pro</b><span>{s.isPro?`Active · ${remainingLabel(s.billing.msLeft)}`:priceSummary(s.billing.rate)}</span>
    <button type="button" className="btn primary sm" onClick={()=>{close();s.setScreen('pro')}}>Explore Pro</button></div>
  </aside>
 </div>;
}

export function SearchOverlay({s}:{s:Studio}){
 const [q,setQ]=useState('');
 const close=()=>s.setShowSearch(false);
 useEscape(close);
 const items=s.searchItems.filter(x=>`${x.name} ${x.detail} ${x.type}`.toLowerCase().includes(q.trim().toLowerCase()));
 return <div className="backdrop modal-backdrop top" onClick={close}>
  <div className="modal search-modal" role="dialog" aria-modal="true" aria-label="Search DFox" onClick={e=>e.stopPropagation()}>
   <div className="searchbox"><Search size={16}/><input autoFocus value={q} onChange={e=>setQ(e.target.value)} placeholder="Find effects, presets or pages" aria-label="Search DFox"/><IconButton label="Close search" onClick={close} className="plain"><X size={16}/></IconButton></div>
   <div className="search-results">
    {items.map(x=><button type="button" key={x.type+x.name} onClick={()=>{close();x.run()}}><span><small>{x.type}</small><b>{x.name}</b><em>{x.detail}</em></span><ChevronRight size={16}/></button>)}
    {!items.length&&<p className="hint">No matching effects, presets or pages.</p>}
   </div>
  </div>
 </div>;
}

/** Shown while Export renders, masters and encodes the mix. Opens the preview page automatically when finished. */
export function ExportProgress({s}:{s:Studio}){
 const j=s.exportJob;
 useEscape(s.cancelExport,!!j);
 if(!j)return null;
 const pct=Math.max(0,Math.min(100,Math.round(j.pct)));
 const mixDone=j.stage==='encode',allDone=pct>=100;
 const shown=j.effects.slice(0,8),extra=j.effects.length-shown.length;
 return <div className="backdrop export-backdrop" role="presentation">
  <section className="export-card" role="dialog" aria-modal="true" aria-live="polite" aria-label="Processing your track">
   <div className={`export-orb ${allDone?'done':''}`} aria-hidden="true">{allDone?<Check size={34}/>:<AudioWaveform size={34}/>}</div>
   <span className="eyebrow">EXPORTING</span>
   <h2>{allDone?'Your track is ready':'Processing your track'}</h2>
   <p>{allDone?'Opening the preview…':'Mixing every track and effect, then mastering to -14 LUFS. Keep the app open.'}</p>
   <div className="export-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Export progress"><i style={{width:`${pct}%`}}/></div>
   <div className="export-pct"><b>{pct}%</b><span>{j.format}</span></div>
   <ol className="export-steps">
    <li className={mixDone?'done':'active'}><span>{mixDone?<Check size={13}/>:null}</span>Mixing {j.trackCount} {j.trackCount===1?'track':'tracks'} &amp; mastering</li>
    <li className={allDone?'done':mixDone?'active':''}><span>{allDone?<Check size={13}/>:null}</span>Encoding {j.format}</li>
   </ol>
   {shown.length>0&&<div className="export-fx"><small>Effects applied</small><div>{shown.map(n=><em key={n}>{n}</em>)}{extra>0&&<em>+{extra} more</em>}</div></div>}
   {!allDone&&<button type="button" className="btn subtle full" onClick={s.cancelExport}>Cancel</button>}
  </section>
 </div>;
}
