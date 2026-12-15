import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {deleteAccount,watchUser,googleSignIn,googleSignOut,completeRedirectSignIn,isSignInCancelled,type DfoxUser} from './authLazy';
import {useBilling} from './billing';
// JSZip (~100 KB) is only needed for stem/project archives, so it loads on first use instead of at startup.
const loadZip=async()=>(await import('jszip')).default;
import {describeTake} from './voiceFeatures';
import {applyChain,chainFor,DEFAULT_CHAIN_ID} from './autoChain';
// Effects the user has changed by hand. Auto Balance never overwrites these.
const ALL_FX=Object.keys(defaultEffects()) as EffectKey[];
const addManual=(prev:EffectKey[]|undefined,keys:EffectKey[])=>[...new Set([...(prev??[]),...keys])];
const changedFx=(a:Record<EffectKey,EffectState>,b:Record<EffectKey,EffectState>)=>ALL_FX.filter(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));
import {normalizeAutomation,hasAutomation} from './automation';
import {encodeCompressed,m4aAvailable,CompressedFormat,CompressedKbps} from './compressedExport';
import type {FxCard} from './fxCards';
import {isHissGuard,isSmoothFx,perfTier} from './perf';
import {hissGuardBuffer,polishVocalBuffer,steadyVoiceBuffer,levelVoiceBuffer,RenderCancelled,analyseVoiceBuffer,autoDenoiseBuffer,matchedMicBuffer,RECORDING_DEFAULTS,syncDelayMs,blendBuffers,migrateEffects,AudioStudio,Track,AudioClip,defaultEffects,beatEffects,pitchShiftBuffer,retuneForStrength,RENDER_FX_KEYS,isEmptyTrack,presets,audioBufferToWavAsync,EffectKey,EffectState,harmonyVoiceBuffer,type HarmonyVoiceSpec,autoTuneBuffer,voiceOnsetSeconds,sliceFrom,trackSpan,fadeBuffer,denoiseBuffer,deEssBuffer,trackRate,trackClips,repairVoiceBufferAsync,cleanVoiceBufferAsync,limitBufferAsync,levelAndLimitBufferAsync,detectKeyAsync,measureBufferAsync,} from './audio';
import {saveProjectLocal,loadProjectsLocal,deleteProjectLocal,openStoredProject,clearAllLocalData} from './storage';
import {trimHistory} from './history';
import {MASTERING_PROFILES,type MasteringProfileId} from './masterBus';
import {LEGAL_INDEX,resolveLegal} from './legal/legalIndex';
import {haptic,setHapticsEnabled,hapticsEnabled} from './haptics';
import {asScale,errorMessage,errorName,finiteNumber,Project,Screen,TrackSettings,TRACK_COLORS,tips,uid,safeName,downloadBlob,EFFECT_NAMES,HARMONY_VOICES,MAX_HARMONY_VOICES,harmonyStackName,GENRE_EQ,GENRE_REVERB,GENRE_ECHO,GENRE_COMP,GENRE_SAT,GENRE_LIMIT,withSubFx,subFxDef,type SubFxKey} from './lib';

export type ModalState={
 kind:'info'|'tip'|'confirm'|'prompt'|'actions';title:string;body?:string;confirmLabel?:string;danger?:boolean;
 value?:string;placeholder?:string;onConfirm?:(value:string)=>void;items?:{label:string;danger?:boolean;disabled?:boolean;run:()=>void}[];
};
export type SearchItem={type:'Preset'|'Effect'|'Page';name:string;detail:string;run:()=>void};
type PresetDef=import('./audio').PresetDef;
/** Memory a harmony run may use for its rendered voices (mono 32-bit samples). Long takes get fewer voices instead of crashing a phone. */
const HARMONY_MEMORY_BYTES=200e6;

/** The effect settings a layer should carry when it is created or re-recorded from the one being monitored.
 * Deep copy, so editing the new layer never changes the layer it came from. */
function carryEffects(src?:Track|null):Partial<Track>{
 if(!src||src.kind==='beat')return {};
 const copy=<T>(v:T):T=>JSON.parse(JSON.stringify(v)) as T;
 return{effects:copy(src.effects),plugins:src.plugins?copy(src.plugins):undefined,voiceShift:src.voiceShift,fxCards:src.fxCards?copy(src.fxCards):undefined};
}
function makeTrack(name:string,kind:Track['kind'],buffer:AudioBuffer,color:string,id=uid()):Track{
 const effects=kind==='beat'?beatEffects():defaultEffects();
 let plugins:Track['plugins'];
 if(kind==='vocal'){
  plugins={mudCut:.65,presence:.60,air:.55};
  effects.pitch={...effects.pitch,enabled:true,strength:85,retuneSpeedMs:18,mix:100};
  effects.compressor={...effects.compressor,enabled:true,amount:50,preset:'Moderate'};
  effects.eq={...effects.eq,enabled:true,amount:52,preset:'Vocal clarity'};
  effects.reverb={...effects.reverb,enabled:true,amount:26,mix:16,preset:'Small club'};
  effects.echo={...effects.echo,enabled:false};
  effects.deesser={...effects.deesser,enabled:true,amount:52,preset:'Soft S control'};
  effects.limiter={...effects.limiter,enabled:true,amount:35,preset:'Transparent peak'};
 }
 return{id,name,kind,buffer,color,volume:kind==='vocal'?RECORDING_DEFAULTS.volume:1,pan:0,muted:false,solo:false,pitchSemitones:0,offsetMs:0,effects,plugins,createdAt:Date.now()};
}
const clone=<T,>(x:T):T=>JSON.parse(JSON.stringify(x));
const clampOpt=(v:unknown,lo:number,hi:number)=>{const n=finiteNumber(v);return n===undefined?undefined:Math.max(lo,Math.min(hi,n))};
/** Shape of project.json inside a .dfox archive (untrusted input: every field is optional and validated where used). */
type ArchiveClip={id?:string;audio?:string;offsetMs?:number;fadeInMs?:number;fadeOutMs?:number;volume?:number;pan?:number;pitchSemitones?:number;effects?:Partial<Record<EffectKey,EffectState>>};
type ArchiveTrack={id?:string;name?:string;kind?:string;color?:string;volume?:number;pan?:number;muted?:boolean;solo?:boolean;pitchSemitones?:number;voiceShift?:number;proTools?:string[];fxCards?:FxCard[];offsetMs?:number;trimDb?:number;sendReverb?:number;sendEcho?:number;plugins?:unknown;automation?:unknown;audio?:string;clips?:ArchiveClip[];effects?:Partial<Record<EffectKey,EffectState>>};
type ArchiveManifest={format?:string;name?:string;musicalKey?:string;musicalScale?:string;savedSettings?:TrackSettings[];lyricsSheets?:{id:string;name:string;content:string}[];selectedLyricsSheetId?:string;coverArt?:string;tracks?:ArchiveTrack[]};
function readSeenTips():string[]{try{const v=JSON.parse(localStorage.getItem('dfox-tips')||'[]');return Array.isArray(v)?v:[]}catch{return[]}}
let engineSingleton:AudioStudio|null=null;
const getEngine=()=>engineSingleton||(engineSingleton=new AudioStudio());

/** Imported plugin amounts: only known ids, finite numbers clamped to 0..1, zero amounts dropped. */
function cleanPlugins(raw:unknown):Track['plugins']{
 if(typeof raw!=='object'||raw===null)return undefined;
 const out:NonNullable<Track['plugins']>={};
 for(const id of ['mudCut','presence','air'] as const){const v=(raw as Record<string,unknown>)[id];if(typeof v==='number'&&Number.isFinite(v)&&v>0)out[id]=Math.min(1,v)}
 return Object.keys(out).length?out:undefined;
}

export const LEGAL:Record<string,{title:string}>=Object.fromEntries(LEGAL_INDEX.map(d=>[d.title,{title:d.title}]));

/** Default voice chain for a new take: Auto Tune at 60%, bass and punch, large hall reverb, a higher level. Shown as dock icons, adjustable there. */
const voiceDefaults=(t:Track):Partial<Track>=>({
 volume:1.2,
 effects:{...t.effects,
  pitch:{...t.effects.pitch,enabled:true,strength:60,retuneSpeedMs:retuneForStrength(60)},
  bass:{...t.effects.bass,enabled:true,preset:'Massive deep',amount:70,mix:100},
  transient:{...t.effects.transient,enabled:true,preset:'Punchy attack',amount:65,mix:100},
  reverb:{...t.effects.reverb,enabled:true,preset:'Large hall',amount:65,mix:30}},
 manualFx:['pitch','bass','transient','reverb'],
 fxCards:[
   {id:'tune',name:'Auto Tune',desc:'Tune to the key at 60% strength',kind:'tune',strength:60},
   {id:'bass-punch',name:'Bass & Punch',desc:'Heavy low end and tight attack',kind:'effect',strength:100,levels:{bass:70,transient:65},presets:{bass:'Massive deep',transient:'Punchy attack'}},
   {id:'reverb',name:'Large hall',desc:'Big hall, smooth and wide',kind:'effect',strength:100,mix:30,levels:{reverb:65},presets:{reverb:'Large hall'}},
 ]});

/** Auto Clean chain: loud, bassy, punchy and tuned. `live` keeps monitoring light (no transient shaper, EQ or reverb). */
const AUTO_CLEAN_STRENGTH=88;
const autoCleanFx=(fx:Track['effects'],live=false):Track['effects']=>({...fx,
 pitch:{...fx.pitch,enabled:true,strength:AUTO_CLEAN_STRENGTH,retuneSpeedMs:retuneForStrength(AUTO_CLEAN_STRENGTH)},
 compressor:{...fx.compressor,enabled:true,preset:'Heavy',amount:72,mix:100},
 highpass:{...fx.highpass,enabled:true,amount:38,mix:100},
 gate:{...fx.gate,enabled:true,preset:'Room noise',amount:22,mix:100},
 bass:{...fx.bass,enabled:true,preset:'Deep bass',amount:76,mix:100},
 deesser:{...fx.deesser,enabled:true,preset:'Strong S control',amount:72,mix:100},
 saturation:{...fx.saturation,enabled:true,preset:'Warm tape',amount:28,mix:24},
 limiter:{...fx.limiter,enabled:true,preset:'Transparent peak',amount:58,mix:100},
 ...(live?{}:{
  transient:{...fx.transient,enabled:true,preset:'Punchy attack',amount:72,mix:100},
  eq:{...fx.eq,enabled:true,preset:'Vocal clarity',amount:78,mix:100}})});
const AUTO_CLEAN_CARDS:FxCard[]=[
 {id:'tune',name:'Auto Tune',desc:`Tune to the key at ${AUTO_CLEAN_STRENGTH}% strength`,kind:'tune',strength:AUTO_CLEAN_STRENGTH},
 {id:'bass-punch',name:'Bass & Punch',desc:'Heavy low end and tight attack',kind:'effect',strength:100,levels:{bass:70,transient:65},presets:{bass:'Massive deep',transient:'Punchy attack'}}];

const OPEN_KEY='dfox.open-project';
export function useStudio(){
 const engine=getEngine();
 const [user,setUser]=useState<DfoxUser|null>(null);
 const [authReady,setAuthReady]=useState(false);
 const [authBusy,setAuthBusy]=useState(false);
 const [previewUrl,setPreviewUrl]=useState<string|null>(null);
 const [previewBlob,setPreviewBlob]=useState<Blob|null>(null);
 const [previewBuffer,setPreviewBuffer]=useState<AudioBuffer|null>(null);
 const [exportBitDepth,setExportBitDepth]=useState<16|24|32>(24);
 const [exportSampleRate,setExportSampleRate]=useState<44100|48000>(48000);
 const [exportFormat,setExportFormat]=useState<'wav'|CompressedFormat>('wav');
 const [exportKbps,setExportKbps]=useState<CompressedKbps>(256);
 const [exportBusy,setExportBusy]=useState(false);
 const [previewBusy,setPreviewBusy]=useState(false);
 const [renderProgress,setRenderProgress]=useState(0);const renderAbort=useRef<AbortController|null>(null);
 const startRenderTask=()=>{renderAbort.current?.abort();const c=new AbortController();renderAbort.current=c;setRenderProgress(0);return{signal:c.signal,onProgress:(f:number)=>{if(renderAbort.current===c)setRenderProgress(Math.round(f*100))}}};
 const cancelRender=()=>{renderAbort.current?.abort()};
 const [masteringProfile,setMasteringProfile]=useState<MasteringProfileId>('Studio Master');
 const [m4aOk,setM4aOk]=useState(false);
 useEffect(()=>{let live=true;void m4aAvailable().then(ok=>{if(live)setM4aOk(ok)});return()=>{live=false}},[]);
 const [stemBusy,setStemBusy]=useState(false);
 const [haptics,setHaptics]=useState(hapticsEnabled());
 const toggleHaptics=()=>{const on=!haptics;setHapticsEnabled(on);setHaptics(on);if(on)haptic.tap();notify(`Haptic feedback ${on?'on':'off'}`)};
 const [projects,setProjects]=useState<Project[]>([]);
 const [project,setProject]=useState<Project|null>(null);
 const [screen,setScreen]=useState<Screen>('library');
 const [menu,setMenu]=useState(false);
 const [selected,setSelected]=useState<string|null>(null);
 const [armedTrackId,setArmedTrackId]=useState<string|null>(null);
 const [mergeSelection,setMergeSelection]=useState<string[]>([]);
 const [trackClipboard,setTrackClipboard]=useState<Track|null>(null);
 const [clipClipboard,setClipClipboard]=useState<AudioClip|null>(null);
 const [recording,setRecording]=useState(false);
 const [savingTake,setSavingTake]=useState(false);
 const [playing,setPlaying]=useState(false);
 // Tell the service-worker updater (main.tsx) not to reload the page while a take, render or export is in progress.
  const [preparingCount,setPreparingCount]=useState(0);
 const [beatBusy,setBeatBusy]=useState(false);
 const [previewTrackId,setPreviewTrackId]=useState<string|null>(null);
 const [monitorOn,setMonitorOn]=useState(false);
 const [liveDb,setLiveDbState]=useState(0);
 const [modal,setModal]=useState<ModalState|null>(null);
 const [legalDoc,setLegalDoc]=useState<string|null>(null);
 const [toast,setToast]=useState('');
 const [query,setQuery]=useState('');
 const [effectTab,setEffectTab]=useState<EffectKey>('pitch');
 const [showTuneSettings,setShowTuneSettings]=useState(false);
 const [showEffects,setShowEffects]=useState(false);
 const [showChoir,setShowChoir]=useState(false);
 const [harmonyCount,setHarmonyCount]=useState(2);                          // harmony voices to ADD to the original take (1 = double, 2 = triple ...)
 const [harmonyMode,setHarmonyMode]=useState<'key'|'fixed'>('key');          // follow the song's key, or move every note by a fixed interval
 const [harmonyBusy,setHarmonyBusy]=useState<{done:number;total:number}|null>(null);
 const harmonyRun=useRef(false);
 const [showSearch,setShowSearch]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const fileRef=useRef<HTMLInputElement>(null);
 const beatRef=useRef<HTMLInputElement>(null);
 const tracksRef=useRef<Track[]>([]);
 const toastTimer=useRef<number>();
 tracksRef.current=project?.tracks||[];

 const currentTrack=project?.tracks.find(t=>t.id===selected)||null;
 const musicalKey=project?.musicalKey||'C';
 const musicalScale=project?.musicalScale||'Major';

 const notify=useCallback((s:string)=>{setToast(s);window.clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setToast(''),2800)},[]);

 // Firebase identity is the only sign-in method. Premium is never inferred from local UI state.
 useEffect(()=>watchUser(u=>{setUser(u);setAuthReady(true)}),[]);
 // Browser: finish a Google redirect when the page loads again.
 useEffect(()=>{let live=true;completeRedirectSignIn().then(u=>{if(live&&u)notify('Signed in with Google')}).catch(e=>{if(live&&!isSignInCancelled(e))notify(errorMessage(e,'Google sign-in failed. Check that this domain is authorized in Firebase.'))});return()=>{live=false}},[]);
 const signInGoogle=async()=>{setAuthBusy(true);try{const mode=await googleSignIn();if(mode==='native')notify('Signed in with Google');else return}catch(e){if(!isSignInCancelled(e))notify(errorMessage(e,'Google sign-in failed. Check Firebase provider and Android SHA-1/SHA-256 setup.'))}setAuthBusy(false)};
 const signOutGoogle=async()=>{try{await googleSignOut()}catch{notify('Could not sign out')}};
 const billing=useBilling(user,notify);
 const isPro=billing.isPro;
