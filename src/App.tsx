import {useStudio} from './useStudio';
import Library from './screens/Library';
import Studio from './screens/Studio';
import {FxPage} from './screens/FxPage';
import {Beats,SettingsPage,Help,ProjectSettings} from './screens/Pages';
import {SideMenu,SearchOverlay} from './components/Overlays';
import {Modal,Toast} from './components/ui';
import {Preview,Pro} from './screens/Account';
import Intro from './screens/Intro';
import {useNativeFeatures} from './nativeFeatures';
import {LoaderCircle} from 'lucide-react';

export default function App(){
 const s=useStudio();
 useNativeFeatures(s);
 // screens that need an open project fall back to the library instead of rendering an empty shell
 const screen=(s.screen==='studio'||s.screen==='project-settings'||s.screen==='fx')&&!s.project?'library':s.screen;
 return <div className="app-shell">
  {screen==='library'?<Library s={s}/>
   :screen==='studio'?<Studio s={s}/>
   :screen==='project-settings'?<ProjectSettings s={s}/>
   :screen==='preview'?<Preview s={s}/>
   :screen==='fx'?<FxPage s={s}/>
   :screen==='pro'?<Pro s={s}/>
   :screen==='beats'?<Beats s={s}/>
   :screen==='settings'?<SettingsPage s={s}/>
   :<Help s={s}/>}
  {s.menu&&<SideMenu s={s}/>}
  {s.showSearch&&<SearchOverlay s={s}/>}
  {s.modal&&<Modal key={`${s.modal.kind}:${s.modal.title}`} modal={s.modal} onClose={()=>s.setModal(null)}/>}
  {s.toast&&<Toast text={s.toast}/>}
  {(s.previewBusy||s.exportBusy||s.beatBusy)&&<div className="processing-overlay" role="status" aria-live="polite"><div className="processing-card"><LoaderCircle className="processing-spin" size={36}/><b>{s.beatBusy?'Processing beat...':'Please wait...'}</b><span>{s.beatBusy?'Getting your beat ready. Long files can take a few seconds.':s.previewBusy?`Processing audio... ${s.renderProgress}%`:'Preparing your download...'}</span>{s.previewBusy&&!s.beatBusy&&<div className="processing-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.renderProgress}><i style={{width:`${s.renderProgress}%`,animation:'none'}}/></div>}{s.previewBusy&&!s.beatBusy&&<button type="button" className="btn subtle" onClick={s.cancelRender}>Cancel</button>}</div></div>}
  <Intro/>
  <input ref={s.beatRef} type="file" accept="audio/*" hidden onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value='';if(f)void s.importFile(f)}}/>
  <input ref={s.fileRef} type="file" accept="audio/*,.dfox" hidden onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value='';s.onFilePicked(f)}}/>
 </div>;
}
