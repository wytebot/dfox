import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {watchUser,googleSignIn,googleSignOut,type DfoxUser} from './firebase';
import JSZip from 'jszip';
import {AudioStudio,Track,defaultEffects,presets,audioBufferToWav,EffectKey,EffectState} from './audio';
import {saveProjectLocal,loadProjectsLocal,deleteProjectLocal} from './storage';
import {Project,Screen,TrackSettings,TRACK_COLORS,tips,uid,safeName,downloadBlob,EFFECT_NAMES,CHOIR_SPEC,GENRE_EQ,GENRE_REVERB,GENRE_ECHO,GENRE_COMP} from './lib';

export type ModalState={
 kind:'info'|'tip'|'confirm'|'prompt'|'actions';title:string;body?:string;confirmLabel?:string;danger?:boolean;
 value?:string;placeholder?:string;onConfirm?:(value:string)=>void;items?:{label:string;danger?:boolean;disabled?:boolean;run:()=>void}[];
};
export type SearchItem={type:'Preset'|'Effect'|'Page';name:string;detail:string;run:()=>void};
type PresetDef=typeof presets[number];

function makeTrack(name:string,kind:Track['kind'],buffer:AudioBuffer,color:string,id=uid()):Track{
 return{id,name,kind,buffer,color,volume:1,pan:0,muted:false,solo:false,pitchSemitones:0,offsetMs:0,effects:defaultEffects(),createdAt:Date.now()};
}
const clone=<T,>(x:T):T=>JSON.parse(JSON.stringify(x));
function readSeenTips():string[]{try{const v=JSON.parse(localStorage.getItem('dfox-tips')||'[]');return Array.isArray(v)?v:[]}catch{return[]}}
let engineSingleton:AudioStudio|null=null;
const getEngine=()=>engineSingleton||(engineSingleton=new AudioStudio());

export const LEGAL:Record<string,{title:string;body:string}>={
 'Privacy Policy':{title:'Privacy Policy',body:'DFox processes audio locally in this build. The microphone is used only for recording and monitoring, and no audio is uploaded. Replace this placeholder with your final policy before release.'},
 'Terms of Service':{title:'Terms of Service',body:'Use only audio you own or are licensed to record, edit and distribute. Beat licensing remains your responsibility. Replace this placeholder with your final terms before release.'},
 'Licenses & Copyright':{title:'Licenses & Copyright',body:'Review dependency and bundled audio/image licences before commercial distribution and keep the required notices.'},
};