/** Pro tools stay open to everyone; the tool used is remembered on the track so the export card can list it. */
 const markPro=(trackId:string,what:string)=>updateTrack(trackId,t=>({...t,proTools:[...new Set([...(t.proTools||[]),what])]}));
 const [paywall,setPaywall]=useState(false);
 // The moment the server confirms Pro, the paywall has done its job.
 useEffect(()=>{if(isPro&&paywall)setPaywall(false)},[isPro,paywall]);

 // ---------- persistence ----------
 useEffect(()=>{
  let live=true;
  loadProjectsLocal().then(p=>{if(live)setProjects(p)}).catch(()=>{}).finally(()=>{if(live)setLoaded(true)});
  return()=>{live=false};
 },[]);
 // keep the library list in sync with the open project (previously the list went stale until the next manual save)
 useEffect(()=>{
  if(!project)return;
  setProjects(old=>old.some(x=>x.id===project.id)?old.map(x=>x.id===project.id?project:x):[project,...old]);
 },[project]);
 useEffect(()=>{
  if(!project||project===justOpened.current)return;   // just decoded from storage: nothing to write
  // Never encode/write audio while recording or playing: it competes with the audio thread and causes glitches.
  let id=0;
  const attempt=()=>{
   if(engine.recording||engine.playing){id=window.setTimeout(attempt,2500);return}
   saveProjectLocal(project).catch(()=>notify('Could not save this project on the device'));
  };
  id=window.setTimeout(attempt,700);
  return()=>clearTimeout(id);
 },[project,notify,engine]);

 const undoStack=useRef<Project[]>([]),redoStack=useRef<Project[]>([]);
 const justOpened=useRef<Project|null>(null);
 const projectsRef=useRef<Project[]>([]);projectsRef.current=projects;
 // Switching projects: drop the old undo history (it held that project's audio, and Undo could jump back into it),
 // then save the other open projects and let go of their decoded audio.
 useEffect(()=>{
  if(!project)return;
  undoStack.current=[];redoStack.current=[];
  for(const old of projectsRef.current){
   // Keep a project loaded while it still holds originals (before tune / polish) that exist only in memory.
   if(old.id===project.id||old.stored||old.tracks.some(t=>t.clips?.some(c=>c.dry||c.unpolished)))continue;
   saveProjectLocal(old).then(row=>{if(row)setProjects(l=>l.map(x=>x===old?{...old,tracks:[],stored:row}:x))}).catch(()=>notify('Could not save this project on the device'));
  }
 },[project?.id]);
 const updateProject=useCallback((fn:(p:Project)=>Project)=>setProject(p=>{if(!p)return p;const next={...fn(p),updated:Date.now()};undoStack.current=trimHistory([...undoStack.current,p],next);redoStack.current=[];return next}),[]);
 const undo=()=>setProject(p=>{const prev=undoStack.current.pop();if(!p||!prev)return p;redoStack.current.push(p);notify('Undo');return{...prev,finished:p.finished,mix:p.mix}});   // undo never changes finished / unfinished
 const redo=()=>setProject(p=>{const next=redoStack.current.pop();if(!p||!next)return p;undoStack.current.push(p);notify('Redo');return{...next,finished:p.finished,mix:p.mix}});
 const updateTrack=useCallback((id:string,fn:(t:Track)=>Track)=>updateProject(p=>({...p,tracks:p.tracks.map(t=>t.id===id?fn(t):t)})),[updateProject]);

 // ---------- auto-saved track settings ----------
 // Every track's mix + effects are written into the project's saved settings automatically (and persisted by the
 // project autosave above). They only change when the user changes them: a deliberate slider move, preset, Reset
 // or Restore. Uses setProject directly so it never pollutes undo/redo or bumps the project's "updated" time.
 const settingsSig=useMemo(()=>project?JSON.stringify(project.tracks.map(t=>[t.id,t.name,t.volume,t.pan,t.muted,t.solo,t.pitchSemitones,t.offsetMs,t.effects,t.trimDb,t.sendReverb,t.sendEcho,t.automation])):'',[project?.tracks]);
 useEffect(()=>{
  if(!project)return;
  const id=window.setTimeout(()=>{
   setProject(p=>{
    if(!p)return p;
    const saved=p.savedSettings||[];
    const stale=p.tracks.filter(t=>{
     const s=saved.find(x=>x.trackId===t.id);
     return !s||s.trackName!==t.name||s.volume!==t.volume||s.pan!==t.pan||s.muted!==t.muted||s.solo!==t.solo||s.pitchSemitones!==t.pitchSemitones||s.offsetMs!==t.offsetMs||(s.trimDb||0)!==(t.trimDb||0)||(s.sendReverb||0)!==(t.sendReverb||0)||(s.sendEcho||0)!==(t.sendEcho||0)||JSON.stringify(s.plugins||{})!==JSON.stringify(t.plugins||{})||JSON.stringify(s.effects)!==JSON.stringify(t.effects);
    });
    if(!stale.length)return p;
    const ids=new Set(stale.map(t=>t.id));
    return {...p,savedSettings:[...saved.filter(x=>!ids.has(x.trackId)),...stale.map(t=>snapshotOf(p.id,t))]};
   });
  },500);
  return()=>clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[settingsSig,project?.id]);

 // ---------- playback sync ----------
 // Native engine: keep effect-rendered stems warm so play/record can start natively the instant it is tapped.
 useEffect(()=>{
  if(!engine.native||!project)return;
  const id=window.setTimeout(()=>{if(!engine.recording)void engine.native!.prepare(tracksRef.current)},300);
  return()=>window.clearTimeout(id);
 },[engine,project?.tracks]);
 useEffect(()=>{engine.updateLive(project?.tracks||[])},[engine,project?.tracks]);
 // Auto Clean switch (off by default): declared before the monitor effect that depends on it.
 const [autoCleanOn,setAutoCleanState]=useState(()=>{try{return localStorage.getItem('dfox.auto-clean')==='1'}catch{return false}});
 const autoCleanRef=useRef(autoCleanOn);autoCleanRef.current=autoCleanOn;
 const setAutoCleanOn=(v:boolean)=>{setAutoCleanState(v);autoCleanRef.current=v;try{localStorage.setItem('dfox.auto-clean',v?'1':'0')}catch{}notify(v?'Auto Clean on: live monitor and new recordings are cleaned, tuned and made loud':'Auto Clean off')};
 const monitorFx=(e:Track['effects']|undefined)=>e&&autoCleanRef.current?autoCleanFx(e,true):e;
 /** Only the armed layer can be monitored. The selected layer is for editing and does not change what you hear. */
 const monitorTrack=project?.tracks.find(t=>t.id===armedTrackId&&t.kind!=='beat')||null;
 const monitorApplied=useRef<string|null>(null);
useEffect(()=>{
  if(!monitorOn){monitorApplied.current=null;return}
  if(!monitorTrack){monitorApplied.current=null;setMonitorOn(false);void engine.setMonitor(false);notify('Monitoring stopped: arm a layer to hear it');return}
  const apply=()=>{void engine.setMonitor(true,monitorFx(monitorTrack.effects),{key:musicalKey.replace('♯','#'),scale:musicalScale,shift:monitorTrack.voiceShift}).catch(()=>{})};
  // Dragging an effect fires many edits. Rebuild the chain once after the drag settles (120 ms), not on every move.
  // Switching to another armed layer, or turning monitoring on, applies at once.
  const sameLayer=monitorApplied.current===monitorTrack.id;
  monitorApplied.current=monitorTrack.id;
  const timer=window.setTimeout(apply,sameLayer?40:0);
  return()=>window.clearTimeout(timer);
},[engine,monitorOn,autoCleanOn,monitorTrack?.id,monitorTrack?.effects,monitorTrack?.voiceShift,musicalKey,musicalScale]);
 // App went to the background (the engine already stopped playback/recording): sync the transport UI and save right away,
 // because the autosave timer may never fire once Android freezes the WebView.
 const projectRef=useRef<Project|null>(null);projectRef.current=project;
 useEffect(()=>{engine.onNativeStatus=setPreparingCount;return()=>{engine.onNativeStatus=undefined}},[engine]);
 useEffect(()=>{
  const save=()=>{const p=projectRef.current;if(p)saveProjectLocal(p).catch(()=>{})};
  engine.onSave=save;
  engine.onBackground=()=>{setPlaying(false);setRecording(false);setPreviewTrackId(null);save()};
  return()=>{engine.onBackground=undefined;engine.onSave=undefined};
 },[engine]);
 // Effects whose Mix slider moves in place on the live graph (wet/dry gains), so a Mix drag never rebuilds anything.
 const LIVE_MIX=useMemo(()=>new Set(['highpass','gate','eq','bass','saturation','exciter','transient','bitcrusher','autopan','tremolo','flanger','phaser','stereo','lofitape','vinyl','autowah','spring','parallel','pitch','reverb','ringRobot','ringBell','ringTremor','sweepLow','sweepBand','sweepTide','voiceHigh','voiceBaby','voiceBehind']),[]);
 const stripMix=(fx:Track['effects'])=>{const o:Record<string,unknown>={};for(const k of Object.keys(fx)){const v=(fx as Record<string,any>)[k];o[k]=LIVE_MIX.has(k)&&v&&typeof v==='object'?{...v,mix:0,...(k==='reverb'?{amount:0}:{})}:v}return o};
 const fxSig=useMemo(()=>project?JSON.stringify(project.tracks.map(t=>[t.id,t.effects,t.pitchSemitones,t.offsetMs,t.trimDb,t.plugins])):'',[project?.tracks]);
 // Same without the controls that move in place (Mix, reverb Amount): a change here needs a graph rebuild, a change only in fxSig does not.
 const fxCoreSig=useMemo(()=>project?JSON.stringify(project.tracks.map(t=>[t.id,stripMix(t.effects),t.pitchSemitones,t.offsetMs,t.trimDb,t.plugins])):'',[project?.tracks]);
 // Structure: which effects are on, pitch and nudge. These restart the graph quickly.
 const structSig=useMemo(()=>project?JSON.stringify(project.tracks.map(t=>[t.id,t.pitchSemitones,t.offsetMs,Object.entries(t.plugins||{}).filter(([,v])=>typeof v==='number'&&v>0).map(([k])=>k),(t.sendReverb||0)>0,(t.sendEcho||0)>0,hasAutomation(t),(['pitch','compressor','eq','echo','reverb','bass','chorus','gate','deesser','saturation','limiter','stereo','highpass','flanger','phaser','tremolo','bitcrusher','autopan','ringRobot','ringBell','ringTremor','lofitape','vinyl','sweepLow','sweepBand','sweepTide','voiceHigh','voiceBaby','voiceBehind','exciter','transient','autowah','spring','parallel'] as EffectKey[]).filter(k=>t.effects[k]?.enabled)])):'',[project?.tracks]);
 const lastStruct=useRef(structSig);const lastFx=useRef(fxSig);const lastCore=useRef(fxCoreSig);
 const playActive=()=>previewTrackId?tracksRef.current.filter(t=>t.id===previewTrackId):tracksRef.current;
 const onPlayEnd=()=>{setPlaying(false);setPreviewTrackId(null)};
 useEffect(()=>{
  // Effect changes apply while the control moves. Mix / reverb Amount move in place on the live graph (updateLive): no rebuild at all.
  // Anything else hops onto the live Web Audio graph at once (no waiting for a native stem re-render) and rebuilds it seamlessly after a
  // short pause (longer on weak phones and in Smooth mode, so a burst of moves costs one rebuild, not many).
  // Native playback takes over again when the controls rest, except in Smooth mode: there the stable live graph keeps playing, so no stem
  // render and no switch-over can interrupt the audio.
  const structural=lastStruct.current!==structSig,changed=lastFx.current!==fxSig,core=lastCore.current!==fxCoreSig||structural;
  lastStruct.current=structSig;lastFx.current=fxSig;lastCore.current=fxCoreSig;
  if(!engine.playing||engine.recording||(!changed&&!structural))return;
  const weak=isSmoothFx()||perfTier()==='low';
  const id=window.setTimeout(()=>{
   if(!engine.playing||engine.recording)return;
   void (async()=>{
    const hopped=await engine.beginLiveEdit(playActive(),onPlayEnd,()=>{if(isSmoothFx())return;void engine.play(playActive(),onPlayEnd,engine.position(),false).then(ok=>{if(!ok)onPlayEnd()})});
    if(hopped||!core||!engine.playing||engine.recording||!engine.editHold)return;
    engine.play(playActive(),onPlayEnd,engine.position(),true).then(ok=>{if(!ok)onPlayEnd()});
   })();
  },core?(weak?220:60):0);
  return()=>clearTimeout(id);
 },[engine,fxSig,fxCoreSig,structSig,previewTrackId]);
 useEffect(()=>{
  if(screen==='studio')return;
  if(engine.recording){engine.stopRecord();setRecording(false)}
  if(engine.playing){engine.stop();setPlaying(false)}
 },[engine,screen]);

 // ---------- helpers ----------
 // First-use "Quick guide" popups were removed: buttons act on the first tap.
 const run=(_key:string,action:()=>void)=>{action()};
 const showLegal=(name:string)=>{const id=resolveLegal(name);if(id)setLegalDoc(id)};
 const closeLegal=()=>setLegalDoc(null);
 /** Wipes everything DFox stored on this device (projects, recordings, settings, cached Pro status). */
 const deleteLocalData=()=>setModal({kind:'confirm',title:'Delete all data on this device?',body:'Every project, recording, imported beat, setting and cached Pro status stored by DFox on this device will be erased. This cannot be undone. Export anything you want to keep first.',confirmLabel:'Delete everything',danger:true,onConfirm:()=>{void (async()=>{try{if(engine.recording)engine.stopRecord();if(engine.playing)engine.stop();await clearAllLocalData();notify('All DFox data on this device was deleted');window.setTimeout(()=>window.location.reload(),900)}catch{notify('Could not delete everything. Clear the app data in your device settings.')}})()}});
 /** Permanent account deletion (Play requires it in-app): server records, the sign-in, then local data. */
 const deleteAccountAndData=()=>{
  if(!user){setModal({kind:'info',title:'Sign in first',body:'To delete your DFox account, sign in with Google first (Menu > Sign in with Google). To erase only the data stored on this device, use "Delete data on this device".'});return}
  setModal({kind:'confirm',title:'Delete your account and data?',body:'This permanently deletes your DFox sign-in and the Pro entitlement linked to it, and erases the data stored on this device. Unused Pro time is not refunded. This cannot be undone.',confirmLabel:'Delete my account',danger:true,onConfirm:()=>{void (async()=>{
   setAuthBusy(true);
   try{await deleteAccount();await clearAllLocalData();notify('Your account and data were deleted');window.setTimeout(()=>window.location.reload(),900)}
   catch(e){notify(errorMessage(e,'Could not delete your account. Please try again, or email support.'))}
   finally{setAuthBusy(false)}
  })()}});
 };

 // ---------- projects ----------
 const newProject=()=>{
  const n=projects.reduce((m,p)=>{const r=/^Untitled session (\d+)$/.exec(p.name);return r?Math.max(m,Number(r[1])):m},0)+1;
  const p:Project={id:uid(),name:`Untitled session ${n}`,updated:Date.now(),tracks:[],savedSettings:[],musicalKey:'C',musicalScale:'Major'};
  setProject(p);setSelected(null);setScreen('studio');
 };
 const openSeq=useRef(0),screenRef=useRef(screen);screenRef.current=screen;
 const loadFailed=()=>notify('Could not load this project’s audio. Nothing was changed; close other apps and try again.');
 const openProject=async(p:Project,to:Screen='project-settings')=>{
  const seq=++openSeq.current,from=screenRef.current;
  let next=project?.id===p.id?project:p;
  if(next.stored){
   notify(`Opening ${p.name}…`);
   try{next=await openStoredProject(next,engine.ctx)}catch{loadFailed();return}
   if(seq!==openSeq.current||screenRef.current!==from)return;   // another project was tapped, or the user moved on
   justOpened.current=next;setToast('');
  }
  setProject(next);setSelected(next.tracks[0]?.id||null);setScreen(to);
 };
 // If Android kills the app while a project is open, offer it again on the next start. Going back to the library clears this.
 const [interrupted]=useState(()=>{try{return localStorage.getItem(OPEN_KEY)}catch{return null}});
 const offered=useRef(false),wasScreen=useRef(screen),projectId=project?.id;
 useEffect(()=>{
  const left=wasScreen.current!=='library'&&screen==='library';wasScreen.current=screen;
  try{
   if(left)localStorage.removeItem(OPEN_KEY);
   else if(projectId&&(screen==='studio'||screen==='fx'||screen==='project-settings'||screen==='preview'))localStorage.setItem(OPEN_KEY,projectId);
  }catch{}
 },[screen,projectId]);
 useEffect(()=>{
  if(!loaded||offered.current)return;offered.current=true;
  const p=projects.find(x=>x.id===interrupted);
  if(!p||screen!=='library'||project)return;
  try{localStorage.removeItem(OPEN_KEY)}catch{}
  setModal({kind:'confirm',title:'Continue your project?',body:`The app closed while “${p.name}” was open.`,confirmLabel:'Continue',onConfirm:()=>{void openProject(p,'studio')}});
 },[loaded]);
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
 const projectActions=(p:Project)=>setModal({kind:'actions',title:p.name,items:p.finished?[
  {label:'Download',run:()=>{void downloadMix(p)}},
  {label:'Rename',run:()=>renameProject(p)},
  {label:'Reopen in studio',run:()=>{void openProject(p,'studio')}},
  {label:'Delete',danger:true,run:()=>deleteProject(p)},
 ]:[
  {label:'Open studio',run:()=>{void openProject(p,'studio')}},
  {label:'Saved settings',run:()=>{void openProject(p)}},
  {label:'Rename',run:()=>renameProject(p)},
  {label:'Export editable archive',run:()=>{void exportProject(p)}},
  ...(project?.id===p.id?[{label:'Export stems (ZIP)',run:()=>{void exportStems()}}]:[]),
  {label:'Delete',danger:true,run:()=>deleteProject(p)},
 ]});

 // ---------- track settings snapshots ----------
 const snapshotOf=(projectId:string,t:Track):TrackSettings=>({id:`${projectId}:${t.id}`,trackId:t.id,trackName:t.name,savedAt:Date.now(),volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,pitchSemitones:t.pitchSemitones,offsetMs:t.offsetMs,trimDb:t.trimDb,sendReverb:t.sendReverb,sendEcho:t.sendEcho,plugins:t.plugins?{...t.plugins}:undefined,effects:clone(t.effects)});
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
  updateTrack(s.trackId,t=>({...t,volume:s.volume,pan:s.pan,muted:s.muted,solo:s.solo,pitchSemitones:s.pitchSemitones,offsetMs:s.offsetMs,trimDb:s.trimDb,sendReverb:s.sendReverb,sendEcho:s.sendEcho,plugins:s.plugins?{...s.plugins}:undefined,effects:{...defaultEffects(),...migrateEffects(clone(s.effects))}}));
  notify(`${s.trackName} settings restored`);
 };
 const deleteSavedSettings=(id:string)=>updateProject(p=>({...p,savedSettings:(p.savedSettings||[]).filter(x=>x.id!==id)}));
 const resetTrackSettings=(trackId:string)=>updateTrack(trackId,t=>({...t,volume:1,pan:0,muted:false,solo:false,pitchSemitones:0,offsetMs:0,trimDb:undefined,sendReverb:undefined,sendEcho:undefined,plugins:undefined,automation:undefined,fxPresets:undefined,fxBase:undefined,effects:t.kind==='beat'?beatEffects():defaultEffects()}));
 const resetAllTracks=()=>{
  if(!project?.tracks.length)return;
  setModal({kind:'confirm',title:'Reset all tracks?',body:'Every track in this project returns to default volume, pan, nudge and effects. Saved settings are kept so you can restore them.',confirmLabel:'Reset',danger:true,onConfirm:()=>{project.tracks.forEach(t=>resetTrackSettings(t.id));notify('All tracks reset to defaults')}});
 };

 // ---------- recording & playback ----------
 const recAbort=useRef(false);
 const toggleRecord=async()=>{
  haptic.press();
  if(engine.recording||recording){recAbort.current=true;if(engine.recording||recording){engine.savingTake=true;setSavingTake(true)}engine.stopRecord();engine.stop();setRecording(false);setPlaying(false);setPreviewTrackId(null);return}
  if(!project)return;
  recAbort.current=false;setRecording(true);
  const takeId=uid();
  const recFrom=engine.headSec>.05?engine.headSec:0;engine.recordFrom=recFrom;
  let playStartCtx:number|undefined;
  setPreviewTrackId(null);
  // An armed layer that already has a take is being replaced, so it must not play back (and bleed into the mic) while recording.
  const backing=tracksRef.current.filter(t=>!(t.id===armedTrackId&&t.kind!=='beat'&&!isEmptyTrack(t))).map(t=>({...t,solo:false}));
  try{
   // Resolve microphone permission before starting the backing clock, so a first-run permission prompt cannot consume the beat.
   await engine.requestMic();
   if(recAbort.current)return;
   // Start the backing session first so the beat is already audible when the mic take begins.
   // Load the recorder worklet now so the mic starts the instant the beat does (no late start, no drift).
   await engine.prepareRecorder();
   if(backing.length){
    const ok=await engine.play(backing,()=>setPlaying(false),recFrom);setPlaying(ok);playStartCtx=ok?engine.startAt:undefined;
    if(!ok)notify('Beat not playing: unmute your beat track (and clear solo) to hear it while recording.');
    else if(engine.ctx.state!=='running'){await engine.ctx.resume().catch(()=>{})}
    if(recAbort.current){engine.stop();setPlaying(false);return}
   }
   engine.onClip=()=>{haptic.warning();notify('Mic is clipping: move back from the mic or lower your input volume')};
   engine.onMonitorFallback=(m)=>notify(m);
   await engine.record(async rawBuffer=>{
    try{
     // No automatic clean-up, levelling, limiting or tone shaping: the take lands exactly as recorded and the user adds effects by hand.
     // Native takes skip the Web Audio input chain, so they get the same hiss guard offline (web takes already had it while recording).
     const repaired=engine.nativeTakeStart!==undefined&&isHissGuard()?await hissGuardBuffer(rawBuffer):rawBuffer;
     const levelAndLimit=(buf:AudioBuffer)=>buf;
     // PHASE 1 (fast): the take lands on the timeline straight away from the repaired, levelled recording.
     // Timeline position from the capture clock: sample 0 of the mic arrived at lastCaptureStartCtx,
     // which is the sound's playback time plus the phone's round-trip delay. Falls back to the playhead if timing is unavailable.
     const quick=levelAndLimit(repaired);
     const timing=engine.nativeTakeStart!==undefined?engine.nativeTakeStart:engine.lastCaptureStartCtx!==undefined&&playStartCtx!==undefined?engine.lastCaptureStartCtx-engine.roundTripSec()-playStartCtx:recFrom;
     const preTrim=timing<0&&-timing<quick.duration-.05?-timing:0;
     const alignedQ=preTrim>0?sliceFrom(engine.ctx,quick,preTrim):quick;
     const takeStart=Math.max(0,timing);
     // Recording from the playhead keeps that exact position; only a take from the very start is pulled up to the beat (short natural lead-in kept).
     const cutAt=recFrom>0?0:Math.max(0,voiceOnsetSeconds(alignedQ)-.25);
     const safeQ=cutAt>.3?sliceFrom(engine.ctx,alignedQ,cutAt):alignedQ;
     const target=armedTrackId?tracksRef.current.find(x=>x.id===armedTrackId&&x.kind!=='beat'):undefined;
     const clipId=uid(),offMs=(takeStart+cutAt)*1000;
     let trackId:string;
     if(target){
      trackId=target.id;
      const replacing=!isEmptyTrack(target);
      // Replacing a take: its timeline automation, Pro-tool marks and Auto Clean bookkeeping described the old audio, so they go.
      // Layer settings (effects, presets, FX cards, volume, pan, mute, sends, input trim) stay.
      tuneRun.current++;   // cancels a tune re-bake still running on the old take
      updateTrack(target.id,t=>({...t,buffer:safeQ,clips:[{id:clipId,buffer:safeQ,offsetMs:offMs,dry:safeQ}],offsetMs:offMs,...(replacing?{automation:undefined,proTools:undefined,manualFx:undefined}:{})}));
      setSelected(target.id);
     }else{
      trackId=takeId;
      const n=tracksRef.current.filter(x=>x.kind==='vocal').length+1;
      const vocal=makeTrack(`Voice ${n}`,'vocal',safeQ,TRACK_COLORS[(n-1)%TRACK_COLORS.length],takeId);
      vocal.clips=[{id:clipId,buffer:safeQ,offsetMs:offMs,dry:safeQ}];vocal.offsetMs=offMs;
      updateProject(p=>({...p,tracks:[vocal,...p.tracks]}));
      setSelected(takeId);
     }
     setArmedTrackId(null);
     engine.savingTake=false;setSavingTake(false);
     notify('Voice added');
     if(autoCleanRef.current)whenIdleThen(()=>void autoCleanTake(trackId));
    }catch(e){engine.savingTake=false;setSavingTake(false);notify('The recording could not be added. Try again.')}
   },()=>{engine.savingTake=false;setSavingTake(false);setRecording(false);engine.stop();setPlaying(false);notify('Recording failed. Check microphone access and try again.')});
   if(recAbort.current){engine.stopRecord();engine.stop();setPlaying(false)}
  }catch(e){
   engine.stop();setPlaying(false);setRecording(false);
   notify(errorName(e)==='NotAllowedError'?'Microphone permission is required to record. Check app permissions.':'Microphone unavailable on this device.');
  }
 };
 const addVoiceTrack=()=>{
  if(!project){notify('Create a project or add a beat first');return}
  const empty=project.tracks.find(t=>isEmptyTrack(t));
  if(empty){setSelected(empty.id);setArmedTrackId(empty.id);notify(`${empty.name} is ready · press record`);return}
  const n=project.tracks.filter(t=>t.kind==='vocal').length+1;
  const t=makeTrack(`Voice ${n}`,'vocal',engine.ctx.createBuffer(1,1,engine.ctx.sampleRate),TRACK_COLORS[(n-1)%TRACK_COLORS.length]);
  updateProject(p=>({...p,tracks:[t,...p.tracks]}));setSelected(t.id);setArmedTrackId(t.id);notify(`Voice ${n} added · press record to sing on it`);
 };
 const addLayer=()=>{
  if(!project){notify('Create a project or add a beat first');return}
  const n=project.tracks.filter(t=>t.kind==='vocal').length+1;
  // The new layer starts with the effects of the layer being monitored, so they do not reset. It can then be changed on its own.
  const t={...makeTrack(`Layer ${n}`,'vocal',engine.ctx.createBuffer(1,1,engine.ctx.sampleRate),TRACK_COLORS[(n-1)%TRACK_COLORS.length]),...carryEffects(monitorTrack||(currentTrack&&currentTrack.kind!=='beat'?currentTrack:null))};
  updateProject(p=>({...p,tracks:[t,...p.tracks]}));setSelected(t.id);setArmedTrackId(t.id);notify(`Layer ${n} added · press record to sing on it`);
 };
 /** Tap a layer's label: arm it so the next recording goes into it (replacing what it holds). Tap again to disarm. */
