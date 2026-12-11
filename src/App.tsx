import {lazy,Suspense,useEffect} from 'react';
import {useStudio} from './useStudio';
import Library from './screens/Library';
import {SideMenu,SearchOverlay} from './components/Overlays';
import {Modal,Toast} from './components/ui';
import Intro from './screens/Intro';
import {useNativeFeatures} from './nativeFeatures';

// Only the library loads up front; every other screen is its own chunk, so a slow phone parses less before first paint.
const loadStudio=()=>import('./screens/Studio');
const loadFx=()=>import('./screens/FxPage');
const loadPages=()=>import('./screens/Pages');
const loadAccount=()=>import('./screens/Account');
const Studio=lazy(loadStudio);
const LegalReader=lazy(()=>import('./components/Legal'));
const FxPage=lazy(()=>loadFx().then(m=>({default:m.FxPage})));
const Beats=lazy(()=>loadPages().then(m=>({default:m.Beats})));
const SettingsPage=lazy(()=>loadPages().then(m=>({default:m.SettingsPage})));
const Help=lazy(()=>loadPages().then(m=>({default:m.Help})));
const ProjectSettings=lazy(()=>loadPages().then(m=>({default:m.ProjectSettings})));
const Preview=lazy(()=>loadAccount().then(m=>({default:m.Preview})));
const Pro=lazy(()=>loadAccount().then(m=>({default:m.Pro})));
const PaywallCard=lazy(()=>loadAccount().then(m=>({default:m.PaywallCard})));
/** Fetch the studio and FX chunks while the browser is idle, so opening a project never waits on the network. */
function prefetchScreens(){
 const run=()=>{void loadStudio().catch(()=>{});void loadFx().catch(()=>{})};
 const w=window as Window&{requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number};
 if(w.requestIdleCallback)w.requestIdleCallback(run,{timeout:4000});else window.setTimeout(run,2000);
}

export default function App(){
 const s=useStudio();
 useEffect(prefetchScreens,[]);
 useNativeFeatures(s);
 // screens that need an open project fall back to the library instead of rendering an empty shell
 const screen=(s.screen==='studio'||s.screen==='project-settings'||s.screen==='fx')&&!s.project?'library':s.screen;
 return <div className="app-shell">
  <Suspense fallback={<div className="screen-loading" role="status" aria-label="Loading"/>}>
  {screen==='library'?<Library s={s}/>
   :screen==='studio'?<Studio s={s}/>
   :screen==='project-settings'?<ProjectSettings s={s}/>
   :screen==='preview'?<Preview s={s}/>
   :screen==='fx'?<FxPage s={s}/>
   :screen==='pro'?<Pro s={s}/>
   :screen==='beats'?<Beats s={s}/>
   :screen==='settings'?<SettingsPage s={s}/>
   :<Help s={s}/>}
  </Suspense>
  {s.menu&&<SideMenu s={s}/>}
  {s.showSearch&&<SearchOverlay s={s}/>}
  {s.modal&&<Modal key={`${s.modal.kind}:${s.modal.title}`} modal={s.modal} onClose={()=>s.setModal(null)}/>}
  {s.paywall&&<Suspense fallback={null}><PaywallCard s={s}/></Suspense>}
  {s.legalDoc&&<Suspense fallback={null}><LegalReader s={s}/></Suspense>}
  {s.toast&&<Toast text={s.toast}/>}
  <Intro/>
  <input ref={s.beatRef} type="file" accept="audio/*" hidden onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value='';if(f)void s.importFile(f)}}/>
  <input ref={s.fileRef} type="file" accept="audio/*,.dfox" hidden onChange={e=>{const f=e.target.files?.[0];e.currentTarget.value='';s.onFilePicked(f)}}/>
 </div>;
}