export function useStudio(){
 const engine=getEngine();
 const [user,setUser]=useState<DfoxUser|null>(null);
 const [authReady,setAuthReady]=useState(false);
 const [authBusy,setAuthBusy]=useState(false);
 const [isPro,setIsPro]=useState(false);
 const [previewUrl,setPreviewUrl]=useState<string|null>(null);
 const [previewBlob,setPreviewBlob]=useState<Blob|null>(null);
 const [projects,setProjects]=useState<Project[]>([]);
 const [project,setProject]=useState<Project|null>(null);
 const [screen,setScreen]=useState<Screen>('library');
 const [menu,setMenu]=useState(false);
 const [selected,setSelected]=useState<string|null>(null);
 const [mergeSelection,setMergeSelection]=useState<string[]>([]);
 const [trackClipboard,setTrackClipboard]=useState<Track|null>(null);
 const [recording,setRecording]=useState(false);
 const [playing,setPlaying]=useState(false);
 const [previewTrackId,setPreviewTrackId]=useState<string|null>(null);
 const [monitorOn,setMonitorOn]=useState(false);
 const [modal,setModal]=useState<ModalState|null>(null);
 const [toast,setToast]=useState('');
 const [query,setQuery]=useState('');
 const [effectTab,setEffectTab]=useState<EffectKey>('reverb');
 const [showTuneSettings,setShowTuneSettings]=useState(false);
 const [showEffects,setShowEffects]=useState(false);
 const [showChoir,setShowChoir]=useState(false);
 const [showSearch,setShowSearch]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null);
 const tracksRef=useRef<Track[]>([]);
 const toastTimer=useRef<number>();
 tracksRef.current=project?.tracks||[];

 const currentTrack=project?.tracks.find(t=>t.id===selected)||null;
 const musicalKey=project?.musicalKey||'C';
 const musicalScale=project?.musicalScale||'Major';

 const notify=useCallback((s:string)=>{setToast(s);window.clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setToast(''),2800)},[]);

 // Firebase identity is the only sign-in method. Premium is never inferred from local UI state.
 useEffect(()=>watchUser(u=>{setUser(u);setAuthReady(true)}),[]);
 const signInGoogle=async()=>{setAuthBusy(true);try{await googleSignIn();notify('Signed in with Google')}catch(e:any){notify(e?.message||'Google sign-in failed. Check Firebase provider and Android SHA-1/SHA-256 setup.')}finally{setAuthBusy(false)}};
 const signOutGoogle=async()=>{try{await googleSignOut();setIsPro(false)}catch{notify('Could not sign out')}};

 // ---------- persistence ----------
 useEffect(()=>{
  let live=true;const c=new AudioContext();
  loadProjectsLocal(c).then(p=>{if(live)setProjects(p)}).catch(()=>{}).finally(()=>{c.close();if(live)setLoaded(true)});
  return()=>{live=false};
 },[]);
 // keep the library list in sync with the open project (previously the list went stale until the next manual save)
 useEffect(()=>{
  if(!project)return;
  setProjects(old=>old.some(x=>x.id===project.id)?old.map(x=>x.id===project.id?project:x):[project,...old]);
 },[project]);
 useEffect(()=>{
  if(!project)return;
  const id=window.setTimeout(()=>{saveProjectLocal(project).catch(()=>notify('Could not save this project on the device'))},700);
  return()=>clearTimeout(id);
 },[project,notify]);

 const updateProject=useCallback((fn:(p:Project)=>Project)=>setProject(p=>p?{...fn(p),updated:Date.now()}:p),[]);
 const updateTrack=useCallback((id:string,fn:(t:Track)=>Track)=>updateProject(p=>({...p,tracks:p.tracks.map(t=>t.id===id?fn(t):t)})),[updateProject]);

 // ---------- playback sync ----------
 useEffect(()=>{engine.updateLive(project?.tracks||[])},[engine,project?.tracks]);
 const fxSig=useMemo(()=>project?JSON.stringify(project.tracks.map(t=>[t.id,t.effects,t.pitchSemitones,t.offsetMs])):'',[project?.tracks]);
 useEffect(()=>{
  // effect / pitch / nudge changes rebuild the graph and continue from the current position
  if(!engine.playing||engine.recording)return;
  const id=window.setTimeout(()=>{
   if(engine.playing&&!engine.recording){const active=previewTrackId?tracksRef.current.filter(t=>t.id===previewTrackId):tracksRef.current;engine.play(active,()=>{setPlaying(false);setPreviewTrackId(null)},engine.position()).then(ok=>{if(!ok){setPlaying(false);setPreviewTrackId(null)}})}
  },220);
  return()=>clearTimeout(id);
 },[engine,fxSig,previewTrackId]);
 useEffect(()=>{
  if(screen==='studio')return;
  if(engine.recording){engine.stopRecord();setRecording(false)}
  if(engine.playing){engine.stop();setPlaying(false)}
 },[engine,screen]);

 // ---------- helpers ----------
 const run=(key:string,action:()=>void)=>{
  const seen=readSeenTips();
  if(seen.includes(key)||!tips[key]){action();return}
  setModal({kind:'tip',title:'Quick guide',body:tips[key],confirmLabel:'Continue',onConfirm:()=>{try{localStorage.setItem('dfox-tips',JSON.stringify([...seen,key]))}catch{}action()}});
 };
 const showLegal=(name:string)=>{const l=LEGAL[name];if(l)setModal({kind:'info',title:l.title,body:l.body})};

 // ---------- projects ----------
 const newProject=()=>{
  const n=projects.reduce((m,p)=>{const r=/^Untitled session (\d+)$/.exec(p.name);return r?Math.max(m,Number(r[1])):m},0)+1;
  const p:Project={id:uid(),name:`Untitled session ${n}`,updated:Date.now(),tracks:[],savedSettings:[],musicalKey:'C',musicalScale:'Major'};
  setProject(p);setSelected(null);setScreen('studio');
 };
 const openProject=(p:Project)=>{setProject(p);setSelected(p.tracks[0]?.id||null);setScreen('project-settings')};
 const goLibrary=()=>{if(engine.recording){engine.stopRecord();setRecording(false)}engine.stop();setPlaying(false);setScreen('library')};
 const patchProject=(id:string,fn:(p:Project)=>Project)=>{
  if(project?.id===id){updateProject(fn);return}
  const old=projects.find(x=>x.id===id);if(!old)return;
  const np={...fn(old),updated:Date.now()};
  setProjects(l=>l.map(x=>x.id===id?np:x));saveProjectLocal(np).catch(()=>notify('Could not save this project on the device'));
 };
 const renameProject=(p:Project)=>setModal({kind:'prompt',title:'Rename project',value:p.name,placeholder:'Project name',confirmLabel:'Rename',onConfirm:v=>{const name=v.trim();if(name)patchProject(p.id,x=>({...x,name:name.slice(0,60)}))}});
 const deleteProject=(p:Project)=>setModal({kind:'confirm',title:'Delete project?',body:`“${p.name}” and all of its recordings will be removed from this device. This can’t be undone.`,confirmLabel:'Delete',danger:true,onConfirm:()=>{
  setProjects(old=>old.filter(x=>x.id!==p.id));
  if(project?.id===p.id){setProject(null);setSelected(null)}
  deleteProjectLocal(p.id).then(()=>notify('Project deleted')).catch(()=>notify('Could not delete the project'));
 }});
 const projectActions=(p:Project)=>setModal({kind:'actions',title:p.name,items:[
  {label:'Open studio',run:()=>{setProject(p);setSelected(p.tracks[0]?.id||null);setScreen('studio')}},
  {label:'Saved settings',run:()=>openProject(p)},
  {label:'Rename',run:()=>renameProject(p)},
  {label:'Export editable archive',run:()=>{void exportProject(p)}},
  {label:'Delete',danger:true,run:()=>deleteProject(p)},
 ]});

 // ---------- track settings snapshots ----------
 const snapshotOf=(projectId:string,t:Track):TrackSettings=>({id:`${projectId}:${t.id}`,trackId:t.id,trackName:t.name,savedAt:Date.now(),volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,pitchSemitones:t.pitchSemitones,offsetMs:t.offsetMs,effects:clone(t.effects)});
 const saveTrackSettings=(track:Track)=>{
  if(!project)return;const snap=snapshotOf(project.id,track);
  updateProject(p=>({...p,savedSettings:[...(p.savedSettings||[]).filter(x=>x.trackId!==track.id),snap]}));
  notify(`${track.name} settings saved`);
 };
 const saveAllSettings=()=>{
  if(!project||!project.tracks.length){notify('This project has no tracks yet');return}
  const snaps=project.tracks.map(t=>snapshotOf(project.id,t)),ids=new Set(snaps.map(s=>s.trackId));
  updateProject(p=>({...p,savedSettings:[...(p.savedSettings||[]).filter(x=>!ids.has(x.trackId)),...snaps]}));
  notify(`Saved settings for ${snaps.length} track${snaps.length===1?'':'s'}`);
 };
 const restoreTrackSettings=(s:TrackSettings)=>{
  if(!project?.tracks.some(t=>t.id===s.trackId)){notify('That track no longer exists. Save settings for its replacement first.');return}
  updateTrack(s.trackId,t=>({...t,volume:s.volume,pan:s.pan,muted:s.muted,solo:s.solo,pitchSemitones:s.pitchSemitones,offsetMs:s.offsetMs,effects:{...defaultEffects(),...clone(s.effects)}}));
  notify(`${s.trackName} settings restored`);
 };
 const deleteSavedSettings=(id:string)=>updateProject(p=>({...p,savedSettings:(p.savedSettings||[]).filter(x=>x.id!==id)}));
 const resetTrackSettings=(trackId:string)=>updateTrack(trackId,t=>({...t,volume:1,pan:0,muted:false,solo:false,pitchSemitones:0,offsetMs:0,effects:defaultEffects()}));
 const resetAllTracks=()=>{
  if(!project?.tracks.length)return;
  setModal({kind:'confirm',title:'Reset all tracks?',body:'Every track in this project returns to default volume, pan, nudge and effects. Saved settings are kept so you can restore them.',confirmLabel:'Reset',danger:true,onConfirm:()=>{project.tracks.forEach(t=>resetTrackSettings(t.id));notify('All tracks reset to defaults')}});
 };

 // ---------- recording & playback ----------
 const toggleRecord=async()=>{
  if(engine.recording||recording){engine.stopRecord();engine.stop();setRecording(false);setPlaying(false);setPreviewTrackId(null);return}
  if(!project)return;
  if(!selected&&project.tracks.length){notify('Tap a track lane first to record into it, or create a new empty project');return}
  const takeId=uid();
  setPreviewTrackId(null);
  const armedTrackId=selected;
  try{
   await engine.record(buffer=>{
    const target=tracksRef.current.find(x=>x.id===armedTrackId);
    if(target){
     const channels=Math.max(target.buffer.numberOfChannels,buffer.numberOfChannels),length=Math.max(target.buffer.length,buffer.length);
     const mixed=engine.ctx.createBuffer(channels,length,engine.ctx.sampleRate);
     for(let c=0;c<channels;c++){const out=mixed.getChannelData(c),a=target.buffer.getChannelData(Math.min(c,target.buffer.numberOfChannels-1)),b=buffer.getChannelData(Math.min(c,buffer.numberOfChannels-1));for(let i=0;i<length;i++)out[i]=Math.max(-1,Math.min(1,(a[i]||0)+(b[i]||0)));}
     updateProject(p=>({...p,tracks:p.tracks.map(x=>x.id===armedTrackId?{...x,buffer:mixed}:x)}));setSelected(armedTrackId);notify(`New recording layered into ${target.name}`);
    }else{
     const id=takeId;const n=tracksRef.current.filter(x=>x.kind==='vocal').length+1;
     updateProject(p=>({...p,tracks:[...p.tracks,makeTrack(`Vocal ${n}`,'vocal',buffer,TRACK_COLORS[p.tracks.length%TRACK_COLORS.length],id)]}));setSelected(id);notify('New vocal track recorded');
    }
   },()=>{setRecording(false);notify('Recording failed. Check microphone access and try again.')});
   setRecording(true);
   if(tracksRef.current.length){const ok=await engine.play(tracksRef.current,()=>setPlaying(false));setPlaying(ok)}
  }catch(e:any){
   setRecording(false);
   notify(e?.name==='NotAllowedError'?'Microphone permission is required to record. Check app permissions.':'Microphone unavailable on this device.');
  }
 };
 const togglePlay=async()=>{
  if(engine.recording)return;
  setPreviewTrackId(null);
  if(engine.playing){engine.stop();setPlaying(false);return}
  if(!project?.tracks.length){notify('Record a vocal or add a beat first');return}
  const ok=await engine.play(project.tracks,()=>setPlaying(false));
  setPlaying(ok);if(!ok)notify('Nothing to play. Unmute a track or clear solo.');
 };
 const toggleMonitor=async()=>{
  try{await engine.setMonitor(!monitorOn);setMonitorOn(v=>!v);notify(!monitorOn?'Input monitoring on. Use headphones to prevent feedback.':'Input monitoring off')}
  catch{notify('Microphone permission is required for monitoring')}
 };

 // ---------- importing / exporting ----------
 const importFile=async(file?:File)=>{
  if(!file)return;
  let target=project;
  try{
   const buffer=await engine.importAudio(file);
   const t=makeTrack(file.name.replace(/\.[^.]+$/,'').slice(0,40)||'Beat','beat',buffer,TRACK_COLORS[2]);
   if(!target){
    const p:Project={id:uid(),name:`Untitled session ${projects.length+1}`,updated:Date.now(),tracks:[t],savedSettings:[],musicalKey:'C',musicalScale:'Major'};
    setProject(p);
   }else updateProject(p=>({...p,tracks:[...p.tracks,t]}));
   setSelected(t.id);setScreen('studio');notify('Beat imported');
  }catch{notify('This audio file could not be opened. Try WAV, MP3 or M4A.')}
 };
 const pickBeat=()=>run('beat',()=>fileRef.current?.click());
 const PREMIUM_EFFECTS:EffectKey[]=['pitch','chorus','saturation','stereo','limiter'];
 const premiumUsage=project?.tracks.flatMap(t=>PREMIUM_EFFECTS.filter(k=>t.effects[k]?.enabled).map(k=>({track:t.name,effect:k})))||[];
 const previewMix=async()=>{
  if(!project?.tracks.length){notify('Nothing to preview yet');return}
  const solo=project.tracks.some(t=>t.solo),active=project.tracks.filter(t=>!t.muted&&(!solo||t.solo));
  if(!active.length){notify('All tracks are muted');return}
  try{
   notify('Rendering preview…');const rendered=await engine.renderMix(active);
   const blob=audioBufferToWav(rendered);const url=URL.createObjectURL(blob);
   setPreviewUrl(old=>{if(old)URL.revokeObjectURL(old);return url});setPreviewBlob(blob);setScreen('preview');notify('Preview is ready');
  }catch{notify('Preview rendering failed. Check available storage and try again.')}
 };
 const exportMix=async()=>{
  if(!previewBlob){notify('Create a preview before saving');return}
  if(premiumUsage.length&&!isPro){setScreen('pro');notify('Pro processing is active. Unlock Pro to export this mix.');return}
  downloadBlob(previewBlob,`${safeName(project?.name||'DFox mix')}.wav`);notify('WAV saved to your device');
 };
 const discardPreview=()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);setPreviewUrl(null);setPreviewBlob(null)};
 async function exportProject(p:Project|null=project){
  if(!p)return;
  try{
   const zip=new JSZip();
   const manifest={format:'DFoxProject',version:2,name:p.name,updated:p.updated,musicalKey:p.musicalKey||'C',musicalScale:p.musicalScale||'Major',savedSettings:p.savedSettings||[],tracks:p.tracks.map((t,i)=>({id:t.id,name:t.name,kind:t.kind,color:t.color,volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,pitchSemitones:t.pitchSemitones,offsetMs:t.offsetMs,effects:t.effects,audio:`audio/track-${i}.wav`}))};
   zip.file('project.json',JSON.stringify(manifest,null,2));
   p.tracks.forEach((t,i)=>zip.file(`audio/track-${i}.wav`,audioBufferToWav(t.buffer)));
   downloadBlob(await zip.generateAsync({type:'blob'}),`${safeName(p.name)}.dfox`);
   notify('Project archive exported');
  }catch{notify('Archive export failed')}
 }
 const importProject=async(file:File)=>{
  try{
   const zip=await JSZip.loadAsync(file);
   const m=JSON.parse(await zip.file('project.json')!.async('text'));
   if(m.format!=='DFoxProject'||!Array.isArray(m.tracks))throw new Error('Not a DFox archive');
   const tracks:Track[]=[];
   for(const [i,t] of (m.tracks as any[]).entries()){
    const f=zip.file(t.audio);if(!f)continue;
    const buffer=await engine.importAudio(await f.async('blob'));
    tracks.push({id:t.id||uid(),name:String(t.name||`Track ${i+1}`),kind:['vocal','beat','choir'].includes(t.kind)?t.kind:'vocal',color:t.color||TRACK_COLORS[i%TRACK_COLORS.length],buffer,volume:Number.isFinite(t.volume)?t.volume:1,pan:Number.isFinite(t.pan)?t.pan:0,muted:!!t.muted,solo:!!t.solo,pitchSemitones:t.pitchSemitones||0,offsetMs:t.offsetMs||0,effects:{...defaultEffects(),...(t.effects||{})},createdAt:Date.now()});
   }
   const p:Project={id:uid(),name:String(m.name||'Imported project'),updated:Date.now(),tracks,savedSettings:Array.isArray(m.savedSettings)?m.savedSettings:[],musicalKey:m.musicalKey||'C',musicalScale:m.musicalScale||'Major'};
   setProject(p);setSelected(tracks[0]?.id||null);setScreen('studio');notify('Project restored');
  }catch{notify('That DFox archive could not be restored')}
 };
 const onFilePicked=(f?:File)=>{if(!f)return;if(f.name.toLowerCase().endsWith('.dfox'))void importProject(f);else void importFile(f)};

 // ---------- editing ----------
 const setFx=(key:EffectKey,patch:Partial<EffectState>)=>{if(currentTrack)updateTrack(currentTrack.id,t=>({...t,effects:{...t.effects,[key]:{...t.effects[key],...patch}}}))};
 const removeTrack=(t:Track)=>setModal({kind:'confirm',title:'Remove track?',body:`“${t.name}” will be removed from this project.`,confirmLabel:'Remove',danger:true,onConfirm:()=>{
  updateProject(p=>({...p,tracks:p.tracks.filter(x=>x.id!==t.id),savedSettings:(p.savedSettings||[]).filter(x=>x.trackId!==t.id)}));
  if(selected===t.id)setSelected(null);
 }});
 const copyTrack=(t:Track)=>{setTrackClipboard({...t,id:uid(),effects:clone(t.effects)});notify(`${t.name} copied. Select a lane and choose Paste track.`)};
 const pasteTrack=(afterId?:string)=>{
  if(!trackClipboard||!project)return;
  const c:Track={...trackClipboard,id:uid(),name:`${trackClipboard.name} copy`,effects:clone(trackClipboard.effects),createdAt:Date.now()};
  updateProject(p=>{const at=afterId?p.tracks.findIndex(x=>x.id===afterId):-1;const arr=[...p.tracks];arr.splice(at>=0?at+1:arr.length,0,c);return{...p,tracks:arr}});setSelected(c.id);notify('Track pasted');
 };
 const moveTrack=(id:string,delta:number)=>updateProject(p=>{const a=[...p.tracks],i=a.findIndex(x=>x.id===id),j=Math.max(0,Math.min(a.length-1,i+delta));if(i<0||i===j)return p;const [v]=a.splice(i,1);a.splice(j,0,v);return{...p,tracks:a}});
 const reorderTrack=(sourceId:string,targetId:string)=>updateProject(p=>{const a=[...p.tracks],i=a.findIndex(x=>x.id===sourceId),j=a.findIndex(x=>x.id===targetId);if(i<0||j<0||i===j)return p;const [v]=a.splice(i,1);a.splice(j,0,v);return{...p,tracks:a}});
 const splitTrack=(t:Track)=>{
  const src=t.buffer,cut=Math.max(1,Math.min(src.length-1,Math.floor(src.length/2)));
  if(src.length<2){notify('This track is too short to split');return}
  const makePart=(from:number,to:number)=>{const b=engine.ctx.createBuffer(src.numberOfChannels,to-from,src.sampleRate);for(let c=0;c<src.numberOfChannels;c++)b.getChannelData(c).set(src.getChannelData(c).subarray(from,to));return b};
  const first:Track={...t,buffer:makePart(0,cut)};const second:Track={...t,id:uid(),name:`${t.name} (split 2)`,buffer:makePart(cut,src.length),offsetMs:(t.offsetMs||0)+(cut/src.sampleRate)*1000,createdAt:Date.now()};
  updateProject(p=>({...p,tracks:p.tracks.flatMap(x=>x.id===t.id?[first,second]:[x])}));setSelected(second.id);notify('Track split into two editable tracks');
 };
 const toggleMergeSelection=(t:Track)=>setMergeSelection(old=>old.includes(t.id)?old.filter(x=>x!==t.id):[...old,t.id]);
 const mergeSelectedTracks=async()=>{
  const chosen=(project?.tracks||[]).filter(t=>mergeSelection.includes(t.id));if(chosen.length<2){notify('Long-press tracks and select at least two for merging');return}
  try{
   notify('Rendering selected tracks into one…');
   const out=await engine.renderMix(chosen),base=chosen[0],flatEffects=defaultEffects();
   (Object.keys(flatEffects) as EffectKey[]).forEach(k=>{flatEffects[k]={...flatEffects[k],enabled:false}});
   const merged:Track={...base,id:uid(),name:`${base.name} + ${chosen.length-1} merged`,buffer:out,volume:1,pan:0,muted:false,solo:false,offsetMs:0,effects:flatEffects,createdAt:Date.now()};
   const ids=new Set(chosen.map(t=>t.id));updateProject(p=>({...p,tracks:[...p.tracks.filter(t=>!ids.has(t.id)),merged]}));setSelected(merged.id);setMergeSelection([]);notify(`${chosen.length} tracks merged with their current effects`);
  }catch(e:any){notify(e?.message||'Could not merge these tracks on this device')}
 };
 const trackActions=(t:Track)=>setModal({kind:'actions',title:t.name,items:[
  {label:'Volume & FX controls',run:()=>{setSelected(t.id);setShowEffects(true)}},
  {label:'Time shift',run:()=>{setSelected(t.id);setShowEffects(true);notify('Adjust Nudge (timing) in the track controls')}},
  {label:'Split track',run:()=>splitTrack(t)},
  {label:mergeSelection.includes(t.id)?'Remove from merge selection':'Select for merge',run:()=>{toggleMergeSelection(t);notify(mergeSelection.includes(t.id)?'Track removed from merge selection':'Track selected for merging')}},
  {label:`Merge selected (${mergeSelection.length})`,disabled:mergeSelection.length<2,run:mergeSelectedTracks},
  {label:'Copy track',run:()=>copyTrack(t)},
  ...(trackClipboard?[{label:'Paste copied track here',run:()=>pasteTrack(t.id)}]:[]),
  {label:'Move track up',disabled:!project||project.tracks.findIndex(x=>x.id===t.id)<=0,run:()=>moveTrack(t.id,-1)},
  {label:'Move track down',disabled:!project||project.tracks.findIndex(x=>x.id===t.id)>=((project?.tracks.length||1)-1),run:()=>moveTrack(t.id,1)},
  {label:'Rename',run:()=>setModal({kind:'prompt',title:'Rename track',value:t.name,confirmLabel:'Rename',onConfirm:v=>{const n=v.trim();if(n)updateTrack(t.id,x=>({...x,name:n.slice(0,40)}))}})},
  {label:'Duplicate',run:()=>{const c:Track={...t,id:uid(),name:`${t.name} copy`,effects:clone(t.effects),createdAt:Date.now()};updateProject(p=>({...p,tracks:[...p.tracks.slice(0,p.tracks.findIndex(x=>x.id===t.id)+1),c,...p.tracks.slice(p.tracks.findIndex(x=>x.id===t.id)+1)]}));setSelected(c.id)}},
  {label:'Save settings',run:()=>saveTrackSettings(t)},
  {label:'Delete track',danger:true,run:()=>removeTrack(t)},
 ]});
 const previewTrack=async(t:Track)=>{if(engine.playing){engine.stop();setPlaying(false);setPreviewTrackId(null)}else{setPreviewTrackId(t.id);const ok=await engine.play([t],()=>{setPlaying(false);setPreviewTrackId(null)});setPlaying(ok);if(!ok){setPreviewTrackId(null);notify('Track preview is muted or empty')}}};
 const setMusicalKey=(musicalKey:string)=>updateProject(p=>({...p,musicalKey}));
 const setMusicalScale=(musicalScale:Project['musicalScale'])=>updateProject(p=>({...p,musicalScale}));
 const applyPreset=(preset:PresetDef,track:Track|null=currentTrack)=>{
  if(!track)return;
  updateTrack(track.id,t=>{
   const effects={...t.effects},g=preset.genre;
   for(const [k,v] of Object.entries(preset.values) as [EffectKey,number][]){
    const prev=effects[k];
    const name=k==='eq'?(GENRE_EQ[g]??'Brightness'):k==='reverb'?(GENRE_REVERB[g]??'Small club'):k==='echo'?(GENRE_ECHO[g]??'Coin drop'):k==='compressor'?(GENRE_COMP[g]??'Vocal'):prev.preset;
    effects[k]={...prev,enabled:v>0,amount:v,mix:['reverb','echo','chorus','stereo','saturation'].includes(k)?Math.min(65,Math.max(12,v)):100,preset:name};
   }
   return{...t,effects};
  });
  notify(`${preset.name} applied to ${track.name}`);
 };
 const applyAudioEdit=(mode:'normalize'|'fade-in'|'fade-out')=>{
  if(!currentTrack){notify('Select a track first');return}
  const source=currentTrack.buffer;
  try{
   const copy=new AudioBuffer({length:source.length,numberOfChannels:source.numberOfChannels,sampleRate:source.sampleRate});
   let peak=0;
   if(mode==='normalize')for(let c=0;c<source.numberOfChannels;c++){const d=source.getChannelData(c);for(let i=0;i<d.length;i++)peak=Math.max(peak,Math.abs(d[i]))}
   const gain=mode==='normalize'&&peak>0?Math.min(4,.92/peak):1;
   const fadeSamples=Math.min(Math.floor(source.sampleRate*.45),Math.floor(source.length/2));
   for(let c=0;c<source.numberOfChannels;c++){
    const input=source.getChannelData(c),output=copy.getChannelData(c);output.set(input);
    if(mode==='normalize'){for(let i=0;i<output.length;i++)output[i]*=gain}
    else for(let i=0;i<fadeSamples;i++){const factor=i/Math.max(1,fadeSamples);const index=mode==='fade-in'?i:output.length-1-i;output[index]*=factor}
   }
   updateTrack(currentTrack.id,t=>({...t,buffer:copy}));
   notify(mode==='normalize'?'Track normalized':mode==='fade-in'?'Fade-in applied':'Fade-out applied');
  }catch{notify('Could not process this audio on the device')}
 };
 const autoPolish=()=>{
  if(!currentTrack||currentTrack.kind==='beat'){notify('Select a vocal track to use Polish');return}
  const data=currentTrack.buffer.getChannelData(0);let peak=0,sum=0,count=0;
  const stride=Math.max(1,Math.floor(data.length/120000));
  for(let i=0;i<data.length;i+=stride){const x=Math.abs(data[i]);if(x>peak)peak=x;sum+=x*x;count++}
  const rms=Math.sqrt(sum/Math.max(1,count));
  const comp=Math.max(25,Math.min(78,Math.round(38+(rms<.08?18:0)+(peak>.96?12:0))));
  updateTrack(currentTrack.id,t=>({...t,effects:{...t.effects,
   eq:{...t.effects.eq,enabled:true,preset:'Vocal clarity',amount:58,mix:100},
   compressor:{...t.effects.compressor,enabled:true,amount:comp,mix:100,preset:'Vocal'},
   gate:{...t.effects.gate,enabled:rms<.025,amount:28,mix:100,preset:'Gentle'},
   reverb:{...t.effects.reverb,enabled:true,amount:22,mix:14,preset:'Medium room'}}}));
  notify(`Polish applied · peak ${Math.round(peak*100)}% · level ${Math.round(rms*100)}%`);
 };
 const makeChoir=()=>{
  if(!currentTrack||currentTrack.kind==='beat'){notify('Select a vocal take first');setShowChoir(false);return}
  const src=currentTrack;
  const add=CHOIR_SPEC.map(([name,pitch,pan,vol],i)=>({...makeTrack(name,'choir',src.buffer,TRACK_COLORS[(i+1)%TRACK_COLORS.length]),pitchSemitones:pitch,pan,volume:vol,
   effects:{...defaultEffects(),reverb:{enabled:true,amount:38,mix:30,preset:'Large hall'},compressor:{enabled:true,amount:28,mix:100,preset:'Vocal'}}}));
  updateProject(p=>({...p,tracks:[...p.tracks,...add]}));setShowChoir(false);notify('Five choir layers added');
 };

 // ---------- search ----------
 const searchItems:SearchItem[]=[
  ...presets.map(p=>({type:'Preset' as const,name:p.name,detail:`${p.genre} · ${p.desc}`,run:()=>{
   if(currentTrack&&project){applyPreset(p);setScreen('studio');setShowEffects(true)}else{setScreen('presets');notify('Open a project and select a track to apply this preset')}}})),
  ...(Object.keys(EFFECT_NAMES) as EffectKey[]).map(k=>({type:'Effect' as const,name:EFFECT_NAMES[k],detail:'Open effect controls',run:()=>{
   if(!project){notify('Create or open a project first');return}setScreen('studio');setEffectTab(k);setShowEffects(true)}})),
  ...([['Project Library','library'],['Vocal Presets','presets'],['Beat Library','beats'],['Settings','settings'],['Help & Tutorials','help']] as [string,Screen][]).map(([n,s])=>({type:'Page' as const,name:n,detail:'Open page',run:()=>setScreen(s)})),
  ...Object.keys(LEGAL).map(n=>({type:'Page' as const,name:n,detail:'Legal',run:()=>showLegal(n)})),
 ];

 return{engine,user,authReady,authBusy,isPro,setIsPro,signInGoogle,signOutGoogle,previewUrl,previewBlob,premiumUsage,previewMix,exportMix,discardPreview,projects,project,screen,setScreen,menu,setMenu,selected,setSelected,recording,playing,monitorOn,modal,setModal,toast,query,setQuery,effectTab,setEffectTab,
  showEffects,setShowEffects,previewTrackId,showChoir,setShowChoir,showSearch,setShowSearch,showTuneSettings,setShowTuneSettings,musicalKey,musicalScale,setMusicalKey,setMusicalScale,loaded,fileRef,currentTrack,notify,run,showLegal,
  newProject,openProject,goLibrary,renameProject,deleteProject,projectActions,saveTrackSettings,saveAllSettings,restoreTrackSettings,deleteSavedSettings,resetTrackSettings,resetAllTracks,
  toggleRecord,togglePlay,toggleMonitor,importFile,pickBeat,exportProject,importProject,onFilePicked,setFx,updateTrack,updateProject,removeTrack,trackActions,previewTrack,mergeSelection,trackClipboard,pasteTrack,moveTrack,reorderTrack,applyPreset,autoPolish,applyAudioEdit,makeChoir,searchItems};
}
export type Studio=ReturnType<typeof useStudio>;