/** Effects live on a track, so trying them before recording needs one. Returns the voice track to work on: the selected
  * vocal/choir, else the armed one, else an empty one, else a fresh empty armed "Voice n" (the take lands in it later with the effects kept). */
 const ensureVoiceTrack=(onlyArmed=false):Track|null=>{
  if(!project)return null;
  if(!onlyArmed&&currentTrack&&currentTrack.kind!=='beat')return currentTrack;
  const armed=project.tracks.find(t=>t.id===armedTrackId&&t.kind!=='beat');
  if(armed){setSelected(armed.id);return armed}
  const empty=project.tracks.find(t=>t.kind==='vocal'&&isEmptyTrack(t));
  if(empty){setSelected(empty.id);setArmedTrackId(empty.id);return empty}
  const n=project.tracks.filter(t=>t.kind==='vocal').length+1;
  const t=makeTrack(`Voice ${n}`,'vocal',engine.ctx.createBuffer(1,1,engine.ctx.sampleRate),TRACK_COLORS[(n-1)%TRACK_COLORS.length]);
  updateProject(p=>({...p,tracks:[t,...p.tracks]}));setSelected(t.id);setArmedTrackId(t.id);
  return t;
 };
 const armTrack=(t:Track)=>{
  if(recording||engine.recording)return;
  if(t.kind==='beat'){setSelected(t.id);return}
  setSelected(t.id);haptic.tap();
  if(armedTrackId===t.id){setArmedTrackId(null);notify(`${t.name} disarmed`);return}
  setArmedTrackId(t.id);
  notify(isEmptyTrack(t)?`${t.name} armed · press record to sing on it`:`${t.name} armed · recording will replace its current take`);
 };
 const simpTold=useRef(false);
 const tellIfSimplified=()=>{if(engine.simplified&&!simpTold.current){simpTold.current=true;notify('Lots of layers and effects: some extras are skipped during playback so it stays smooth. Export keeps everything.')}};
 const togglePlay=async()=>{
  if(engine.recording)return;
  haptic.tap();
  setPreviewTrackId(null);
  if(engine.playing){engine.stop();setPlaying(false);return}
  if(!project?.tracks.length){notify('Record a vocal or add a beat first');return}
  const from=engine.headSec>=Math.max(0,...project.tracks.map(t=>trackSpan(t).end))-.05?0:engine.headSec;
  setPlaying(true);
  const ok=await engine.play(project.tracks,()=>setPlaying(false),from);
  setPlaying(ok);if(!ok)notify('Nothing to play. Unmute a track or clear solo.');else tellIfSimplified();
 };
 const playFromStart=async()=>{
  if(engine.recording)return;
  setPreviewTrackId(null);
  if(!project?.tracks.length){notify('Record a vocal or add a beat first');return}
  if(engine.playing)engine.stop();
  engine.headSec=0;setPlaying(true);
  const ok=await engine.play(project.tracks,()=>setPlaying(false),0);
  setPlaying(ok);if(!ok)notify('Nothing to play. Unmute a track or clear solo.');else tellIfSimplified();
 };
 const autoRun=useRef(false);
 // One tap: key-detect the instrumental, correct pitch, set tone, then balance the vocal against the beat(s).
 const autoBalance=async()=>{
  if(!project||autoRun.current)return;
  if(engine.recording||engine.playing){notify('Pause first, then tap Auto Balance');return}
  const live=(t:Track)=>!isEmptyTrack(t);
  const vox=project.tracks.filter(t=>t.kind==='vocal'&&live(t)),choirs=project.tracks.filter(t=>t.kind==='choir'&&live(t)),beats=project.tracks.filter(t=>t.kind==='beat'&&live(t));
  if(!vox.length&&!choirs.length){notify('Record a vocal first');return}
  autoRun.current=true;notify('Auto balancing…');
  try{
   let key=musicalKey,scale=musicalScale as string;
   if(beats.length){try{const k=await detectKeyAsync(beats.reduce((a,b)=>b.buffer.length>a.buffer.length?b:a).buffer);key=k.key;scale=k.scale}catch{}}
   const TARGET=.13,patches=new Map<string,Partial<Track>>();
   const chain=chainFor(DEFAULT_CHAIN_ID),VOX_TARGET=TARGET*Math.pow(10,chain.vocalGainDb/20);   // vocals get the chain's extra gain; beats and choirs keep TARGET
   for(const t of vox){
    const clips:AudioClip[]=[];let lv=0,bright=0,n=0;
    for(const c of trackClips(t)){
     let original=c.dry;
     if(!original){try{original=fadeBuffer(engine.ctx,await cleanVoiceBufferAsync(engine.ctx,await autoDenoiseBuffer(engine.ctx,c.buffer)),.008,.04)}catch{original=c.buffer}}
     // Shake out first (pitch + fast loudness wobble; clips Auto Clean already steadied are skipped), then tune the steadied take.
     let toTune=original;if(!c.cleaned){try{toTune=await steadyVoiceBuffer(engine.ctx,original,80)}catch{toTune=original}}
     const tuneWet=await autoTuneBuffer(engine.ctx,toTune,key.replace('♯','#'),scale,chain.strength,chain.retuneMs);
     // Non-destructive like recording: tune + blend + peak-safe only. Vocal polish stays behind the Vocal Polish button (which keeps its Undo).
     // Leveler: every word and phrase is brought toward one loudness (before the compressor and limiter see it).
     let leveled=blendBuffers(engine.ctx,original,tuneWet,chain.tuneMix);try{leveled=await levelVoiceBuffer(engine.ctx,leveled,chain.levelAmount)}catch{}
     const tuned=await limitBufferAsync(engine.ctx,leveled,.89),m=await measureBufferAsync(tuned);
     clips.push({...c,buffer:tuned,dry:original,polish:undefined,polishLevel:undefined,unpolished:undefined});lv+=m.level;bright+=m.brightness;n++;
    }
    lv/=Math.max(1,n);bright/=Math.max(1,n);
    const fx=clone(t.effects);
    const manual=t.manualFx??[],auto=(k:EffectKey)=>!manual.includes(k);
    if(auto('gate'))fx.gate={...fx.gate,enabled:true};
    if(auto('limiter'))fx.limiter={...fx.limiter,enabled:true};
    if(auto('pitch'))fx.pitch={...fx.pitch,strength:chain.strength,retuneSpeedMs:chain.retuneMs};
    // The chain fills in every effect the user has not changed by hand. EQ bands and de-esser settings are fixed values, so no brightness nudge.
    const fxFinal=applyChain(fx,chain,manual);
    patches.set(t.id,{buffer:clips[0].buffer,clips,offsetMs:clips[0].offsetMs,fxPresets:undefined,fxBase:undefined,effects:fxFinal,volume:lv>0?Math.max(.6,Math.min(32,VOX_TARGET/lv)):t.volume,pan:0,muted:false});
   }
   for(const [i,t] of choirs.entries()){
    let lsum=0;for(const c of trackClips(t))lsum+=(await measureBufferAsync(c.buffer)).level;const lc=lsum/Math.max(1,trackClips(t).length);
    patches.set(t.id,{volume:lc>0?Math.max(.3,Math.min(32,TARGET*.5/lc)):t.volume,pan:i%2?.25:-.25});
   }
   const bs=Math.sqrt(beats.length||1);
   for(const t of beats){const lb=(await measureBufferAsync(t.buffer)).level;patches.set(t.id,{volume:lb>0?Math.max(.15,Math.min(1.2,TARGET*.56/bs/lb)):t.volume,muted:false})}
   updateProject(p=>({...p,musicalKey:key,musicalScale:asScale(scale),tracks:p.tracks.map(t=>patches.has(t.id)?{...t,...patches.get(t.id)!}:t)}));
   notify(beats.length?`Balanced · ${key} ${scale} · voice tuned, toned and mixed over the instrumental`:`Balanced · ${key} ${scale} · voice tuned and toned (add a beat to balance it)`);
  }catch(e){notify(errorMessage(e,'Auto Balance could not process this session'))}
  finally{autoRun.current=false}
 };
 // ---------- Auto Clean: on demand, or switched on for live monitoring and new recordings ----------
 const levelAndLimitBuf=(buf:AudioBuffer)=>levelAndLimitBufferAsync(engine.ctx,buf,.89);   // loud: voiced parts to a strong level, then look-ahead limited (background thread)
 /** Repair (declip, rumble, body) -> steady (no shaky pitch or level) -> loud -> Auto Tune -> bass, punch and limiter chain. */
 const cleanTrack=async(t:Track):Promise<Partial<Track>>=>{
  const key=musicalKey.replace('♯','#'),clips:AudioClip[]=[];
  for(const c of trackClips(t)){
   const original=c.dry||c.unpolished||c.buffer;
   // Adaptive spectral denoise is learned from each take, then the expander lowers residual room tone.
   // Do not denoise already-cleaned clips twice: repeated suppression creates watery consonants.
   let b=original;
   await new Promise<void>(r=>window.setTimeout(r,0));
   if(!c.cleaned){
    try{b=await autoDenoiseBuffer(engine.ctx,b)}catch{}
    b=await repairVoiceBufferAsync(engine.ctx,b);
    await new Promise<void>(r=>window.setTimeout(r,0));
    b=await cleanVoiceBufferAsync(engine.ctx,b);
    await new Promise<void>(r=>window.setTimeout(r,0));
    b=await steadyVoiceBuffer(engine.ctx,b,88);
    await new Promise<void>(r=>window.setTimeout(r,0));
    b=await levelAndLimitBuf(b);
   }
   const tuned=await limitBufferAsync(engine.ctx,await autoTuneBuffer(engine.ctx,b,key,musicalScale,AUTO_CLEAN_STRENGTH,retuneForStrength(AUTO_CLEAN_STRENGTH)),.89);
   clips.push({...c,buffer:tuned,dry:b,cleaned:true,polish:undefined,polishLevel:undefined,unpolished:undefined});
  }
  const keys=['pitch','compressor','bass','limiter','transient','eq'] as EffectKey[];
  return{buffer:clips[0].buffer,clips,offsetMs:clips[0].offsetMs,effects:autoCleanFx(t.effects),manualFx:[...new Set([...(t.manualFx??[]),...keys])],proTools:[...new Set([...(t.proTools||[]),'Auto Clean'])],
   fxCards:[...(t.fxCards||[]).filter(c=>!AUTO_CLEAN_CARDS.some(a=>a.id===c.id)),...AUTO_CLEAN_CARDS]};
 };
 /** Auto Clean button: the selected vocal, or every vocal when none is selected. One Undo step. */
 const autoClean=async()=>{
  if(!project||autoRun.current)return;
  if(engine.recording){notify('Stop recording first');return}
  const targets=project.tracks.filter(t=>t.kind==='vocal'&&!isEmptyTrack(t)&&(currentTrack?.kind!=='vocal'||t.id===currentTrack.id));
  if(!targets.length){notify('Record a vocal first');return}
  autoRun.current=true;notify('Auto Clean…');
  try{
   const patches=new Map<string,Partial<Track>>();
   for(const t of targets)patches.set(t.id,await cleanTrack(t));
   updateProject(p=>({...p,tracks:p.tracks.map(t=>patches.has(t.id)?{...t,...patches.get(t.id)!}:t)}));
   haptic.success();notify('Auto Clean done: loud, bassy, punchy, steady and tuned');
  }catch(e){notify(errorMessage(e,'Auto Clean could not process this recording'))}
  finally{autoRun.current=false}
 };
 /** Used right after a recording when Auto Clean is switched on. The take is already on the timeline; the cleaned version swaps in. */
 /** Background work (Auto Clean on a new take) waits until playback, recording and rendering are idle, so it never
  * competes with them for the CPU. Gives up after about 4 minutes and says so. */
 const whenIdleThen=(run:()=>void)=>{
  let tries=0;
  const go=()=>{
   if(window.__dfoxBusy||engine.playing){
    if(++tries>300){notify('Auto Clean skipped while busy: press Auto Clean to run it');return}
    window.setTimeout(go,800);return;
   }
   run();
  };
  window.setTimeout(go,400);
 };
 const autoCleanTake=async(id:string)=>{
  const t=tracksRef.current.find(x=>x.id===id);if(!t)return;
  notify('Auto Clean on the new take…');
  try{
   const patch=await cleanTrack(t),first=t.clips?.[0]?.id;
   updateTrack(id,x=>x.clips?.[0]?.id===first?{...x,...patch}:x);
   notify('Take cleaned: loud, bassy, punchy, steady and tuned');
  }catch{notify('Auto Clean could not finish, so the take was kept as recorded.')}
 };
 const toggleMonitor=async()=>{
  const next=!monitorOn;setMonitorOn(next);
  const vt=next?ensureVoiceTrack(true):null;
  try{await engine.setMonitor(next,monitorFx(vt?.effects??monitorTrack?.effects),{key:musicalKey.replace('♯','#'),scale:musicalScale,shift:(vt??monitorTrack)?.voiceShift});notify(next?'Input monitoring on. Use headphones to prevent feedback.':'Input monitoring off')}
  catch{setMonitorOn(!next);notify('Microphone permission is required for monitoring')}
 };

 // ---------- mixer card (Live + per-layer levels) ----------
 const setLiveDb=(db:number)=>{const v=Math.max(-24,Math.min(9,db));setLiveDbState(v);engine.setMonitorDb(v)};
 /** Call once when a fader drag starts so the whole drag is a single Undo step. */
 const beginMixGesture=()=>{if(!project)return;undoStack.current=trimHistory([...undoStack.current,project],project);redoStack.current=[]};
 /** Fader moves are live edits: no Undo entry per tick (see beginMixGesture). */
 const setTrackVolume=(id:string,volume:number)=>setProject(p=>p?{...p,updated:Date.now(),tracks:p.tracks.map(t=>t.id===id?{...t,volume:Math.max(0,Math.min(32,volume))}:t)}:p);
 /** Level-matches every layer: vocals to a common loudness, choirs a little under, beats under the vocals. */
 const autoMixLevels=async()=>{
  if(!project)return;
  const rmsOf=async(t:Track)=>{let sum=0,n=0;for(const c of trackClips(t)){const l=(await measureBufferAsync(c.buffer)).level*(c.volume??1);if(l>0){sum+=l*l;n++}}return Math.sqrt(sum/Math.max(1,n))};
  const T=.18,offset:Record<Track['kind'],number>={vocal:1,choir:.7,beat:.6};
  const patches=new Map<string,number>();
  for(const t of project.tracks){if(isEmptyTrack(t))continue;const r=await rmsOf(t);if(r<1e-4)continue;patches.set(t.id,Math.max(.1,Math.min(t.kind==='beat'?3:32,T*offset[t.kind]/r)))}
  if(!patches.size){notify('Record or add a track first');return}
  beginMixGesture();
  setProject(p=>p?{...p,updated:Date.now(),tracks:p.tracks.map(t=>patches.has(t.id)?{...t,volume:patches.get(t.id)!}:t)}:p);
  notify('Levels balanced across tracks');
 };

 // ---------- importing / exporting ----------
 const importFile=async(file?:File)=>{
  if(!file)return;
  let target=project;
  setBeatBusy(true);
  try{
   const buffer=await engine.importAudio(file);
   const t=makeTrack(file.name.replace(/\.[^.]+$/,'').slice(0,40)||'Beat','beat',buffer,TRACK_COLORS[2]);
   // Lock the project key to the beat before the artist hits Record, so Auto Tune corrects to the right notes.
   let det:{key:string;scale:'Major'|'Minor'}|undefined;try{det=await detectKeyAsync(buffer)}catch{}
   if(!target){
    const p:Project={id:uid(),name:`Untitled session ${projects.length+1}`,updated:Date.now(),tracks:[t],savedSettings:[],musicalKey:det?.key??'C',musicalScale:det?asScale(det.scale):'Major'};
    setProject(p);
   }else updateProject(p=>({...p,tracks:[...p.tracks,t],musicalKey:det?.key??p.musicalKey,musicalScale:det?asScale(det.scale):p.musicalScale}));
   setSelected(t.id);setScreen('studio');notify(det?`Beat imported · key ${det.key} ${det.scale}`:'Beat imported');
  }catch{notify('This audio file could not be opened. Try WAV, MP3 or M4A.')}finally{setBeatBusy(false)}
 };
 const pickBeat=()=>beatRef.current?.click();
 const PREMIUM_EFFECTS:EffectKey[]=['pitch','limiter'];
 const renderedFx=new Set<EffectKey>(RENDER_FX_KEYS);
 const proTracks=project?.tracks.filter(t=>!isEmptyTrack(t))||[],beatCount=proTracks.filter(t=>t.kind==='beat').length,voiceCount=proTracks.filter(t=>t.kind!=='beat').length;
 const proMaster=MASTERING_PROFILES.find(p=>p.id===masteringProfile)?.pro;
 const premiumUsage:{track:string;effect:string}[]=[
  ...(proMaster?[{track:'Mastering',effect:masteringProfile}]:[]),
  ...(project?.tracks.flatMap(t=>[...PREMIUM_EFFECTS.filter(k=>t.effects[k]?.enabled).map(k=>({track:t.name,effect:EFFECT_NAMES[k]||k})),...(t.fxCards||[]).filter(c=>c.pro&&(c.kind!=='effect'||Object.keys(c.levels||{}).some(k=>renderedFx.has(k as EffectKey)))).map(c=>({track:t.name,effect:c.name})),...(t.proTools||[]).map(x=>({track:t.name,effect:x}))])||[]),
  ...(beatCount>1||voiceCount>1?[{track:'Layers',effect:`${beatCount} beat${beatCount===1?'':'s'} + ${voiceCount} voice layer${voiceCount===1?'':'s'} (free: 1 + 1)`}]:[]),
 ];
 /** Tracks that are audible in the mix (mute/solo respected); previews, WAV and stem exports all use this set. */
 const audibleTracks=()=>{const all=project?.tracks||[],solo=all.some(t=>t.solo);return all.filter(t=>!t.muted&&(!solo||t.solo))};
 /** Server check before an export, but never a dead button: if the server is slow or unreachable, fall back to the cached Pro state after 4 s. */
 const verifyProFast=()=>Promise.race([billing.verifyPro(),new Promise<boolean>(r=>window.setTimeout(()=>r(isPro),4000))]);
 const previewMix=async()=>{
  if(!project?.tracks.length){notify('Nothing to preview yet');return}
  const active=audibleTracks();if(!active.length){notify('All tracks are muted');return}
  const profile=MASTERING_PROFILES.find(p=>p.id===masteringProfile)||MASTERING_PROFILES[1];
  setPreviewBusy(true);
  try{
   engine.setMasterProfile(profile);notify('Rendering and mastering preview…');
   const rendered=await engine.renderMix(active,exportSampleRate,{targetLufs:profile.targetLufs,truePeakCeilingDbTP:profile.ceilingDbTP},startRenderTask());
   const blob=await audioBufferToWavAsync(rendered,{bitDepth:exportBitDepth}),url=URL.createObjectURL(blob);
   setPreviewUrl(old=>{if(old)URL.revokeObjectURL(old);return url});setPreviewBlob(blob);setPreviewBuffer(rendered);setScreen('preview');haptic.success();
   const m=engine.lastMaster;notify(m&&Number.isFinite(m.lufs)?`Review ready · ${m.lufs.toFixed(1)} LUFS, ${m.truePeakDbTP.toFixed(1)} dBTP${m.capped?' (loudness target limited by available headroom)':''}`:'Review is ready');
  }catch(e){if(e instanceof RenderCancelled){notify('Render cancelled')}else{haptic.error();notify('Preview rendering failed. Check available storage and try again.')}}
  finally{setPreviewBusy(false)}
 };
 const selectMasteringProfile=async(id:MasteringProfileId)=>{
  setMasteringProfile(id);const profile=MASTERING_PROFILES.find(p=>p.id===id);if(!profile)return;
  engine.setMasterProfile(profile);
  if(!project?.tracks.length||!previewBuffer)return;
  const active=audibleTracks();if(!active.length)return;
  setPreviewBusy(true);
  try{
   const rendered=await engine.renderMix(active,exportSampleRate,{targetLufs:profile.targetLufs,truePeakCeilingDbTP:profile.ceilingDbTP},startRenderTask());
   const blob=await audioBufferToWavAsync(rendered,{bitDepth:exportBitDepth}),url=URL.createObjectURL(blob);
   setPreviewUrl(old=>{if(old)URL.revokeObjectURL(old);return url});setPreviewBlob(blob);setPreviewBuffer(rendered);
   const m=engine.lastMaster;notify(`${id} audition · ${m?.lufs.toFixed(1)??profile.targetLufs} LUFS`);
  }catch(e){notify(e instanceof RenderCancelled?'Render cancelled':'Could not audition this mastering profile')}
  finally{setPreviewBusy(false)}
 };
 /** Native share sheet (Android/iOS WebView and modern browsers): sends the previewed mix as a WAV file. Same Pro gate as saving. */
 const canShareFiles=typeof navigator!=='undefined'&&typeof navigator.share==='function';
 const shareMix=async()=>{
  if(!previewBlob){notify('Create a preview before sharing');return}
  if(premiumUsage.length&&!(await verifyProFast())){if(isPro)notify('Pro could not be verified. Reconnect or renew and try again.');else setPaywall(true);return}
  try{
   const file=new File([previewBlob],`${safeName(project?.name||'DFox mix')}.wav`,{type:'audio/wav'});
   if(typeof navigator.canShare==='function'&&!navigator.canShare({files:[file]})){notify('Sharing files is not supported here. Use Save instead.');return}
   await navigator.share({files:[file],title:project?.name||'DFox mix'});haptic.success();
  }catch(e){if(errorName(e)!=='AbortError'){haptic.error();notify('Could not open the share sheet. Use Save instead.')}}
 };
 /** Download writes the file to the device. Save files it under Finished in the library (no download). Both share one encode path and one Pro gate. */
 const runExport=async(mode:'download'|'save')=>{
  if(!previewBuffer){notify('Create a preview first');return}
  if(exportBusy)return;
  if(exportFormat==='m4a'&&!m4aOk){notify('M4A is not supported on this device. Choose MP3 or WAV.');return}
  setExportBusy(true);notify('Preparing…');   // instant feedback: the button shows busy before any check runs
  const deliver=async(output:Blob,ext:string,name:string,doneMsg:string)=>{
   if(mode==='download'){await downloadBlob(output,name);haptic.success();notify(doneMsg)}
   else{markFinished(output,ext);haptic.success();notify('Saved to Finished')}
  };
  try{
   if(premiumUsage.length&&!(await verifyProFast())){if(isPro)notify('Pro could not be verified. Reconnect or renew and try again.');else setPaywall(true);return}
   let buffer=previewBuffer;
   // The preview was rendered at the rate that was selected then; re-render when the selector has changed since.
   if(buffer.sampleRate!==exportSampleRate){
    const active=audibleTracks();if(!active.length){notify('All tracks are muted');return}
    const profile=MASTERING_PROFILES.find(p=>p.id===masteringProfile)||MASTERING_PROFILES[1];engine.setMasterProfile(profile);notify(`Re-rendering at ${exportSampleRate/1000} kHz…`);buffer=await engine.renderMix(active,exportSampleRate,{targetLufs:profile.targetLufs,truePeakCeilingDbTP:profile.ceilingDbTP},startRenderTask());
   }
   const base=safeName(project?.name||'DFox mix');
   if(exportFormat==='wav'){
    const output=await audioBufferToWavAsync(buffer,{bitDepth:exportBitDepth});await deliver(output,'wav',`${base}.wav`,`${exportBitDepth}-bit / ${exportSampleRate/1000} kHz WAV saved to your device`);
   }else{
    const label=exportFormat.toUpperCase();let lastPct=-1;
    notify(`Encoding ${label}…`);
    const output=await encodeCompressed(buffer,exportFormat,exportKbps,done=>{const pct=Math.floor(done*10)*10;if(pct!==lastPct&&pct>0&&pct<100){lastPct=pct;notify(`Encoding ${label}… ${pct}%`)}});
    await deliver(output,exportFormat,`${base}.${exportFormat}`,`${exportKbps} kbps ${label} saved to your device`);
   }
  }catch(e){if(e instanceof RenderCancelled){notify('Export cancelled');return}haptic.error();notify(exportFormat==='wav'?'WAV export failed. Try a different bit depth or sample rate.':`${exportFormat.toUpperCase()} export failed. Try a different bitrate, or save as WAV.`)}
  finally{setExportBusy(false)}
 };
 const exportMix=()=>runExport('download');
 const saveMix=()=>runExport('save');
 /** One WAV per audible track (same length, aligned, post-fader) plus a small stems.json, bundled as a ZIP. */
 const exportStems=async()=>{
  if(stemBusy)return;
  if(!project?.tracks.length){notify('Nothing to export yet');return}
  const active=audibleTracks();
  if(!active.length){notify('All tracks are muted');return}
  if(premiumUsage.length&&!(await verifyProFast())){if(isPro)notify('Pro could not be verified. Reconnect or renew and try again.');else setPaywall(true);return}
  setStemBusy(true);
  try{
   const JSZip=await loadZip(),zip=new JSZip(),files:{file:string;track:string;kind:string;bitDepth:number;peakDb:number|null}[]=[],width=String(active.length).length;
   await engine.renderStems(active,exportSampleRate,async(t,buffer,i)=>{
    notify(`Rendering stem ${i+1} of ${active.length}…`);
    let peak=0;for(let c=0;c<buffer.numberOfChannels;c++){const d=buffer.getChannelData(c);for(let k=0;k<d.length;k++){const a=Math.abs(d[k]);if(a>peak)peak=a}}
    // Never clip or re-scale a stem (that would change the balance): a stem that goes over full scale is written as 32-bit float.
    const bitDepth:16|24|32=peak>1?32:exportBitDepth,file=`${String(i+1).padStart(width,'0')}-${safeName(t.name)}.wav`;
    zip.file(file,await audioBufferToWavAsync(buffer,{bitDepth}));
    files.push({file,track:t.name,kind:t.kind,bitDepth,peakDb:peak>0?Math.round(20*Math.log10(peak)*10)/10:null});
   });
   zip.file('stems.json',JSON.stringify({format:'DFoxStems',version:1,project:project.name,sampleRate:exportSampleRate,requestedBitDepth:exportBitDepth,note:'Stems are the same length, post-fader and pre-master-bus (no glue compressor, master EQ or limiter).',stems:files},null,2));
   notify('Packing ZIP…');
   await downloadBlob(await zip.generateAsync({type:'blob',compression:'STORE'}),`${safeName(project.name)}-stems.zip`);
   const floated=files.filter(f=>f.bitDepth!==exportBitDepth).length;
   haptic.success();notify(`${files.length} stems saved (${exportSampleRate/1000} kHz)${floated?`, ${floated} written as 32-bit float to avoid clipping`:''}`);
  }catch{notify('Stem export failed. Try fewer layers or check available storage.')}
  finally{setStemBusy(false)}
 };
 const discardPreview=()=>{if(previewUrl)URL.revokeObjectURL(previewUrl);setPreviewUrl(null);setPreviewBlob(null);setPreviewBuffer(null)};
 async function exportProject(p:Project|null=project){
  if(!p)return;
  if(p.stored){try{p=await openStoredProject(p,engine.ctx)}catch{loadFailed();return}}
  try{
   const JSZip=await loadZip(),zip=new JSZip();
   const manifest={format:'DFoxProject',version:2,name:p.name,updated:p.updated,musicalKey:p.musicalKey||'C',musicalScale:p.musicalScale||'Major',savedSettings:p.savedSettings||[],lyricsSheets:p.lyricsSheets||[],selectedLyricsSheetId:p.selectedLyricsSheetId,coverArt:p.coverArt,tracks:p.tracks.map((t,i)=>({id:t.id,name:t.name,kind:t.kind,color:t.color,volume:t.volume,pan:t.pan,muted:t.muted,solo:t.solo,pitchSemitones:t.pitchSemitones,voiceShift:t.voiceShift,proTools:t.proTools,fxCards:t.fxCards,offsetMs:t.offsetMs,trimDb:t.trimDb,sendReverb:t.sendReverb,sendEcho:t.sendEcho,plugins:t.plugins,automation:t.automation,effects:t.effects,clips:trackClips(t).map((c,j)=>({id:c.id,offsetMs:c.offsetMs,fadeInMs:c.fadeInMs,fadeOutMs:c.fadeOutMs,volume:c.volume,pan:c.pan,pitchSemitones:c.pitchSemitones,effects:c.effects,audio:`audio/track-${i}-clip-${j}.wav`}))}))};
   zip.file('project.json',JSON.stringify(manifest,null,2));
   for(const [i,t] of p.tracks.entries())for(const [j,c] of trackClips(t).entries())zip.file(`audio/track-${i}-clip-${j}.wav`,await audioBufferToWavAsync(c.buffer));
   await downloadBlob(await zip.generateAsync({type:'blob'}),`${safeName(p.name)}.dfox`);
   notify('Project archive exported');
  }catch{notify('Archive export failed')}
 }
 const importProject=async(file:File)=>{
  try{
   const zip=await (await loadZip()).loadAsync(file);
   const m:ArchiveManifest=JSON.parse(await zip.file('project.json')!.async('text'));
   if(m.format!=='DFoxProject'||!Array.isArray(m.tracks))throw new Error('Not a DFox archive');
   const tracks:Track[]=[];
   for(const [i,t] of m.tracks.entries()){
    const clipDefs:ArchiveClip[]=Array.isArray(t.clips)?t.clips:([{audio:t.audio,offsetMs:t.offsetMs||0}]);
    const clips:AudioClip[]=[];
    for(const c of clipDefs){const f=c.audio?zip.file(c.audio):null;if(!f)continue;const buffer=await engine.importAudio(await f.async('blob'));clips.push({id:c.id||uid(),buffer,offsetMs:Number(c.offsetMs)||0,fadeInMs:clampOpt(c.fadeInMs,0,buffer.duration*1000),fadeOutMs:clampOpt(c.fadeOutMs,0,buffer.duration*1000),volume:finiteNumber(c.volume)??1,pan:finiteNumber(c.pan)??0,pitchSemitones:Number(c.pitchSemitones)||0,effects:c.effects?{...defaultEffects(),...migrateEffects(c.effects)}:undefined})}
    if(!clips.length)continue;
    tracks.push({id:t.id||uid(),name:String(t.name||`Track ${i+1}`),kind:t.kind==='beat'||t.kind==='choir'?t.kind:'vocal',color:t.color||TRACK_COLORS[i%TRACK_COLORS.length],buffer:clips[0].buffer,clips:Array.isArray(t.clips)?clips:undefined,volume:finiteNumber(t.volume)??1,pan:finiteNumber(t.pan)??0,muted:!!t.muted,solo:!!t.solo,pitchSemitones:t.pitchSemitones||0,voiceShift:typeof t.voiceShift==='number'?t.voiceShift:undefined,proTools:Array.isArray(t.proTools)?t.proTools.map(String):undefined,fxCards:Array.isArray(t.fxCards)?t.fxCards:undefined,offsetMs:clips[0].offsetMs,trimDb:clampOpt(t.trimDb,-24,12),sendReverb:clampOpt(t.sendReverb,0,100),sendEcho:clampOpt(t.sendEcho,0,100),plugins:cleanPlugins(t.plugins),automation:normalizeAutomation(t.automation),effects:{...defaultEffects(),...migrateEffects(t.effects)},createdAt:Date.now()});
   }
   const p:Project={id:uid(),name:String(m.name||'Imported project'),updated:Date.now(),tracks,savedSettings:Array.isArray(m.savedSettings)?m.savedSettings:[],musicalKey:m.musicalKey||'C',musicalScale:asScale(m.musicalScale),lyricsSheets:Array.isArray(m.lyricsSheets)?m.lyricsSheets:[],selectedLyricsSheetId:m.selectedLyricsSheetId,coverArt:typeof m.coverArt==='string'&&m.coverArt.length<4_200_000?m.coverArt:undefined};
   setProject(p);setSelected(tracks[0]?.id||null);setScreen('studio');notify('Project restored');
  }catch{notify('That DFox archive could not be restored')}
 };
 const onFilePicked=(f?:File)=>{if(!f)return;if(f.name.toLowerCase().endsWith('.dfox'))void importProject(f);else void importFile(f)};

 // ---------- editing ----------
 const setFx=(key:EffectKey,patch:Partial<EffectState>)=>{if(currentTrack)updateTrack(currentTrack.id,t=>{const value={...t.effects[key],...patch};return{...t,effects:{...t.effects,[key]:value},clips:t.clips?.map(c=>c.effects?{...c,effects:{...c.effects,[key]:value}}:c),fxBase:t.fxBase?{...t.fxBase,[key]:value}:undefined,manualFx:addManual(t.manualFx,[key])}})};
 const removeTrack=(t:Track)=>setModal({kind:'confirm',title:'Remove track?',body:`“${t.name}” will be removed from this project.`,confirmLabel:'Remove',danger:true,onConfirm:()=>{
  updateProject(p=>({...p,tracks:p.tracks.filter(x=>x.id!==t.id),savedSettings:(p.savedSettings||[]).filter(x=>x.trackId!==t.id)}));
  if(selected===t.id)setSelected(null);
 }});
 const copyTrack=(t:Track)=>{setTrackClipboard({...t,id:uid(),clips:t.clips?.map(c=>({...c,id:uid(),effects:c.effects?clone(c.effects):undefined})),effects:clone(t.effects)});notify(`${t.name} copied. Select a lane and choose Paste track.`)};
 const pasteTrack=(afterId?:string)=>{
  if(!trackClipboard||!project)return;
  const c:Track={...trackClipboard,id:uid(),name:`${trackClipboard.name} copy`,clips:trackClipboard.clips?.map(x=>({...x,id:uid(),effects:x.effects?clone(x.effects):undefined})),effects:clone(trackClipboard.effects),createdAt:Date.now()};
  updateProject(p=>{const at=afterId?p.tracks.findIndex(x=>x.id===afterId):-1;const arr=[...p.tracks];arr.splice(at>=0?at+1:arr.length,0,c);return{...p,tracks:arr}});setSelected(c.id);notify('Track pasted');
 };
 const copyClip=(trackId:string,clipId?:string)=>{const t=tracksRef.current.find(x=>x.id===trackId);if(!t)return;const c=trackClips(t).find(x=>x.id===clipId)||trackClips(t)[0];if(!c)return;setClipClipboard({...c,id:uid(),effects:c.effects?clone(c.effects):undefined});notify('Clip copied. Paste it into a track at the playhead position.')};
 const pasteClip=(trackId:string,atSeconds=engine.cursor(),label='at the playhead')=>{if(!clipClipboard){notify('Copy a clip first');return}const c:AudioClip={...clipClipboard,id:uid(),offsetMs:Math.max(0,atSeconds)*1000,effects:clipClipboard.effects?clone(clipClipboard.effects):undefined};updateTrack(trackId,t=>{const clips=[...trackClips(t).filter(x=>x.buffer.length>1),c].sort((a,b)=>a.offsetMs-b.offsetMs);return{...t,buffer:clips[0].buffer,clips,offsetMs:clips[0].offsetMs}});setSelected(trackId);notify(`Clip pasted ${label}`)};
 const deleteClip=(trackId:string,clipId?:string)=>{const t=tracksRef.current.find(x=>x.id===trackId);if(!t)return;const targetId=clipId||trackClips(t)[0]?.id;const next=trackClips(t).filter(c=>c.id!==targetId);if(next.length===trackClips(t).length)return;if(!next.length){updateProject(p=>({...p,tracks:p.tracks.filter(x=>x.id!==trackId)}));if(selected===trackId)setSelected(null);notify('Last clip deleted; empty track removed');return}updateTrack(trackId,x=>({...x,buffer:next[0].buffer,clips:next,offsetMs:next[0].offsetMs}));notify('Clip deleted')};
 const moveTrack=(id:string,delta:number)=>updateProject(p=>{const a=[...p.tracks],i=a.findIndex(x=>x.id===id),j=Math.max(0,Math.min(a.length-1,i+delta));if(i<0||i===j)return p;const [v]=a.splice(i,1);a.splice(j,0,v);return{...p,tracks:a}});
 const reorderTrack=(sourceId:string,targetId:string)=>updateProject(p=>{const a=[...p.tracks],i=a.findIndex(x=>x.id===sourceId),j=a.findIndex(x=>x.id===targetId);if(i<0||j<0||i===j)return p;const [v]=a.splice(i,1);a.splice(j,0,v);return{...p,tracks:a}});
 /** Tempo-synced delays follow the metronome: when the tempo changes, every echo that has a beat division gets its time re-worked. Nothing changes (and no undo step is made) when no delay is synced. */
 const resyncDelays=(bpm:number)=>{
  const fixFx=(fx:Record<EffectKey,EffectState>|undefined):Record<EffectKey,EffectState>|undefined=>{
   const e=fx?.echo;if(!fx||!e?.sync)return fx;
   const ms=syncDelayMs(bpm,e.sync);return e.timeMs===ms?fx:{...fx,echo:{...e,timeMs:ms}};
  };
  const needs=tracksRef.current.some(t=>fixFx(t.effects)!==t.effects||fixFx(t.fxBase)!==t.fxBase||trackClips(t).some(c=>fixFx(c.effects)!==c.effects));
  if(!needs)return;
  updateProject(p=>({...p,tracks:p.tracks.map(t=>({...t,effects:fixFx(t.effects)!,fxBase:fixFx(t.fxBase),clips:t.clips?t.clips.map(c=>({...c,effects:fixFx(c.effects)})):t.clips}))}));
 };
 const moveClip=(trackId:string,deltaSeconds:number,clipId?:string)=>updateTrack(trackId,t=>{
  const clips=trackClips(t).map(c=>c.id===clipId||(!clipId&&c.id.endsWith(':main'))?{...c,offsetMs:(()=>{const v=Math.max(-1000,Math.min(600000,c.offsetMs+deltaSeconds*1000));return Math.abs(v)<40?0:v})()}:c);
  return{...t,clips:clips.length>1||t.clips?clips:undefined,offsetMs:clips[0]?.offsetMs??t.offsetMs};
 });
 const trimTrack=(trackId:string,startSeconds:number,endSeconds:number,clipId?:string)=>{
  const t=tracksRef.current.find(x=>x.id===trackId);if(!t)return;
  const clips=trackClips(t),target=clips.find(c=>c.id===clipId)||clips[0];if(!target)return;
  const rate=trackRate({...t,pitchSemitones:target.pitchSemitones??t.pitchSemitones,effects:target.effects||t.effects}),src=target.buffer;
  const from=Math.max(0,Math.min(src.length-1,Math.floor(startSeconds*src.sampleRate))),to=Math.max(from+1,Math.min(src.length,Math.floor(endSeconds*src.sampleRate)));
  if(to-from<128){notify('A clip must remain at least a few milliseconds long');return}
  const b=engine.ctx.createBuffer(src.numberOfChannels,to-from,src.sampleRate);for(let c=0;c<src.numberOfChannels;c++)b.getChannelData(c).set(src.getChannelData(c).subarray(from,to));
  const next=clips.map(c=>c.id===target.id?{...c,buffer:b,trimFull:undefined,offsetMs:c.offsetMs+(from/src.sampleRate/rate)*1000}:c);
  updateTrack(trackId,x=>({...x,buffer:next[0].buffer,clips:next.length>1||x.clips?next:undefined,offsetMs:next[0].offsetMs}));
 };
  /** Crop: drag a clip's end. Non-destructive while the take is open: the cut-off tail stays in `trimFull`, so the end can be dragged back out.
  *  `lengthSec` is the new clip length in timeline seconds. */
 const cropClipEnd=(trackId:string,clipId:string,lengthSec:number)=>{
  const t=tracksRef.current.find(x=>x.id===trackId);if(!t)return;
  const clip=trackClips(t).find(c=>c.id===clipId);if(!clip)return;
  const rate=trackRate({...t,pitchSemitones:clip.pitchSemitones??t.pitchSemitones,effects:clip.effects||t.effects});
  const tf=clip.trimFull&&clip.trimFull.cur===clip.buffer?clip.trimFull:undefined;
  const full=tf?tf.buffer:clip.buffer,sr=full.sampleRate,from=tf?Math.floor(tf.startSec*sr):0;
  if(from+128>full.length)return;
  const to=Math.max(from+128,Math.min(full.length,from+Math.round(Math.max(0,lengthSec)*rate*sr)));
  if(to-from===clip.buffer.length)return;
  if(to-from<128){notify('A clip must remain at least a few milliseconds long');return}
  const cut=(src:AudioBuffer,a:number,b:number)=>{const o=engine.ctx.createBuffer(src.numberOfChannels,b-a,src.sampleRate);for(let ch=0;ch<src.numberOfChannels;ch++)o.getChannelData(ch).set(src.getChannelData(ch).subarray(a,b));return o};
  const b=cut(full,from,to),shrinking=to-from<clip.buffer.length;
  patchClip(trackId,clipId,x=>{
   const ms=b.duration*1000,fi=Math.min(x.fadeInMs||0,ms),fo=Math.min(x.fadeOutMs||0,Math.max(0,ms-fi));
   return{...x,buffer:b,trimFull:{buffer:full,startSec:from/sr,cur:b},
    dry:shrinking&&x.dry&&x.dry.length===clip.buffer.length?cut(x.dry,0,b.length):undefined,
    unpolished:shrinking&&x.unpolished&&x.unpolished.length===clip.buffer.length?cut(x.unpolished,0,b.length):undefined,
    fadeInMs:x.fadeInMs?fi:x.fadeInMs,fadeOutMs:x.fadeOutMs?fo:x.fadeOutMs};
  });
 };
 /** Crop, left edge: moves the clip's start. The audio stays where it is in time; the cut-off head stays in `trimFull` and can be dragged back.
  *  `startSec` is the new clip start on the timeline. */
 const cropClipStart=(trackId:string,clipId:string,startSec:number)=>{
  const t=tracksRef.current.find(x=>x.id===trackId);if(!t)return;
  const clip=trackClips(t).find(c=>c.id===clipId);if(!clip)return;
  const rate=trackRate({...t,pitchSemitones:clip.pitchSemitones??t.pitchSemitones,effects:clip.effects||t.effects});
  const tf=clip.trimFull&&clip.trimFull.cur===clip.buffer?clip.trimFull:undefined;
  const full=tf?tf.buffer:clip.buffer,sr=full.sampleRate,from=tf?Math.floor(tf.startSec*sr):0,end=from+clip.buffer.length;
  const nf=Math.max(0,Math.min(end-128,from+Math.round((startSec-clip.offsetMs/1000)*rate*sr)));
  if(nf===from)return;
  const cut=(src:AudioBuffer,a:number,b:number)=>{const o=engine.ctx.createBuffer(src.numberOfChannels,b-a,src.sampleRate);for(let ch=0;ch<src.numberOfChannels;ch++)o.getChannelData(ch).set(src.getChannelData(ch).subarray(a,b));return o};
  const b=cut(full,nf,end),shrinking=nf>from,shift=(nf-from)/sr/rate*1000;
  patchClip(trackId,clipId,x=>{
   const ms=b.duration*1000,fi=Math.min(x.fadeInMs||0,ms),fo=Math.min(x.fadeOutMs||0,Math.max(0,ms-fi));
   return{...x,buffer:b,offsetMs:x.offsetMs+shift,trimFull:{buffer:full,startSec:nf/sr,cur:b},
    dry:shrinking&&x.dry&&x.dry.length===clip.buffer.length?cut(x.dry,nf-from,x.dry.length):undefined,
    unpolished:shrinking&&x.unpolished&&x.unpolished.length===clip.buffer.length?cut(x.unpolished,nf-from,x.unpolished.length):undefined,
    fadeInMs:x.fadeInMs?fi:x.fadeInMs,fadeOutMs:x.fadeOutMs?fo:x.fadeOutMs};
  });
 };
 const splitTrack=(t:Track,atSeconds?:number,clipId?:string)=>{
  const clips=trackClips(t),target=clips.find(c=>c.id===clipId)||clips[0];if(!target)return;
  const rate=trackRate({...t,pitchSemitones:target.pitchSemitones??t.pitchSemitones,effects:target.effects||t.effects}),src=target.buffer;
  const head=engine.cursor(),inside=head>target.offsetMs/1000+.02&&head<target.offsetMs/1000+src.duration/rate-.02,splitAt=atSeconds??(inside?head:(target.offsetMs/1000+src.duration/(2*rate))),localSeconds=Math.max(0,splitAt-target.offsetMs/1000),cut=Math.max(1,Math.min(src.length-1,Math.floor(localSeconds*src.sampleRate*rate)));
  if(src.length<2||cut<=0||cut>=src.length){notify('Place the playhead inside the selected clip to split it');return}
  const makePart=(from:number,to:number)=>{const b=engine.ctx.createBuffer(src.numberOfChannels,to-from,src.sampleRate);for(let c=0;c<src.numberOfChannels;c++)b.getChannelData(c).set(src.getChannelData(c).subarray(from,to));return b};
  const first:AudioClip={...target,id:uid(),buffer:makePart(0,cut)},second:AudioClip={...target,id:uid(),buffer:makePart(cut,src.length),offsetMs:target.offsetMs+(cut/src.sampleRate/rate)*1000};
  const next=clips.flatMap(c=>c.id===target.id?[first,second]:[c]);updateTrack(t.id,x=>({...x,buffer:next[0].buffer,clips:next,offsetMs:next[0].offsetMs}));notify('Clip split into two editable clips on the same track');
 };
 const toggleMergeSelection=(t:Track)=>setMergeSelection(old=>old.includes(t.id)?old.filter(x=>x!==t.id):[...old,t.id]);
 const mergeClips=async(trackId:string,clipIds:string[])=>{
  const t=tracksRef.current.find(x=>x.id===trackId);if(!t||clipIds.length<2)return;
  const chosen=trackClips(t).filter(c=>clipIds.includes(c.id));if(chosen.length<2)return;
  try{notify('Combining selected clips on this track…');const temp=chosen.map((c,i)=>({...t,id:`${t.id}-render-${i}`,buffer:c.buffer,clips:[{...c,effects:c.effects||clone(t.effects)}],offsetMs:c.offsetMs,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects,volume:1,pan:0,automation:undefined,muted:false,solo:false}));const buffer=await engine.renderMix(temp);const fx=defaultEffects();(Object.keys(fx) as EffectKey[]).forEach(k=>{fx[k]={...fx[k],enabled:false}});const merged:AudioClip={id:uid(),buffer,offsetMs:0,effects:fx,volume:1,pan:0,pitchSemitones:0};const chosenIds=new Set(chosen.map(c=>c.id));const next=[...trackClips(t).filter(c=>!chosenIds.has(c.id)),merged].sort((a,b)=>a.offsetMs-b.offsetMs);updateTrack(trackId,x=>({...x,buffer:next[0].buffer,clips:next,offsetMs:next[0].offsetMs}));notify(`${chosen.length} clips merged into one clip on the same track`)}catch(e){notify(errorMessage(e,'Could not merge these clips'))}
 };
 const mergeSelectedTracks=async()=>{
  const chosen=(project?.tracks||[]).filter(t=>mergeSelection.includes(t.id));if(chosen.length<2){notify('Long-press at least two tracks to combine their clips');return}
  if(chosen.some(hasAutomation)){notify('Clear volume/pan automation on these tracks before combining them');return}
  const base=chosen[0];const clips:AudioClip[]=chosen.flatMap(t=>trackClips(t).map(c=>({id:uid(),buffer:c.buffer,offsetMs:c.offsetMs,effects:c.effects||clone(t.effects),volume:t.volume*(c.volume??1),pan:c.pan??t.pan,pitchSemitones:c.pitchSemitones??t.pitchSemitones,fadeInMs:c.fadeInMs,fadeOutMs:c.fadeOutMs})));
  const merged:Track={...base,id:uid(),name:`${base.name} · ${chosen.length} clip layers`,buffer:clips[0].buffer,clips,volume:1,pan:0,automation:undefined,muted:false,solo:false,offsetMs:clips[0].offsetMs,effects:clone(base.effects),createdAt:Date.now()};
  const ids=new Set(chosen.map(t=>t.id));updateProject(p=>({...p,tracks:[...p.tracks.filter(t=>!ids.has(t.id)),merged]}));setSelected(merged.id);setMergeSelection([]);notify(`${chosen.length} tracks combined into one lane; clip timing and effects retained`);
 };
 const patchClip=(trackId:string,clipId:string,fn:(c:AudioClip)=>AudioClip)=>updateTrack(trackId,t=>{
  const clips=trackClips(t).map(c=>c.id===clipId?fn(c):c).sort((a,b)=>a.offsetMs-b.offsetMs);
  return{...t,buffer:clips[0].buffer,clips:clips.length>1||t.clips?clips:undefined,offsetMs:clips[0].offsetMs};
 });
 const findClip=(trackId:string,clipId:string)=>{const t=tracksRef.current.find(x=>x.id===trackId);return t?trackClips(t).find(c=>c.id===clipId):undefined};
 const shiftClip=(trackId:string,clipId:string,deltaMs:number)=>{patchClip(trackId,clipId,c=>({...c,offsetMs:Math.max(-1000,Math.min(600000,c.offsetMs+deltaMs))}));notify(deltaMs===0?'Clip timing unchanged':`Clip shifted ${deltaMs>0?'later':'earlier'} by ${Math.abs(Math.round(deltaMs))} ms`)};
 const setClipFade=(trackId:string,clipId:string,edge:'in'|'out',milliseconds:number)=>{const c=findClip(trackId,clipId);if(!c)return;const max=Math.max(0,c.buffer.duration*1000),other=edge==='in'?(c.fadeOutMs||0):(c.fadeInMs||0),value=Math.max(0,Math.min(max-other,Math.round(milliseconds)));patchClip(trackId,clipId,x=>({...x,[edge==='in'?'fadeInMs':'fadeOutMs']:value}));};
 const denoiseClip=async(trackId:string,clipId:string,strength=.65)=>{const c=findClip(trackId,clipId);if(!c)return;notify('Reducing background noise…');try{const b=await denoiseBuffer(engine.ctx,c.buffer,Math.max(.05,Math.min(1,strength)));patchClip(trackId,clipId,x=>x.buffer===c.buffer?{...x,buffer:b}:x);markPro(trackId,'Denoise Voice');notify('Noise reduced on this clip')}catch{notify('Could not denoise this clip on this device')}};
 /** De-esser on one clip: tames harsh S and T sounds. The slider sets how much; the mode picks where it listens. */
 const deEssClip=async(trackId:string,clipId:string,amount=50,preset='Soft S control')=>{const c=findClip(trackId,clipId);if(!c)return;notify('Softening harsh S sounds…');try{const b=await deEssBuffer(engine.ctx,c.buffer,amount,preset);patchClip(trackId,clipId,x=>x.buffer===c.buffer?{...x,buffer:b}:x);notify('De-esser applied to this clip')}catch{notify('Could not de-ess this clip on this device')}};
 /** Pro: pulls every note of this clip to the project key and scale. The original is kept for Undo. */
 const autoKeyClip=async(trackId:string,clipId:string)=>{const c=findClip(trackId,clipId);if(!c)return;notify(`Correcting this clip to ${musicalKey} ${musicalScale}…`);try{const b=await autoTuneBuffer(engine.ctx,c.buffer,musicalKey.replace('♯','#'),musicalScale,100,18);patchClip(trackId,clipId,x=>x.buffer===c.buffer?{...x,buffer:b,dry:x.dry??c.buffer}:x);markPro(trackId,'Auto Key Corrector');notify(`Clip corrected to ${musicalKey} ${musicalScale}`)}catch{notify('Auto Key Corrector could not process this clip on this device')}};
 // Removes the silence before the first word of a track's first clip and moves that clip to the start of the timeline.
 const bringToBeatStart=(trackId:string)=>{
  const t=tracksRef.current.find(x=>x.id===trackId);if(!t)return;
  const first=[...trackClips(t)].sort((a,b)=>a.offsetMs-b.offsetMs)[0];if(!first)return;
  const cutAt=t.kind==='beat'?0:Math.max(0,voiceOnsetSeconds(first.buffer)-.25);
  const shift=first.offsetMs;
  if(cutAt<.05&&shift<50){notify('This track already starts at the beat');return}
  patchClip(trackId,first.id,c=>({...c,buffer:cutAt>.05?sliceFrom(engine.ctx,c.buffer,cutAt):c.buffer,dry:c.dry&&cutAt>.05?sliceFrom(engine.ctx,c.dry,cutAt):c.dry,unpolished:c.unpolished&&cutAt>.05?sliceFrom(engine.ctx,c.unpolished,cutAt):c.unpolished,offsetMs:0}));
  notify('Moved to the start of the beat · Undo to put it back');
 };
 const trackActions=(t:Track,clipId?:string)=>setModal({kind:'actions',title:t.name,items:[
  {label:'Volume & FX controls',run:()=>{setSelected(t.id);setScreen('fx')}},
  {label:'Add layer',run:addLayer},
  {label:t.kind==='beat'?'Snap to start (close gap)':'Bring to beat start',run:()=>bringToBeatStart(t.id)},
  {label:'Split selected clip',run:()=>splitTrack(t,undefined,clipId)},
  {label:'Delete selected clip',danger:true,run:()=>deleteClip(t.id,clipId)},
  {label:mergeSelection.includes(t.id)?'Remove from merge selection':'Select for merge',run:()=>{toggleMergeSelection(t);notify(mergeSelection.includes(t.id)?'Track removed from merge selection':'Track selected for merging')}},
  {label:`Merge selected (${mergeSelection.length})`,disabled:mergeSelection.length<2,run:mergeSelectedTracks},
  {label:'Copy selected clip',run:()=>copyClip(t.id,clipId)},
  {label:'Paste clip at playhead',disabled:!clipClipboard,run:()=>pasteClip(t.id)},
  {label:'Copy track',run:()=>copyTrack(t)},
  ...(trackClipboard?[{label:'Paste copied track here',run:()=>pasteTrack(t.id)}]:[]),
  {label:'Move track up',disabled:!project||project.tracks.findIndex(x=>x.id===t.id)<=0,run:()=>moveTrack(t.id,-1)},
  {label:'Move track down',disabled:!project||project.tracks.findIndex(x=>x.id===t.id)>=((project?.tracks.length||1)-1),run:()=>moveTrack(t.id,1)},
  {label:'Rename',run:()=>setModal({kind:'prompt',title:'Rename track',value:t.name,confirmLabel:'Rename',onConfirm:v=>{const n=v.trim();if(n)updateTrack(t.id,x=>({...x,name:n.slice(0,40)}))}})},
  {label:'Duplicate',run:()=>{const c:Track={...t,id:uid(),name:`${t.name} copy`,clips:t.clips?.map(x=>({...x,id:uid(),effects:x.effects?clone(x.effects):undefined})),effects:clone(t.effects),createdAt:Date.now()};updateProject(p=>({...p,tracks:[...p.tracks.slice(0,p.tracks.findIndex(x=>x.id===t.id)+1),c,...p.tracks.slice(p.tracks.findIndex(x=>x.id===t.id)+1)]}));setSelected(c.id)}},
  {label:'Save settings',run:()=>saveTrackSettings(t)},
  {label:'Delete track',danger:true,run:()=>removeTrack(t)},
 ]});
 const previewTrack=async(t:Track)=>{if(engine.playing){engine.stop();setPlaying(false);setPreviewTrackId(null)}else{setPreviewTrackId(t.id);const ok=await engine.play([t],()=>{setPlaying(false);setPreviewTrackId(null)});setPlaying(ok);if(!ok){setPreviewTrackId(null);notify('Track preview is muted or empty')}}};
 const setMusicalKey=(musicalKey:string)=>updateProject(p=>({...p,musicalKey}));
 const setMusicalScale=(musicalScale:Project['musicalScale'])=>updateProject(p=>({...p,musicalScale}));
 /** Pure: the effect state a preset produces on top of `base`. */
 const presetEffects=(base:Record<EffectKey,EffectState>,preset:PresetDef):Record<EffectKey,EffectState>=>{
  const effects={...base},g=preset.genre;
  // Stronger, audible presets: every preset also rebuilds the professional base chain, so switching presets really changes the sound.
  // Only the values the preset names are applied. Nothing else is added or switched off.
  const v={...preset.values} as Record<string,number>;
  for(const [k,raw] of Object.entries(v) as [EffectKey,number][]){
   const prev=effects[k];
   // boost the preset's own numbers a little so differences between presets are obvious
   const n=['compressor','eq','bass','saturation','deesser'].includes(k)&&raw>0?Math.min(95,Math.round(raw*1.18)):raw;
   const name=k==='eq'?(GENRE_EQ[g]??'Vocal clarity'):k==='reverb'?(GENRE_REVERB[g]??'Small club'):k==='echo'?(GENRE_ECHO[g]??'Slapback'):k==='compressor'?(GENRE_COMP[g]??'Vocal'):k==='saturation'?(GENRE_SAT[g]??'Warm tape'):k==='limiter'?(GENRE_LIMIT[g]??'Transparent peak'):prev.preset;
   effects[k]={...prev,enabled:n>0,amount:n,mix:['reverb','echo','chorus','stereo','saturation'].includes(k)?Math.min(70,Math.max(14,Math.round(n*(k==='saturation'?1.3:1.25)+6))):100,preset:name};
  }
  return effects;
 };
 /** Effects for a track: its base with every listed preset applied in order. */
 const rebuildFx=(base:Record<EffectKey,EffectState>,names:string[])=>names.reduce((eff,name)=>{const p=presets.find(x=>x.name===name);return p?presetEffects(eff,p):eff},base);
 /** Adds a preset to a voice track. The track's own settings (from Auto Balance or manual edits) are kept as the base, so removing a preset returns to them. */
 const addFxPreset=(preset:PresetDef,track:Track|null=currentTrack)=>{
  if(!track)return;
  if(track.kind==='beat'){notify('Voice presets are for voice tracks, not the beat');return}
  updateTrack(track.id,t=>{
   const base=t.fxBase??t.effects;
   const list=[...(t.fxPresets??[]).filter(n=>n!==preset.name),preset.name];
   const next=rebuildFx(base,list);return{...t,fxBase:base,fxPresets:list,effects:next,manualFx:addManual(t.manualFx,changedFx(t.effects,next))};
  });
  notify(`${preset.name} added to ${track.name}`);
 };
 const removeFxPreset=(name:string,trackId:string)=>{
  updateTrack(trackId,t=>{
   if(!t.fxPresets?.includes(name))return t;
   const base=t.fxBase??t.effects;
   const list=t.fxPresets.filter(n=>n!==name);
   if(!list.length)return{...t,fxPresets:undefined,fxBase:undefined,effects:base,manualFx:addManual(t.manualFx,changedFx(t.effects,base))};
   const next=rebuildFx(base,list);return{...t,fxPresets:list,effects:next,manualFx:addManual(t.manualFx,changedFx(t.effects,next))};
  });
  notify(`${name} removed`);
 };
 const applyPreset=addFxPreset;
 /** Switches the given effects off on a track (their settings are kept). */
 const removeEffects=(keys:EffectKey[],track:Track|null=currentTrack)=>{
  if(!track||!keys.length)return;
  const off=(e:Record<EffectKey,EffectState>)=>{const n={...e};for(const k of keys)n[k]={...n[k],enabled:false};return n};
  updateTrack(track.id,t=>({...t,effects:off(t.effects),fxBase:t.fxBase?off(t.fxBase):undefined,manualFx:addManual(t.manualFx,keys)}));
  notify(keys.length===1?'Effect removed':`${keys.length} effects removed`);
 };
 /** Switches one effect on with its defaults. Callers check for duplicates first. */
 const addEffect=(key:EffectKey,track:Track|null=currentTrack)=>{
  if(!track)return;
  const on={...defaultEffects()[key],enabled:true};
  updateTrack(track.id,t=>({...t,effects:{...t.effects,[key]:on},fxBase:t.fxBase?{...t.fxBase,[key]:on}:undefined,manualFx:addManual(t.manualFx,[key])}));
 };
 /** Sets one sub-effect (Mud cut, Presence, Air, Reverb send, Echo send) to `value` 0..100. Works on the same fields as the Fine-tune sliders. */
 const setSubFx=(key:SubFxKey,value:number,track:Track|null=currentTrack)=>{
  if(!track)return;
  updateTrack(track.id,t=>withSubFx(t,key,value));
 };
 /** Adds a sub-effect to the dock at its starting amount. */
 const addSubFx=(key:SubFxKey,track:Track|null=currentTrack)=>{
  if(!track)return;
  setSubFx(key,subFxDef(key).start,track);
 };
 /** Switches sub-effects off (their values return to 0). */
 const removeSubFx=(keys:SubFxKey[],track:Track|null=currentTrack)=>{
  if(!track||!keys.length)return;
  updateTrack(track.id,t=>keys.reduce((acc,k)=>withSubFx(acc,k,0),t));
  notify(keys.length===1?'Effect removed':`${keys.length} effects removed`);
 };
 const calibrateTiming=async()=>{
  if(engine.recording||engine.playing){notify('Stop playback first');return}
  notify('Calibrating: hold the phone near its speaker and stay quiet for about 4 seconds');
  try{const r=await engine.calibrateRoundTrip();notify(`Timing set to ${Math.round(r.delaySec*1000)} ms (±${Math.round(r.spreadSec*500)} ms)`)}
  catch(e){notify(e instanceof Error?e.message:'Calibration failed')}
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
   eq:{...t.effects.eq,enabled:true,preset:'Vocal clarity',amount:62,mix:100},
   compressor:{...t.effects.compressor,enabled:true,amount:comp,mix:100,preset:'Vocal'},
   gate:{...t.effects.gate,enabled:rms<.025,amount:28,mix:100,preset:'Gentle'},
   highpass:{...t.effects.highpass,enabled:true,amount:32,mix:100,preset:'Vocal rumble cut'},
   deesser:{...t.effects.deesser,enabled:true,amount:48,mix:100,preset:'Soft S control'},
   limiter:{...t.effects.limiter,enabled:true,amount:42,mix:100,preset:'Transparent peak'},
   reverb:{...t.effects.reverb,enabled:true,amount:30,mix:16,preset:'Medium room'}}}));
  notify(`Polish applied · peak ${Math.round(peak*100)}% · level ${Math.round(rms*100)}%`);
 };
 const tuneRun=useRef(0);
 // Non-destructive: always re-tunes from the untouched take (clip.dry), so moving the strength slider up, down or to 0 never stacks processing.

 // ---------- Vocal polish: cleanup between phrases + parallel compression + level + width + soft ceiling ----------
 const POLISH_LEVELS={light:{clean:.45,power:.35,width:.3},balanced:{clean:.7,power:.6,width:.6},strong:{clean:.9,power:.85,width:.8}} as const;
 const [polishBusy,setPolishBusy]=useState(false);
 useEffect(()=>{window.__dfoxBusy=recording||previewBusy||exportBusy||stemBusy||polishBusy||savingTake||beatBusy||renderProgress>0&&renderProgress<1;return()=>{window.__dfoxBusy=false}},[recording,previewBusy,exportBusy,stemBusy,polishBusy,savingTake,beatBusy,renderProgress]);
 const polishTrack=async(level:'light'|'balanced'|'strong')=>{
  if(!currentTrack||currentTrack.kind==='beat'){notify('Select a vocal track to polish');return}
  if(polishBusy)return;
  const src=currentTrack;
  if(trackClips(src).some(c=>c.polish&&!c.unpolished)){notify('This take was polished in an earlier session, so its original is gone. Record again to polish differently.');return}
  setPolishBusy(true);notify('Polishing vocal…');
  try{
   const opts={...POLISH_LEVELS[level]},clips:AudioClip[]=[];
   for(const c of trackClips(src)){
    await new Promise<void>(r=>window.setTimeout(r,0)); // let the UI paint between clips
    const base=c.unpolished||c.buffer;
    const polished=await polishVocalBuffer(engine.ctx,base,opts);
    clips.push({...c,buffer:polished,unpolished:base,polish:opts,polishLevel:level});
   }
   // Write back only to the same take. A take recorded while polish was running must not be overwritten.
   const firstId=trackClips(src)[0]?.id;
   updateTrack(src.id,t=>trackClips(t)[0]?.id===firstId?({...t,buffer:clips[0].buffer,clips,offsetMs:clips[0].offsetMs}):t);
   haptic.success();notify(`Vocal polish applied · ${level}`);
  }catch(e){haptic.error();notify(errorMessage(e,'Vocal polish could not process this recording'))}
  finally{setPolishBusy(false)}
 };
 const undoPolish=()=>{
  if(!currentTrack)return;
  const src=currentTrack;
  if(!trackClips(src).some(c=>c.polish)){return}
  if(trackClips(src).some(c=>!c.unpolished)){notify('The original of this take is no longer available');return}
  const clips=trackClips(src).map(c=>({...c,buffer:c.unpolished as AudioBuffer,unpolished:undefined,polish:undefined,polishLevel:undefined}));
  updateTrack(src.id,t=>({...t,buffer:clips[0].buffer,clips,offsetMs:clips[0].offsetMs}));
  haptic.tap();notify('Vocal polish removed');
 };
 /** Bakes the track's tuning and voice shift into its clips. Takes the track as an argument, so a card can bake the new settings in the same tap. */
 const bakeTrack=async(src:Track,strength:number,retuneMs?:number)=>{
  if(!src||src.kind==='beat'){notify('Select a vocal track first');return}
  const shift=src.voiceShift||0,run=++tuneRun.current;
  try{
   const processed:AudioClip[]=[];
   for(const c of trackClips(src)){
    const original=c.dry||c.unpolished||c.buffer;
    let buffer=original;
    if(strength>0)buffer=await autoTuneBuffer(engine.ctx,buffer,musicalKey.replace('♯','#'),musicalScale,strength,retuneMs??src.effects.pitch.retuneSpeedMs??55);
    if(shift)buffer=await pitchShiftBuffer(engine.ctx,buffer,shift);
    if(run!==tuneRun.current)return;
    const finalBuffer=c.polish?await polishVocalBuffer(engine.ctx,buffer,c.polish):buffer;
    processed.push({...c,buffer:finalBuffer,dry:original,unpolished:c.polish?buffer:undefined});
   }
   const firstId=trackClips(src)[0]?.id;
   updateTrack(src.id,t=>trackClips(t)[0]?.id===firstId?({...t,buffer:processed[0].buffer,clips:processed,offsetMs:processed[0].offsetMs}):t);
   notify(strength<=0&&!shift?'Auto Tune off':`Voice updated${strength>0?` · Auto Tune ${strength}%`:''}${shift?` · ${shift>0?'+':''}${shift} st`:''}`);
  }catch(e){if(run===tuneRun.current)notify(errorMessage(e,'Auto Tune could not process this recording'))}
 };
 const autoTune=async(strength=72,retuneMs?:number)=>{
  if(!currentTrack||currentTrack.kind==='beat'){notify('Select a vocal track before using Auto Tune');return}
  await bakeTrack(currentTrack,strength,retuneMs);
 };
 /** Choir Studio. Every harmony voice becomes its OWN track so each can be mixed, edited, muted or deleted on its own. A voice is rendered from
  *  the source clip with exactly the source's length and is time-locked to it (see harmonyVoiceBuffer), and it is placed at the source clip's
  *  own offset, so it starts and ends on the same sample as the original take. Several clips (a comped take) keep every clip's position. */
 const makeChoir=async()=>{
  if(harmonyRun.current)return;
  const src=currentTrack;
  if(!src||src.kind==='beat'||isEmptyTrack(src)){notify('Select a vocal take first');setShowChoir(false);return}
  const sourceClips=trackClips(src),projectId=project?.id,samples=sourceClips.reduce((a,c)=>a+c.buffer.length,0);
  const fits=Math.max(1,Math.floor(HARMONY_MEMORY_BYTES/(Math.max(1,samples)*4)));      // voices that fit in memory for this take length
  const count=Math.max(1,Math.min(harmonyCount,MAX_HARMONY_VOICES,fits)),voices=HARMONY_VOICES.slice(0,count);
  const key=musicalKey.replace('♯','#');
  harmonyRun.current=true;setHarmonyBusy({done:0,total:count});
  try{
   const rendered:AudioClip[][]=voices.map(()=>[]);
   for(let vi=0;vi<voices.length;vi++){
    const v=voices[vi],spec:HarmonyVoiceSpec=harmonyMode==='key'?{mode:'key',key,scale:musicalScale,degrees:v.degrees,octaves:v.octaves,semitones:v.semitones}:{mode:'fixed',semitones:v.semitones};
    for(const c of sourceClips)rendered[vi].push({id:uid(),buffer:await harmonyVoiceBuffer(engine.ctx,c.buffer,spec),offsetMs:c.offsetMs});
    setHarmonyBusy({done:vi+1,total:count});
   }
   if(projectRef.current?.id!==projectId)return;                      // the project was closed or switched while rendering
   const added=voices.map((v,vi)=>{
    const clips=rendered[vi],t=makeTrack(`${src.name} · ${v.name}`,'choir',clips[0].buffer,TRACK_COLORS[(vi+1)%TRACK_COLORS.length]);
    t.offsetMs=clips[0].offsetMs;t.clips=clips.length>1?clips:undefined;t.volume=v.volume;t.pan=v.pan;
    // Light per-track polish; the room comes from the shared reverb send so a big stack costs one reverb, not one per voice.
    t.effects={...defaultEffects(),compressor:{enabled:true,amount:32,mix:100,preset:'Vocal'},highpass:{enabled:true,amount:24,mix:100,preset:'Vocal rumble cut'}};t.sendReverb=30;
    return t;
   });
   // Voices go directly under the take they came from, in stack order.
   updateProject(p=>{const at=p.tracks.findIndex(t=>t.id===src.id),list=[...p.tracks];list.splice(at<0?0:at+1,0,...added);return{...p,tracks:list}});
   setSelected(added[0].id);
   notify(`${harmonyStackName(count)} ready: ${count} harmony track${count>1?'s':''} added${count<harmonyCount?` (limited to ${count} for this take length)`:''}`);
  }catch(e){notify('Harmony generation failed on this device. Try a shorter vocal take or fewer voices.')}
  finally{harmonyRun.current=false;setHarmonyBusy(null);setShowChoir(false)}
 };

  // Library tabs: a successful export files the project under Finished, the studio Save button under Unfinished.
 function markFinished(blob:Blob,ext:string){
  const id=project?.id;
  // Take the newest copy: the project may have been edited or closed while the file was encoding.
  const latest=projectRef.current?.id===id?projectRef.current:projectsRef.current.find(x=>x.id===id);
  if(!latest)return;
  const next={...latest,finished:true,mix:{blob,ext},updated:Date.now()};
  setProject(p=>p?.id===id?next:p);
  setProjects(l=>l.map(x=>x.id===id?next:x));
  saveProjectLocal(next).catch(()=>notify('Exported, but the app could not keep a copy for the Finished tab. Check free storage.'));
 }
 const downloadMix=async(p:Project)=>{
  if(!p.mix){notify('No saved audio. Reopen it in the studio and export again.');return}
  try{await downloadBlob(p.mix.blob,`${safeName(p.name)}.${p.mix.ext}`);notify('Song saved to your device')}
  catch{notify('Download did not finish')}
 };
 const saveFromStudio=async()=>{
  if(!project)return;
  const next={...project,finished:false,updated:Date.now()};
  setProject(next);
  try{await saveProjectLocal(next);notify('Saved to Unfinished projects')}
  catch{notify('Could not save this project on the device')}
 };

 const saveCurrentProject=async()=>{
  if(!project){notify('Open a project first');return}
  try{await saveProjectLocal(project);notify('Project saved to your library')}
  catch{notify('Could not save this project on the device')}
 };

