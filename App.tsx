import {useStudio} from './useStudio';
import Library from './screens/Library';
import Studio, {FxPage} from './screens/Studio';
import {Presets,Beats,SettingsPage,Help,ProjectSettings} from './screens/Pages';
import {SideMenu,SearchOverlay,ExportProgress} from './components/Overlays';
import {Modal,Toast} from './components/ui';
import {Preview,Pro} from './screens/Account';
import Intro from './screens/Intro';
import {useNativeFeatures} from './nativeFeatures';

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
   :screen==='presets'?<Presets s={s}/>
   :screen==='beats'?<Beats s={s}/>
   :screen==='settings'?<SettingsPage s={s}/>
   :<Help s={s}/>}
  {s.menu&&<SideMenu s={s}/>}
  {s.showSearch&&<SearchOverlay s={s}/>}
  {s.modal&&<Modal key={`${s.modal.kind}:${s.modal.title}`} modal={s.modal} onClose={()=>s.setModal(null)}/>}
  {s.toast&&<Toast text={s.toast}/>}
  <ExportProgress s={s}/>
  <Intro/>
  <input ref={s.beatRef} type="file" accept="audio/*" hidden onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value='';if(f)void s.importFile(f)}}/>
  <input ref={s.fileRef} type="file" accept="audio/*,.dfox" hidden onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value='';s.onFilePicked(f)}}/>
 </div>;
}