// ---------- search ----------
 const searchItems:SearchItem[]=[
  ...(Object.keys(EFFECT_NAMES) as EffectKey[]).map(k=>({type:'Effect' as const,name:EFFECT_NAMES[k],detail:'Open effect controls',run:()=>{
   if(!project){notify('Create or open a project first');return}setScreen('fx');setEffectTab(k)}})),
  ...([['Project Library','library'],['Beat Library','beats'],['Settings','settings'],['Help & Tutorials','help']] as [string,Screen][]).map(([n,s])=>({type:'Page' as const,name:n,detail:'Open page',run:()=>setScreen(s)})),
  ...Object.keys(LEGAL).map(n=>({type:'Page' as const,name:n,detail:n==='FAQs'?'Help':'Legal',run:()=>showLegal(n)})),
 ];

 return{beatBusy,legalDoc,showLegal,closeLegal,deleteLocalData,deleteAccountAndData,renderProgress,cancelRender,engine,savingTake,user,authReady,authBusy,isPro,billing,signInGoogle,signOutGoogle,previewUrl,previewBlob,previewBuffer,haptics,toggleHaptics,exportBitDepth,setExportBitDepth,exportSampleRate,setExportSampleRate,exportFormat,setExportFormat,exportKbps,setExportKbps,exportBusy,previewBusy,masteringProfile,masteringProfiles:MASTERING_PROFILES,selectMasteringProfile,m4aOk,stemBusy,exportStems,premiumUsage,previewMix,exportMix,saveMix,shareMix,saveCurrentProject,polishTrack,undoPolish,polishBusy,canShareFiles,discardPreview,projects,project,screen,setScreen,menu,setMenu,selected,setSelected,armedTrackId,setArmedTrackId,recording,playing,preparingCount,monitorOn,modal,setModal,toast,query,setQuery,effectTab,setEffectTab,
  showEffects,setShowEffects,previewTrackId,showChoir,setShowChoir,harmonyCount,setHarmonyCount,harmonyMode,setHarmonyMode,harmonyBusy,showSearch,setShowSearch,showTuneSettings,setShowTuneSettings,musicalKey,musicalScale,setMusicalKey,setMusicalScale,loaded,fileRef,currentTrack,notify,run,autoKeyClip,paywall,setPaywall,
  saveFromStudio,newProject,openProject,goLibrary,renameProject,deleteProject,projectActions,saveTrackSettings,saveAllSettings,restoreTrackSettings,deleteSavedSettings,resetTrackSettings,resetAllTracks,
  toggleRecord,autoClean,autoCleanOn,setAutoCleanOn,addVoiceTrack,bakeTrack,addLayer,armTrack,togglePlay,playFromStart,autoBalance,toggleMonitor,ensureVoiceTrack,liveDb,setLiveDb,beginMixGesture,setTrackVolume,autoMixLevels,undo,redo,importFile,pickBeat,beatRef,exportProject,importProject,onFilePicked,setFx,updateTrack,updateProject,removeTrack,trackActions,previewTrack,mergeSelection,toggleMergeSelection,mergeSelectedTracks,trackClipboard,clipClipboard,copyClip,pasteClip,deleteClip,mergeClips,shiftClip,setClipFade,cropClipEnd,cropClipStart,resyncDelays,denoiseClip,deEssClip,pasteTrack,moveTrack,reorderTrack,applyPreset,addFxPreset,removeFxPreset,addEffect,removeEffects,setSubFx,addSubFx,removeSubFx,calibrateTiming,autoPolish,applyAudioEdit,splitTrack,moveClip,trimTrack,makeChoir,autoTune,searchItems};
}
export type Studio=ReturnType<typeof useStudio>;
