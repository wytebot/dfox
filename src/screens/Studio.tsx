import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {cardChange,cardRemove,type FxCard} from '../fxCards';
import type {CSSProperties,ReactNode,PointerEvent as ReactPointerEvent} from 'react';
import {perfTier,setAudioSafeMode,isAudioSafeMode,getLatencyMode,setLatencyMode,type LatencyMode,getFxMode,setFxMode,type FxMode,isHissGuard,setHissGuard,schedulerLookahead,maxDpr,uiStride,uiStress,reportFrame,resetFrameClock} from '../perf';
import {PanPopup} from '../components/PanCard';
import {SkipBack,ArrowLeft,ArrowRight,LoaderCircle,AudioLines,Download,Headphones,Layers,Menu,Mic2,MoreHorizontal,Music2,Pause,Play,Plus,RotateCcw,Save,Search,SlidersHorizontal,Sparkles,Volume2,VolumeX,Package,Copy,Move,Settings2,Clock3,Settings,AudioWaveform,Activity,ChevronDown,ArrowLeftRight,TrendingUp,Wand2,Trash2,Send,X,SlidersVertical,Crop} from 'lucide-react';
import {fxIcon} from '../fxIcons';
import type {Studio as StudioState} from '../useStudio';
import {haptic} from '../haptics';
import {IconButton,fastTap,Sheet,Control,Toggle,Waveform,Picker} from '../components/ui';
import MeterPanel from '../components/Meters';
import AutomationEditor from '../components/Automation';
import {EffectKey,EffectState,Track,presets,pitchSemitones,defaultEffects,retuneForStrength,trackSpan,trackClips,clipWindow,trackRate,isEmptyTrack,NUDGE_MIN,NUDGE_MAX,type EqBand} from '../audio';
import {VOCAL_PLUGINS} from '../plugins';
import {laneOf} from '../automation';
import {EFFECT_ART,EFFECT_ORDER,EFFECT_TAB,EFFECT_PRESETS,EFFECT_TITLE,AMOUNT_LABEL,PRESET_AMOUNT,HARMONY_VOICES,MAX_HARMONY_VOICES,harmonyStackName,TRACK_COLORS,fmtTime,FX_GROUP,FX_CATEGORIES,categoryOf,presetImage,asScale,SUB_FX,subFxDef,subFxValue,activeSubFx,isSubFx,type SubFxKey} from '../lib';

const panFmt=(v:number)=>v===0?'Center':v<0?`L ${-v}`:`R ${v}`;
const nudgeFmt=(v:number)=>`${v>0?'+':''}${v} ms`;
const semi=(t:Track)=>t.pitchSemitones||0;
/** Anything that can sit in the dock: a whole effect, or a sub-effect with its own slider (Mud cut, Presence, Air, sends). */
type DockKey=EffectKey|SubFxKey;
type SavedVocalPreset={id:string;name:string;effects:Track['effects'];plugins?:Track['plugins']};
const dockTitle=(k:DockKey)=>isSubFx(k)?subFxDef(k).title:EFFECT_TITLE[k];
const dockTab=(k:DockKey)=>isSubFx(k)?subFxDef(k).tab:EFFECT_TAB[k];
const dockArt=(k:DockKey)=>isSubFx(k)?subFxDef(k).art:EFFECT_ART[k];

const VOCAL_PACK_GROUPS=[
 {label:'Starter',names:['Hard Tune','Natural Tune','Big Chorus','Super Vocoder','Clean']},
 {label:'Modern Rap & Trap',names:['World Wide','Triple Double','Big Fella','Shadow Bass','Light Distortion','Cranked']},
 {label:'Afrobeats & Amapiano',names:['Afro Hit','Log Drum Pocket','Afro Soul']},
 {label:'Melodic R&B & Harmonies',names:['Silk Smooth','Lush Seventh','Star Duet','Warm Choir']},
 {label:'Talkbox & Electronic',names:['Classic Synth','Fat Saw','Future Bot']},
 {label:'Character & Lo-Fi',names:['High Pitch','Baby Voice','Behind You','Vinyl Tape','Telephone','Space Echo']},
];
function applyQuickVocalPack(s:StudioState,track:Track,name:string){
 const fx=defaultEffects();
 const put=(key:EffectKey,patch:Partial<EffectState>)=>{fx[key]={...fx[key],...patch,enabled:true}};
 let pitch=0,retune=18,comp:string|undefined,compAmount=0,eq:string|undefined,bass=0,bassPreset='Warmth',chorus=0,sat=0,stereo=0,rev:string|undefined,revAmount=0,revMix=16,echo='8th note bounce',echoAmount=0,echoMix=0,exciter=0,character:EffectKey|undefined,characterAmount=0,transpose=0;
 switch(name){
  case 'Hard Tune':pitch=98;retune=2;break;
  case 'Natural Tune':pitch=68;retune=34;comp='Pop';compAmount=42;revAmount=18;break;
  case 'Big Chorus':pitch=72;chorus=82;stereo=58;rev='Large hall';revAmount=44;revMix=26;break;
  case 'Super Vocoder':pitch=100;retune=2;comp='Blasted';compAmount=88;character='ringRobot';characterAmount=82;exciter=55;break;
  case 'World Wide':pitch=78;stereo=82;chorus=28;exciter=68;rev='Medium room';break;
  case 'Triple Double':pitch=80;comp='Rap';compAmount=68;chorus=78;stereo=48;bass=54;break;
  case 'Big Fella':pitch=82;comp='Rap';compAmount=72;bass=92;bassPreset='Deep bass';sat=38;eq='Deep & clear';break;
  case 'Shadow Bass':pitch=78;comp='Rap';compAmount=70;bass=84;bassPreset='Massive deep';echo='Slapback';echoAmount=24;eq='Deep & clear';break;
  case 'Light Distortion':pitch=76;comp='Rap';compAmount=64;sat=68;eq='Brightness';break;
  case 'Cranked':pitch=98;retune=2;comp='Blasted';compAmount=92;bass=58;sat=45;eq='Brightness';break;
  case 'Afro Hit':pitch=82;comp='Pop';compAmount=58;bass=66;bassPreset='Deep bass';echo='8th note bounce';echoAmount=44;echoMix=20;exciter=42;rev='Small club';break;
  case 'Log Drum Pocket':pitch=82;comp='Rap';compAmount=62;bass=70;bassPreset='Deep bass';eq='Low and high boost';echo='8th note bounce';echoAmount=34;break;
  case 'Afro Soul':pitch=70;comp='Pop';compAmount=42;bass=56;sat=30;rev='Large hall';revAmount=60;revMix=32;break;
  case 'Silk Smooth':pitch=62;retune=42;comp='Pop';compAmount=40;eq='Vocal clarity';bass=48;rev='Large hall';revAmount=52;revMix=30;break;
  case 'Lush Seventh':pitch=72;chorus=66;stereo=64;rev='Large hall';revAmount=55;revMix=28;break;
  case 'Star Duet':pitch=76;chorus=72;stereo=55;echo='Ping-pong';echoAmount=42;echoMix=24;rev='Medium room';break;
  case 'Warm Choir':pitch=70;chorus=60;stereo=42;rev='Cathedral';revAmount=58;revMix=25;break;
  case 'Classic Synth':pitch=100;retune=3;character='ringBell';characterAmount=52;exciter=55;comp='Blasted';compAmount=78;break;
  case 'Fat Saw':pitch=98;retune=2;character='ringRobot';characterAmount=42;exciter=78;sat=38;break;
  case 'Future Bot':pitch=100;retune=2;character='ringRobot';characterAmount=92;comp='Blasted';compAmount=88;break;
  case 'High Pitch':pitch=100;retune=2;transpose=15;eq='Brightness';break;
  case 'Baby Voice':pitch=94;retune=5;transpose=9;eq='Brightness';chorus=18;break;
  case 'Behind You':pitch=72;eq='Behind you';character='autopan';characterAmount=68;stereo=58;rev='Large hall';revAmount=66;revMix=44;break;
  case 'Vinyl Tape':pitch=60;character='lofitape';characterAmount=55;put('vinyl',{amount:38,mix:32,preset:'Dusty record'});sat=32;break;
  case 'Telephone':pitch=0;eq='Telephone';comp='Pop';compAmount=55;revAmount=0;break;
  case 'Space Echo':pitch=75;echo='Ping-pong';echoAmount=72;echoMix=34;rev='Large hall';revAmount=46;stereo=70;break;
 }
 if(name==='Clean'){
  s.updateTrack(track.id,t=>({...t,effects:defaultEffects(),plugins:undefined,fxPresets:['Clean'],manualFx:[],pitchSemitones:0}));
  void s.autoTune(0,retune);s.notify('Clean vocal chain applied');return;
 }
 if(pitch>0)put('pitch',{strength:pitch,retuneSpeedMs:retune,mix:100,preset:pitch>=90?'Hard Tune':'Natural'});
 if(comp)put('compressor',{preset:comp,amount:compAmount});
 if(eq)put('eq',{preset:eq,amount:eq==='Telephone'||eq==='Behind you'?85:56});
 if(bass>0)put('bass',{preset:bassPreset,amount:bass,mix:100});
 if(chorus>0)put('chorus',{preset:'Wide chorus',amount:chorus,mix:Math.min(60,chorus*.55)});
 if(sat>0)put('saturation',{preset:'Warm tape',amount:sat,mix:26});
 if(stereo>0)put('stereo',{preset:'Wide vocal',amount:stereo,mix:stereo});
 if(revAmount>0&&rev)put('reverb',{preset:rev,amount:revAmount,mix:revMix});
 if(echoAmount>0)put('echo',{preset:echo,amount:echoAmount,mix:echoMix,timeMs:echo==='Slapback'?110:echo==='Ping-pong'?360:240,feedback:28});
 if(exciter>0)put('exciter',{preset:'Air lift',amount:exciter,mix:28});
 if(character&&character!=='vinyl')put(character,{preset:character==='ringRobot'?'Robot voice':character==='ringBell'?'Metallic bell':character==='autopan'?'Smooth sweep':'Warm cassette',amount:characterAmount,mix:character==='autopan'?100:55});
 s.updateTrack(track.id,t=>({...t,effects:fx,plugins:undefined,fxPresets:[name],manualFx:[],pitchSemitones:transpose}));
 if(pitch>0)void s.autoTune(pitch,retune);
 s.notify(`${name} applied to ${track.name}`);
}

/** Passive fade curve drawn on the clip. It follows the In/Out sliders live; there is nothing to grab on the clip itself. */
function ClipFadeCurve({clip}:{clip:import('../audio').AudioClip}){
 const ms=Math.max(1,clipWindow(clip).seconds*1000),fi=Math.max(0,Math.min(ms,clip.fadeInMs||0)),fo=Math.max(0,Math.min(ms-fi,clip.fadeOutMs||0));
 if(!fi&&!fo)return null;
 const l=fi/ms*100,r=100-fo/ms*100;
 return <div className="clip-fade-control" aria-hidden="true"><svg className="clip-fade-curves" viewBox="0 0 100 100" preserveAspectRatio="none">
  {fi>0&&<><polygon className="clip-fade-shade" points={`0,0 0,100 ${l},0`}/><path d={`M 0 100 L ${l} 0`}/></>}
  {fo>0&&<><polygon className="clip-fade-shade" points={`100,0 100,100 ${r},0`}/><path d={`M ${r} 0 L 100 100`}/></>}
 </svg></div>;
}

/** Fade panel: In and Out sliders in milliseconds ("Off" at 0). Non-destructive, heard and drawn live; Done closes it. */
function FadePanel({s,tool,onClose}:{s:StudioState;tool:{trackId:string;clipId:string;rect?:{left:number;top:number;width:number;height:number}};onClose:()=>void}){
 const t=s.project?.tracks.find(x=>x.id===tool.trackId);
 const clip=t?trackClips(t).find(c=>c.id===tool.clipId):undefined;
 if(!t||!clip)return null;
 const max=Math.max(10,Math.min(2000,Math.floor(clipWindow(clip).seconds*1000))),fi=clip.fadeInMs||0,fo=clip.fadeOutMs||0;
 const r=tool.rect,h=96,vh=typeof window==='undefined'?800:window.innerHeight;
 let top=r?r.top-h-4:80;if(r&&top<64)top=Math.min(vh-h-12,r.top+r.height+4);
 const row=(edge:'in'|'out',label:string,v:number)=><label className="fade-col"><span className="fade-label">{label}</span><output className="fade-val">{v>0?`${v}ms`:'Off'}</output>
  <input type="range" min={0} max={max} step={1} value={Math.min(v,max)} aria-label={`Fade ${label.toLowerCase()} length`} onChange={e=>s.setClipFade(tool.trackId,tool.clipId,edge,Number(e.target.value))}/></label>;
 return <div className="fade-panel" role="dialog" aria-label="Fade" style={{top:Math.max(12,top)}}>
  <div className="fade-head"><b>Fade</b><button type="button" className="fade-done" onClick={onClose}>Done</button></div>
  <div className="fade-cols">{row('in','In',fi)}{row('out','Out',fo)}</div>
 </div>;
}

export default function Studio({s}:{s:StudioState}){
 const [fxCard,setFxCard]=useState<string|null>(null);
 const [mixerOpen,setMixerOpen]=useState(false);
 const [addOpen,setAddOpen]=useState(false);
 const [fxSel,setFxSel]=useState<DockKey[]>([]);
 const [vocalPresetOpen,setVocalPresetOpen]=useState(false);
 const [savedVocalPresets,setSavedVocalPresets]=useState<SavedVocalPreset[]>(()=>{try{const v=JSON.parse(localStorage.getItem('dfox.vocal-presets')||'[]');return Array.isArray(v)?v as SavedVocalPreset[]:[]}catch{return[]}});
 useEffect(()=>{try{localStorage.setItem('dfox.vocal-presets',JSON.stringify(savedVocalPresets))}catch{s.notify('Could not save custom vocal presets on this device')}},[savedVocalPresets]);
 const [vocalPanelExpanded,setVocalPanelExpanded]=useState(false);
 const [proTweaksOpen,setProTweaksOpen]=useState(false);
 const [vocalNodeTab,setVocalNodeTab]=useState<'fx'|'compressor'|'eq'|'echo'|'reverb'>('fx');
 const vocalTuneTimer=useRef<number|undefined>(undefined);
 useEffect(()=>{setFxCard(null);setFxSel([])},[s.currentTrack?.id]);
 const p=s.project;
 const tracks=p?.tracks||[];
 const hasTracks=tracks.some(t=>!isEmptyTrack(t));
 const lyricSheets=p?.lyricsSheets||[];
 const activeLyricsSheet=lyricSheets.find(x=>x.id===(selectedLyricsSheetId||p?.selectedLyricsSheetId))||lyricSheets[0];
 useEffect(()=>{setSelectedLyricsSheetId(p?.selectedLyricsSheetId||p?.lyricsSheets?.[0]?.id||'');setLyrics(p?.lyricsSheets?.find(x=>x.id===(p?.selectedLyricsSheetId||p?.lyricsSheets?.[0]?.id))?.content||'')},[p?.id,p?.selectedLyricsSheetId]);
 const displayTracks=[...tracks.filter(t=>t.kind!=='beat'),...tracks.filter(t=>t.kind==='beat')];
 const len=useMemo(()=>{const m=Math.max(0,...tracks.map(t=>trackSpan(t).end));return Math.max(10,Math.ceil(m/5)*5)},[tracks]);
 const [pxPerSecond,setPxPerSecond]=useState(52);
 const lead=0;
 const centerPx=useRef(0),anchorX=useRef(0),dragHead=useRef(false);
 const [meterOpen,setMeterOpen]=useState(()=>{try{return localStorage.getItem('dfox.meters')==='1'}catch{return false}});
 const toggleMeters=()=>setMeterOpen(v=>{const n=!v;try{localStorage.setItem('dfox.meters',n?'1':'0')}catch{/* storage unavailable */}return n});
 const [lyricsMode,setLyricsMode]=useState(false);
 const [settingsOpen,setSettingsOpen]=useState(false);
 const [bpm,setBpm]=useState(()=>{try{return Math.max(40,Math.min(240,Number(localStorage.getItem('dfox.bpm'))||120))}catch{return 120}});
 const [gridOn,setGridOn]=useState(()=>{try{return localStorage.getItem('dfox.grid')==='1'}catch{return false}});
 const [snapOn,setSnapOn]=useState(()=>{try{return localStorage.getItem('dfox.snap')==='1'}catch{return false}});
 const [metroVolume,setMetroVolume]=useState(()=>{try{return Math.max(0,Math.min(100,Number(localStorage.getItem('dfox.metro-volume'))||0))}catch{return 0}});
 const [wavDefault,setWavDefault]=useState(()=>{try{return localStorage.getItem('dfox.wav-default')==='1'}catch{return false}});
 const [safeMode,setSafeMode]=useState(()=>isAudioSafeMode());
 const [hissGuard,setHissGuardState]=useState(()=>isHissGuard());
 const [fxMode,setFxModeState]=useState<FxMode>(()=>getFxMode());
 const chooseFxMode=(m:FxMode)=>{setFxModeState(m);setFxMode(m);s.notify(m==='smooth'?'Smooth effects mode on. Restart the app for the best result.':'Smooth effects mode off.')};
 const [latencyMode,setLatencyModeState]=useState<LatencyMode>(()=>getLatencyMode());
 const chooseLatency=(m:LatencyMode)=>{setLatencyModeState(m);setLatencyMode(m);s.notify(`Latency: ${m==='lowest'?'Lowest latency':m==='stable'?'Most stable':'Balanced'}. Restart the app to apply.`)};
 const [latencyMs,setLatencyMs]=useState(()=>{try{return Number(localStorage.getItem('dfox.latency-ms'))||0}catch{return 0}});
 const [tapTimes,setTapTimes]=useState<number[]>([]);
 const metroRef=useRef<{timer:number;next:number;beat:number}>({timer:0,next:0,beat:0});
 const persist=(key:string,value:string)=>{try{localStorage.setItem(key,value)}catch{s.notify('Could not persist this setting on this device')}};
 // Beat-synced delays follow this tempo (the metronome and grid use it too).
 useEffect(()=>{s.resyncDelays(bpm)},[bpm]);   // eslint-disable-line react-hooks/exhaustive-deps
 const snapTime=(sec:number)=>snapOn?Math.max(0,Math.round(sec*bpm/60*4)/(bpm/60*4)):Math.max(0,sec);
 const tapTempo=()=>{const now=performance.now(),recent=[...tapTimes.filter(t=>now-t<4000),now];setTapTimes(recent);if(recent.length>=2){const gaps=recent.slice(1).map((t,i)=>t-recent[i]).filter(x=>x>250&&x<2000);if(gaps.length){const next=Math.round(Math.max(40,Math.min(240,60000/(gaps.reduce((a,b)=>a+b,0)/gaps.length))));setBpm(next);persist('dfox.bpm',String(next))}}};
 useEffect(()=>{if(!(s.recording||s.playing)||metroVolume<=0){if(metroRef.current.timer)window.clearInterval(metroRef.current.timer);metroRef.current.timer=0;return}const ctx=s.engine.ctx;if(!ctx)return;let next=ctx.currentTime+.04;const interval=60/bpm,look=schedulerLookahead();const tick=()=>{const now=ctx.currentTime;while(next<now+look){const osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=metroRef.current.beat%4===0?1200:850;gain.gain.setValueAtTime(Math.max(.0001,metroVolume/100*.12),next);gain.gain.exponentialRampToValueAtTime(.0001,next+.035);osc.connect(gain);gain.connect(ctx.destination);osc.start(next);osc.stop(next+.04);metroRef.current.beat++;next+=interval}};metroRef.current.timer=window.setInterval(tick,look>.2?50:25);return()=>{if(metroRef.current.timer)window.clearInterval(metroRef.current.timer);metroRef.current.timer=0}},[s.recording,s.playing,metroVolume,bpm,s.engine]);
 useEffect(()=>()=>{if(metroRef.current.timer)window.clearInterval(metroRef.current.timer)},[]);
 const [lyrics,setLyrics]=useState('');
 const [selectedLyricsSheetId,setSelectedLyricsSheetId]=useState('');
 const [selectedClipId,setSelectedClipId]=useState<string|undefined>(undefined);
 const [selectedClipIds,setSelectedClipIds]=useState<string[]>([]);
 const [cropMode,setCropMode]=useState(false);
 // Crop: drag a clip's white edge handles. While dragging, `v` is the new clip length (right edge) or the new clip start time (left edge), in timeline seconds; it is applied when the finger lifts.
 const [cropDrag,setCropDrag]=useState<{clipId:string;edge:'start'|'end';v:number}|null>(null);
 const cropGesture=useRef<{edge:'start'|'end';x:number;sx:number;v0:number;min:number;max:number;v:number;px:number}|null>(null);
 const cropRaf=useRef(0);
 const cropPreviewRaf=useRef(0);
 const cropPreviewPending=useRef<{clipId:string;edge:'start'|'end';v:number}|null>(null);
 const stopCropScroll=()=>{if(cropRaf.current)cancelAnimationFrame(cropRaf.current);cropRaf.current=0};
 const applyCrop=(clipId:string)=>{
  const g=cropGesture.current;if(!g)return;
  const dx=(g.px-g.x)+((timelineScrollRef.current?.scrollLeft||0)-g.sx);
  g.v=Math.max(g.min,Math.min(g.max,g.v0+dx/pxPerSecond));
  cropPreviewPending.current={clipId,edge:g.edge,v:g.v};
  // Pointer events can arrive faster than React can paint. Coalesce previews to one
  // state update per animation frame so the waveform/timeline never rerenders per event.
  if(!cropPreviewRaf.current)cropPreviewRaf.current=requestAnimationFrame(()=>{
   cropPreviewRaf.current=0;
   const pending=cropPreviewPending.current;
   if(pending&&cropGesture.current)setCropDrag(pending);
  });
 };
 // Holding a crop handle near a screen edge scrolls the timeline, faster the closer the finger is to the edge.
 const startCropScroll=(clipId:string)=>{
  stopCropScroll();let last=performance.now();
  const step=(now:number)=>{
   const g=cropGesture.current,sc=timelineScrollRef.current;
   if(!g||!sc){cropRaf.current=0;return}
   const dt=Math.min(50,Math.max(0,now-last))/1000;last=now;
   const r=sc.getBoundingClientRect(),zone=64,full=16,moved=g.px-g.x;
   const depth=(d:number)=>Math.max(0,Math.min(1,(zone-d)/(zone-full)));
   // Only scroll toward the side the finger was dragged to, so grabbing a handle that sits at an edge does not jump.
   const dir=moved>4&&depth(r.right-g.px)>0?1:moved<-4&&depth(g.px-r.left)>0?-1:0;
   if(dir){
    const k=depth(dir>0?r.right-g.px:g.px-r.left);
    // Stop at the crop limit so the view does not run past the handle.
    const room=Math.max(0,(dir>0?g.max-g.v:g.v-g.min)*pxPerSecond);
    const dist=Math.min(room,(180+1020*k*k)*dt),before=sc.scrollLeft;
    if(dist>0){sc.scrollLeft=Math.max(0,before+dir*dist);if(sc.scrollLeft!==before)applyCrop(clipId)}
   }
   cropRaf.current=requestAnimationFrame(step);
  };
  cropRaf.current=requestAnimationFrame(step);
 };
 useEffect(()=>()=>{stopCropScroll();if(cropPreviewRaf.current)cancelAnimationFrame(cropPreviewRaf.current)},[]);
 const cropDown=(e:ReactPointerEvent<HTMLDivElement>,edge:'start'|'end',trackId:string,clipId:string,v0:number,min:number,max:number)=>{
  e.preventDefault();e.stopPropagation();
  if(s.engine.playing||s.engine.recording){s.notify('Pause to crop clips');return}
  e.currentTarget.setPointerCapture(e.pointerId);
  cropGesture.current={edge,x:e.clientX,sx:timelineScrollRef.current?.scrollLeft||0,v0,min,max,v:v0,px:e.clientX};
  startCropScroll(clipId);
  setCropDrag({clipId,edge,v:v0});setSelectedClipId(clipId);s.setSelected(trackId);setClipMenu(null);
 };
 const cropMove=(e:ReactPointerEvent<HTMLDivElement>,clipId:string)=>{
  const g=cropGesture.current;if(!g)return;e.preventDefault();e.stopPropagation();
  g.px=e.clientX;applyCrop(clipId);
 };
 const cropUp=(e:ReactPointerEvent<HTMLDivElement>,trackId:string,clipId:string)=>{
  e.stopPropagation();stopCropScroll();if(cropPreviewRaf.current){cancelAnimationFrame(cropPreviewRaf.current);cropPreviewRaf.current=0}cropPreviewPending.current=null;const g=cropGesture.current;cropGesture.current=null;setCropDrag(null);
  if(!g||Math.abs(g.v-g.v0)<=.01)return;
  if(g.edge==='end')s.cropClipEnd(trackId,clipId,g.v);else s.cropClipStart(trackId,clipId,g.v);
 };

 const [clipMergeTrackId,setClipMergeTrackId]=useState<string|undefined>(undefined);
 const [clipMenu,setClipMenu]=useState<{trackId:string;clipId:string;rect:{left:number;top:number;width:number;height:number}}|null>(null);
 const [clipTool,setClipTool]=useState<{kind:'shift'|'fade'|'denoise'|'deess';trackId:string;clipId:string;rect?:{left:number;top:number;width:number;height:number}}|null>(null);
 const pinch=useRef<number|null>(null);
 const timelineWidth=Math.max(560,(len+20)*pxPerSecond);
 const tick=len<=40?5:len<=120?15:30;
 const ticks=useMemo(()=>{const a:number[]=[];for(let t=0;t<=len;t+=tick)a.push(t);return a},[len,tick]);

 const timeRef=useRef<HTMLSpanElement>(null),headRef=useRef<HTMLDivElement>(null),meterRef=useRef<HTMLDivElement>(null),timelineScrollRef=useRef<HTMLDivElement>(null);
 const userScrollAt=useRef(0),vwCache=useRef(0);
 const menuScroll0=useRef<{x:number;y:number}|null>(null);
 const holdTimer=useRef<number|undefined>(undefined),longPressed=useRef(false);
 const clipGesture=useRef<{id:string;clipId?:string;mode:'move'|'left'|'right';startX:number;offset:number;duration:number;moved:boolean;lifted?:boolean;t0:number;sx:number;sy:number;lastX?:number;dx?:number}|null>(null);
 const rowDown=useRef({x:0,y:0}),edgeRaf=useRef(0),liveRef=useRef<HTMLCanvasElement>(null);
 // Lifted clip follows the finger AND the timeline scroll, so dragging to the screen edge carries it along.
 const applyLift=(g:NonNullable<typeof clipGesture.current>,el:HTMLElement)=>{
  const sc=timelineScrollRef.current;
  const dx=((g.lastX??g.startX)-g.startX)+((sc?.scrollLeft||0)-g.sx);
  const cdx=Math.max((-1000-g.offset)/1000*pxPerSecond,Math.min((600000-g.offset)/1000*pxPerSecond,dx));
  g.dx=cdx;el.style.transform=`translateX(${cdx}px)`;
 };
 const stopEdge=()=>{if(edgeRaf.current)cancelAnimationFrame(edgeRaf.current);edgeRaf.current=0};
 const startEdge=(el:HTMLElement)=>{
  stopEdge();
  const tick=()=>{
   const g=clipGesture.current,sc=timelineScrollRef.current;
   if(!g||!g.lifted||!sc){edgeRaf.current=0;return}
   const r=sc.getBoundingClientRect(),x=g.lastX??g.startX,left=r.left+104,right=r.right,zone=48;
   let v=0;if(x<left+zone)v=-Math.min(1,(left+zone-x)/zone)*14;else if(x>right-zone)v=Math.min(1,(x-(right-zone))/zone)*14;
   if(v&&g.moved){const before=sc.scrollLeft;sc.scrollLeft=Math.max(0,before+v);if(sc.scrollLeft!==before)applyLift(g,el)}
   edgeRaf.current=requestAnimationFrame(tick);
  };
  edgeRaf.current=requestAnimationFrame(tick);
 };
 useEffect(()=>()=>{if(edgeRaf.current)cancelAnimationFrame(edgeRaf.current)},[]);
 useEffect(()=>{const sc=timelineScrollRef.current;if(sc)sc.scrollLeft=Math.max(0,s.engine.headSec*pxPerSecond-anchorX.current)},[pxPerSecond,s.engine]);
 const moveHead=(clientX:number)=>{
  const sc=timelineScrollRef.current;if(!sc)return;
  const x=clientX-sc.getBoundingClientRect().left-104,vw=sc.clientWidth-104;
  if(x<28&&sc.scrollLeft>0)sc.scrollLeft=Math.max(0,sc.scrollLeft-16);else if(x>vw-28)sc.scrollLeft+=16;
  s.engine.headSec=snapTime((Math.max(0,Math.min(vw,x))+sc.scrollLeft)/pxPerSecond);
 };
 useEffect(()=>{
  const el=timelineScrollRef.current;if(!el)return;
  const f=()=>{centerPx.current=0;vwCache.current=Math.max(60,el.clientWidth-104)};f();
  const ro=new ResizeObserver(f);ro.observe(el);return()=>ro.disconnect();
 },[p?.id,lyricsMode]);
 useEffect(()=>{
  const e=s.engine;let raf=0,frameNo=0,lastHeadX=NaN,lastCropHead=-1,lastTxt='',lastMeter=-1,lastPeaks=-1,lastScroll=-1,lastW=0;
  const dprCap=maxDpr();
  resetFrameClock();
  // The playhead moves with a GPU transform (no layout per frame); `left` is pinned to 0 and the transform carries the offset.
  if(headRef.current)headRef.current.style.left='0px';
  const frame=(now:number)=>{
   frameNo++;reportFrame(now);const live=e.recording||e.playing,sc=timelineScrollRef.current;
   // The white line can sit anywhere: drag it, or tap the ruler / an empty lane spot. While playing or recording the tracks scroll
   // under it so it stays where you put it; while stopped it simply marks the position and scrolls with the tracks.
   // The viewport width comes from a ResizeObserver cache, so this loop never forces a layout just to read clientWidth.
   const vw=sc?(vwCache.current||Math.max(60,sc.clientWidth-104)):300;let t:number,xh:number;
   if(e.playing)t=e.position();
   else if(e.recording)t=e.recordFrom+(performance.now()-e.recordStart)/1000;
   else t=e.headSec;
   t=Math.max(0,t);e.headSec=t;
   if(live&&sc){const A=Math.min(Math.max(anchorX.current,Math.min(vw*.35,140)),vw*.6),target=Math.max(0,t*pxPerSecond-A);if(Math.abs(sc.scrollLeft-target)>.5)sc.scrollLeft=target;xh=t*pxPerSecond-target}
   else{xh=t*pxPerSecond-(sc?sc.scrollLeft:0);anchorX.current=Math.max(0,Math.min(vw,xh))}
   xh=Math.max(0,Math.min(vw,xh));
   // Only touch the DOM when something moved: an idle studio costs almost nothing per frame.
   if(headRef.current&&xh!==lastHeadX){lastHeadX=xh;headRef.current.style.transform=`translate3d(${104+xh}px,0,0)`}
   if(frameNo%uiStride()!==0){raf=requestAnimationFrame(frame);return}
   if(timeRef.current){const txt=fmtTime(t);if(txt!==lastTxt){lastTxt=txt;timeRef.current.textContent=txt}}
   if(meterRef.current){const lv=live||s.monitorOn?Math.round(e.level()*100)/100:0;if(lv!==lastMeter){lastMeter=lv;meterRef.current.style.transform=`scaleX(${lv})`}}
   const cv=liveRef.current;
   if(cv&&sc&&(e.recording||e.savingTake)){
    const dpr=Math.min(dprCap,window.devicePixelRatio||1),w=Math.max(1,Math.round(vw)),h=Math.max(1,cv.parentElement?.clientHeight||60);
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);cv.style.width=`${w}px`;cv.style.height=`${h}px`;lastPeaks=-1}
    const peaks=e.livePeaks;
    // Redraw only when new audio peaks arrived or the view scrolled.
    if(peaks.length!==lastPeaks||sc.scrollLeft!==lastScroll||w!==lastW||e.savingTake){
     lastPeaks=peaks.length;lastScroll=sc.scrollLeft;lastW=w;
     cv.style.left=`${sc.scrollLeft}px`;
     const g=cv.getContext('2d');
     if(g){
      g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
      const start=e.liveStartSec??e.recordFrom,pps=e.ctx.sampleRate/e.livePeakStep,x0=Math.max(0,start*pxPerSecond-sc.scrollLeft),x1=Math.min(w,t*pxPerSecond-sc.scrollLeft);
      if(x1>x0){g.fillStyle='rgba(255,59,48,.16)';g.fillRect(x0,0,x1-x0,h)}
      g.fillStyle='#ff3b30';const mid=h/2,step=perfTier()==='low'||uiStress()>0?4:2;
      for(let x=0;x<w;x+=step){
       const ts=(sc.scrollLeft+x)/pxPerSecond-start,te=(sc.scrollLeft+x+step)/pxPerSecond-start;
       if(te<0||ts>t-start)continue;
       const i0=Math.max(0,Math.floor(ts*pps)),i1=Math.min(peaks.length-1,Math.max(i0,Math.floor(te*pps)));
       let m=0;for(let i=i0;i<=i1;i++)if(peaks[i]>m)m=peaks[i];
       const bh=Math.max(1.5,Math.min(1,m*3)*(h-16));g.fillRect(x,mid-bh/2,step-.5,bh);
      }
     }
    }
   }
   raf=requestAnimationFrame(frame);
  };
  frame(performance.now());return()=>cancelAnimationFrame(raf);
 },[s.engine,len,s.monitorOn,pxPerSecond]);

 useEffect(()=>{
  if(!clipMenu)return;
  const outside=(e:PointerEvent)=>{const t=e.target as HTMLElement;if(!t.closest('.clip-menu,.clip'))setClipMenu(null)};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')setClipMenu(null)};
  window.addEventListener('pointerdown',outside);window.addEventListener('keydown',key);
  return()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',key)};
 },[clipMenu]);
 if(!p)return null;
 const cur=s.currentTrack;
 return <main className="page studio" onClick={e=>{const target=e.target as HTMLElement;if(!target.closest('button,input,textarea,select,.mixer-card,.track-row,.track-info,.track-lane,.clip,.track-buttons,.track-more'))s.setSelected(null)}}>
  <header className="topbar studio-top reference-top">
   <IconButton label="Back to projects" onClick={s.goLibrary}><ArrowLeft/></IconButton>
   <div className="studio-mode-switch"><button type="button" className={lyricsMode?'mode-active':''} aria-label="Lyrics Studio" aria-pressed={lyricsMode} onClick={()=>setLyricsMode(true)}><Mic2 size={15}/><span>Lyrics</span></button><button type="button" className={!lyricsMode?'mode-active':''} aria-label="Main Timeline Studio" aria-pressed={!lyricsMode} onClick={()=>setLyricsMode(false)}><AudioWaveform size={15}/><span>Studio</span></button></div>
   <div className="top-actions"><IconButton label="Save project" onClick={()=>{void s.saveFromStudio()}}><Save/></IconButton><IconButton label="Level meters and key" pressed={meterOpen} onClick={toggleMeters}><Activity/></IconButton><IconButton label="Studio settings" onClick={()=>setSettingsOpen(true)}><Settings/></IconButton></div>
  </header>


  <section className="transport-readout" aria-label="Transport">
   <span ref={timeRef} className={`time ${s.recording?'rec':''}`}>00:00.0</span>
   <div className="meter" aria-hidden="true"><div ref={meterRef}/></div>
   {s.recording&&<span className="rec-badge">● REC</span>}
   {s.preparingCount>0&&<span className="prep-badge" role="status">Preparing {s.preparingCount}…</span>}
  </section>
  {meterOpen&&<MeterPanel engine={s.engine}/>}

  {!lyricsMode&&<section className={`timeline ${gridOn?'grid-visible':''} ${cropMode?'crop-on':''}`} aria-label="Timeline" onTouchStart={e=>{if(e.touches.length===2)pinch.current=Math.abs(e.touches[0].clientX-e.touches[1].clientX)}} onTouchMove={e=>{if(e.touches.length===2&&pinch.current!==null){const d=Math.abs(e.touches[0].clientX-e.touches[1].clientX);if(Math.abs(d-pinch.current)>18){setPxPerSecond(v=>Math.max(20,Math.min(120,v*(d>pinch.current! ? 1.08:.92))));pinch.current=d}}}} onTouchEnd={()=>{pinch.current=null}} style={{'--info-w':'104px','--timeline-width':`${timelineWidth}px`,'--lead':`${lead}px`,'--grid-step':`${Math.max(4,pxPerSecond*60/bpm/4)}px`} as CSSProperties}>
   <div ref={headRef} className="playhead-fixed" aria-hidden="true" onPointerDown={e=>{if(s.engine.playing||s.engine.recording)return;e.preventDefault();e.stopPropagation();(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);dragHead.current=true;moveHead(e.clientX)}} onPointerMove={e=>{if(dragHead.current)moveHead(e.clientX)}} onPointerUp={()=>{dragHead.current=false}} onPointerCancel={()=>{dragHead.current=false}}/>
   <div className="timeline-x" ref={timelineScrollRef} onTouchStart={e=>{const el=e.currentTarget;menuScroll0.current={x:el.scrollLeft,y:el.scrollTop}}} onScroll={e=>{const el=e.currentTarget,b=menuScroll0.current;if(b&&(Math.abs(el.scrollLeft-b.x)>28||Math.abs(el.scrollTop-b.y)>28))setClipMenu(m=>m?null:m)}} onTouchMove={()=>{userScrollAt.current=performance.now()}} onWheel={e=>{userScrollAt.current=performance.now();if(Math.abs(e.deltaX)+Math.abs(e.deltaY)>40)setClipMenu(m=>m?null:m)}}>
   <div className="ruler" style={{width:timelineWidth+124+lead}}><div className="ruler-spacer"/><div className="ruler-scale" style={{width:timelineWidth}} onClick={e=>{if(s.engine.playing||s.engine.recording)return;const r=e.currentTarget.getBoundingClientRect();s.engine.headSec=snapTime((e.clientX-r.left)/pxPerSecond)}}>{ticks.map(t=><span key={t} style={{left:`${t*pxPerSecond}px`}}>{fmtTime(t,false)}</span>)}</div></div>
   <div className="track-scroll"><div className="track-list" style={{width:timelineWidth+124+lead}}>
    <button type="button" className="add-track-row" onClick={s.addLayer} aria-label="Add layer"><Plus size={18}/><span>Add layer</span></button>
    {(s.recording||s.savingTake)&&<div className="track-row is-live"><div className="track-info"><span className="track-icon" style={{color:'#ff3b30'}}><Mic2 size={17}/></span><div className="track-name"><b>{s.recording?'Recording':'Saving take…'}</b><small>{s.recording?'Live':'Almost there'}</small></div></div><div className="track-lane"><canvas ref={liveRef} className="live-wave" aria-hidden="true"/></div></div>}
    {displayTracks.map(t=>{
     const span=trackSpan(t),start=Math.max(0,span.offset),width=Math.max(1.5,(span.end-start)*pxPerSecond);
     return <Fragment key={t.id}><div className={`track-row ${t.kind==='beat'?'is-beat':''} ${s.armedTrackId===t.id?'armed':''} ${cur?.id===t.id?'selected':''} ${t.muted?'is-muted':''} ${s.mergeSelection.includes(t.id)?'merge-selected':''}`} onClick={e=>{const target=e.target as HTMLElement;if(longPressed.current){longPressed.current=false;return}if(target.closest('.clip,.track-buttons,.track-more,.track-mute,.track-delete'))return;if(!s.engine.playing&&!s.engine.recording){const lane=target.closest('.track-lane') as HTMLElement|null;if(lane)s.engine.headSec=snapTime((e.clientX-lane.getBoundingClientRect().left)/pxPerSecond)}s.setSelected(t.id)}} onPointerDown={e=>{rowDown.current={x:e.clientX,y:e.clientY};longPressed.current=false;holdTimer.current=window.setTimeout(()=>{longPressed.current=true;s.setSelected(t.id);s.toggleMergeSelection(t);s.notify(s.mergeSelection.includes(t.id)?'Removed from merge selection':'Added to merge selection · long-press more clips to merge')},520)}} onPointerUp={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerLeave={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerCancel={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerMove={e=>{if(holdTimer.current&&Math.hypot(e.clientX-rowDown.current.x,e.clientY-rowDown.current.y)>10)window.clearTimeout(holdTimer.current)}} onContextMenu={e=>e.preventDefault()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const from=e.dataTransfer.getData('text/plain');if(from)s.reorderTrack(from,t.id)}}>
      <div className="track-info" onPointerDown={e=>{e.currentTarget.draggable=e.pointerType==='mouse'}} onDragStart={e=>{e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='move'}}>
       <span className="track-icon" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={17}/>:t.kind==='choir'?<Layers size={17}/>:<Mic2 size={17}/>}</span>
       <div className="track-name" role="button" tabIndex={0} aria-label={t.kind==='beat'?t.name:`${s.armedTrackId===t.id?'Disarm':'Arm'} ${t.name} for recording`} onClick={e=>{e.stopPropagation();s.armTrack(t)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();s.armTrack(t)}}}><b>{t.name}</b><small>{s.armedTrackId===t.id?(isEmptyTrack(t)?'● Armed · ready to record':'● Armed · will replace take'):t.kind==='beat'?'Beat':t.kind==='choir'?`Choir ${semi(t)>0?'+':''}${semi(t)} st`:isEmptyTrack(t)?'Tap label to record':'Voice · tap label to re-record'}</small>{t.fxPresets?.length?<div className="track-fx-chips">{t.fxPresets.map(n=><span key={n} className="track-fx-chip">{n}<button type="button" aria-label={`Remove ${n} from ${t.name}`} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();s.removeFxPreset(n,t.id)}}>×</button></span>)}</div>:null}</div>
       <button type="button" className={`track-mute ${t.muted?'on':''}`} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}));s.notify(t.muted?`${t.name} unmuted`:`${t.name} muted`)}}>{t.muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button>
       <button type="button" className="track-more" aria-label={`Actions for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.trackActions(t,selectedClipId)}}><MoreHorizontal size={16}/></button>
       <button type="button" className="track-delete" aria-label={`Delete track ${t.name}`} title={`Delete ${t.name}`} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();s.removeTrack(t)}}><Trash2 size={15}/></button>
       <div className="track-buttons">
        <button type="button" className={t.muted?'on':''} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}))}}>{t.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button>
        <button type="button" className={t.solo?'on solo':''} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,solo:!x.solo}))}}>S</button>
        <button type="button" className={s.armedTrackId===t.id?'arm-on':''} aria-pressed={s.armedTrackId===t.id} aria-label={s.armedTrackId===t.id?`Disarm ${t.name}`:`Arm ${t.name} for a new take`} onClick={e=>{e.stopPropagation();s.setArmedTrackId(s.armedTrackId===t.id?null:t.id);s.setSelected(t.id)}}>{s.armedTrackId===t.id?'● ARM':'ARM'}</button>
       </div>
      </div>
      <div className="track-lane">{trackClips(t).filter(c=>c.buffer.length>1).map(c=>{
       const rate=trackRate({...t,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects});
       const clipStart=Math.max(0,c.offsetMs/1000),clipWidth=Math.max(1.5,clipWindow(c).seconds/rate*pxPerSecond);
       return <Fragment key={c.id}><button type="button" className={`clip ${cur?.id===t.id&&selectedClipId===c.id?'clip-selected':''} ${selectedClipIds.includes(c.id)?'merge-selected':''}`} aria-label={`Select clip in ${t.name}`} aria-pressed={cur?.id===t.id&&selectedClipId===c.id} onPointerDown={e=>{e.stopPropagation();const liftEl=e.currentTarget as HTMLButtonElement;liftEl.setPointerCapture(e.pointerId);longPressed.current=false;const target=e.target as HTMLElement;const mode=target.closest('.clip-handle-left')?'left':target.closest('.clip-handle-right')?'right':'move';clipGesture.current={id:t.id,clipId:c.id,mode,startX:e.clientX,offset:c.offsetMs,duration:c.buffer.duration,moved:false,t0:performance.now(),sx:timelineScrollRef.current?.scrollLeft||0,sy:timelineScrollRef.current?.scrollTop||0,lastX:e.clientX};holdTimer.current=window.setTimeout(()=>{const g=clipGesture.current;if(g&&!g.moved&&g.mode==='move'&&g.id===t.id&&g.clipId===c.id){longPressed.current=true;g.lifted=true;setClipMenu(null);s.setSelected(t.id);setSelectedClipId(c.id);liftEl.classList.add('lifted');(liftEl.nextElementSibling as HTMLElement|null)?.classList.add('on');startEdge(liftEl);haptic.press()}},360)}} onPointerMove={e=>{const g=clipGesture.current;if(!g||g.id!==t.id||g.clipId!==c.id)return;const dx=e.clientX-g.startX;const isSel=cur?.id===t.id&&selectedClipId===c.id;if(g.mode==='move'&&!isSel&&!g.lifted)return;if(Math.abs(dx)>14||(g.lifted&&Math.abs(dx)>1)){g.moved=true;setClipMenu(null);if(holdTimer.current)window.clearTimeout(holdTimer.current);const el=e.currentTarget as HTMLButtonElement;if(g.mode==='move'){g.lastX=e.clientX;applyLift(g,el);}else if(g.mode==='left'){const d=Math.max(0,Math.min(g.duration-.01,dx/pxPerSecond));el.style.left=`calc(var(--lead, 0px) + ${clipStart*pxPerSecond+d*pxPerSecond}px)`;el.style.width=`${Math.max(1,(g.duration-d)*pxPerSecond)}px`}else{const d=Math.max(.01,Math.min(g.duration,g.duration+dx/pxPerSecond));el.style.width=`${Math.max(1,d*pxPerSecond)}px`}}}} onPointerUp={e=>{e.stopPropagation();if(holdTimer.current)window.clearTimeout(holdTimer.current);const g=clipGesture.current;clipGesture.current=null;stopEdge();(e.currentTarget as HTMLButtonElement).classList.remove('lifted');((e.currentTarget as HTMLElement).nextElementSibling as HTMLElement|null)?.classList.remove('on');if(g?.moved){const dx=g.mode==='move'&&g.dx!==undefined?g.dx:e.clientX-g.startX,delta=dx/pxPerSecond;if(g.mode==='move')s.moveClip(t.id,snapOn?Math.round((c.offsetMs/1000+delta)*bpm/15)/(bpm/15)-c.offsetMs/1000:delta,c.id);else if(g.mode==='left')s.trimTrack(t.id,Math.max(0,delta),g.duration,c.id);else s.trimTrack(t.id,0,Math.max(.01,g.duration+delta),c.id);(e.currentTarget as HTMLButtonElement).style.transform='';}else if(!longPressed.current){if(s.engine.playing||s.engine.recording){if(g&&performance.now()-g.t0<500&&Math.abs(e.clientX-g.startX)<=10)s.notify('Pause to edit clips');(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId);return}const sc=timelineScrollRef.current,real=g&&performance.now()-g.t0<500&&Math.abs((sc?.scrollLeft||0)-g.sx)<4&&Math.abs((sc?.scrollTop||0)-g.sy)<4&&Math.abs(e.clientX-g.startX)<=10;if(!real){(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId);return}if(clipMergeTrackId===t.id){(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId);setSelectedClipId(c.id);setSelectedClipIds(ids=>ids.includes(c.id)?ids.filter(x=>x!==c.id):[...ids,c.id]);return}if(clipMenu?.clipId===c.id){setClipMenu(null)}else{const r=(e.currentTarget as HTMLButtonElement).getBoundingClientRect();s.setSelected(t.id);setSelectedClipId(c.id);menuScroll0.current={x:sc?.scrollLeft||0,y:sc?.scrollTop||0};setClipMenu({trackId:t.id,clipId:c.id,rect:{left:r.left,top:r.top,width:r.width,height:r.height}})}}(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId)}} onPointerCancel={e=>{const el=e.currentTarget as HTMLButtonElement;stopEdge();el.classList.remove('lifted');(el.nextElementSibling as HTMLElement|null)?.classList.remove('on');el.style.transform='';if(holdTimer.current)window.clearTimeout(holdTimer.current);clipGesture.current=null}} onClick={e=>{e.stopPropagation();if(longPressed.current)longPressed.current=false}} onContextMenu={e=>e.preventDefault()} style={{left:`calc(var(--lead, 0px) + ${clipStart*pxPerSecond}px)`,width:`${clipWidth}px`,'--clip':t.color} as CSSProperties}>
        <Waveform buffer={c.buffer} from={clipWindow(c).from} to={clipWindow(c).to} color={t.color}/>
        <ClipFadeCurve clip={c}/>
        {cur?.id===t.id&&selectedClipId===c.id&&<><span className="clip-handle clip-handle-left"/><span className="clip-handle clip-handle-right"/><span className="clip-selection-line"/></>}
       </button><span className="clip clip-ghost" aria-hidden="true" style={{left:`calc(var(--lead, 0px) + ${clipStart*pxPerSecond}px)`,width:`${clipWidth}px`}}/>{cropMode&&(()=>{
        const w=clipWindow(c);
        const curT=w.seconds/rate,startT=w.from/w.sr/rate,fullT=c.buffer.duration/rate,maxLen=fullT-startT;
        const dEnd=cropDrag?.clipId===c.id&&cropDrag.edge==='end'?cropDrag:null,dStart=cropDrag?.clipId===c.id&&cropDrag.edge==='start'?cropDrag:null;
        const len=dEnd?dEnd.v:curT,st=dStart?dStart.v:clipStart,hx=(clipStart+len)*pxPerSecond,hl=st*pxPerSecond;
        const tailW=(maxLen-curT)*pxPerSecond,headW=startT*pxPerSecond;
        const lead='var(--lead, 0px)';
        return <>
         {tailW>2&&<div className="clip-tail" aria-hidden="true" style={{left:`calc(${lead} + ${(clipStart+curT)*pxPerSecond}px)`,width:`${tailW}px`}}><Waveform buffer={c.buffer} from={w.to} to={c.buffer.length} color={t.color}/></div>}
         {headW>2&&<div className="clip-tail clip-head" aria-hidden="true" style={{left:`calc(${lead} + ${(clipStart-startT)*pxPerSecond}px)`,width:`${headW}px`}}><Waveform buffer={c.buffer} from={0} to={w.from} color={t.color}/></div>}
         {len<curT-.001&&<div className="clip-crop-mask" aria-hidden="true" style={{left:`calc(${lead} + ${hx}px)`,width:`${(curT-len)*pxPerSecond}px`}}/>}
         {st>clipStart+.001&&<div className="clip-crop-mask" aria-hidden="true" style={{left:`calc(${lead} + ${clipStart*pxPerSecond}px)`,width:`${(st-clipStart)*pxPerSecond}px`}}/>}
         <div className={`clip-crop-handle clip-crop-left ${dStart?'dragging':''}`} role="slider" tabIndex={0} aria-label={`Crop start of clip in ${t.name}`} aria-valuemin={0} aria-valuemax={Math.round((clipStart+curT)*10)/10} aria-valuenow={Math.round(st*10)/10} style={{left:`calc(${lead} + ${hl}px)`}}
          onPointerDown={e=>cropDown(e,'start',t.id,c.id,clipStart,clipStart-startT,clipStart+Math.max(0,curT-.05))} onPointerMove={e=>cropMove(e,c.id)} onPointerUp={e=>cropUp(e,t.id,c.id)} onPointerCancel={()=>{stopCropScroll();if(cropPreviewRaf.current)cancelAnimationFrame(cropPreviewRaf.current);cropPreviewRaf.current=0;cropPreviewPending.current=null;cropGesture.current=null;setCropDrag(null)}} onClick={e=>e.stopPropagation()}>
          <span className="clip-crop-time">{fmtTime(st,true).replace(/^0/,'')}</span>
         </div>
         <div className={`clip-crop-handle ${dEnd?'dragging':''}`} role="slider" tabIndex={0} aria-label={`Crop end of clip in ${t.name}`} aria-valuemin={0} aria-valuemax={Math.round(maxLen*10)/10} aria-valuenow={Math.round(len*10)/10} style={{left:`calc(${lead} + ${hx}px)`}}
          onPointerDown={e=>cropDown(e,'end',t.id,c.id,curT,Math.min(.05,curT),maxLen)} onPointerMove={e=>cropMove(e,c.id)} onPointerUp={e=>cropUp(e,t.id,c.id)} onPointerCancel={()=>{stopCropScroll();if(cropPreviewRaf.current)cancelAnimationFrame(cropPreviewRaf.current);cropPreviewRaf.current=0;cropPreviewPending.current=null;cropGesture.current=null;setCropDrag(null)}} onClick={e=>e.stopPropagation()}>
          <span className="clip-crop-time">{fmtTime(clipStart+len,true).replace(/^0/,'')}</span>
         </div>
        </>;
       })()}</Fragment>;
      })}</div>
     </div></Fragment>;
    })}

   </div></div></div>
  </section>}

  {lyricsMode?<section className="lyrics-dock-sheet" aria-label="Lyrics writing"><div className="lyrics-head"><div><b>Lyrics Studio</b><span>Write and follow along while recording</span></div><div className="lyrics-actions"><select aria-label="Select lyric sheet" value={activeLyricsSheet?.id||''} onChange={e=>{setSelectedLyricsSheetId(e.target.value);s.updateProject(p=>({...p,selectedLyricsSheetId:e.target.value}))}}>{lyricSheets.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select><button type="button" aria-label="Create lyric sheet" onClick={()=>s.setModal({kind:'prompt',title:'New lyric sheet',placeholder:'Verse, Chorus, Bridge…',confirmLabel:'Create',onConfirm:name=>{const clean=name.trim().slice(0,40)||`Lyrics ${lyricSheets.length+1}`,id=`lyric-${Date.now()}`;s.updateProject(p=>({...p,lyricsSheets:[...(p.lyricsSheets||[]),{id,name:clean,content:''}],selectedLyricsSheetId:id}));setSelectedLyricsSheetId(id);setLyrics('')}})}><Plus size={17}/></button></div></div><textarea value={lyrics} onChange={e=>{setLyrics(e.target.value);if(activeLyricsSheet)s.updateProject(p=>({...p,lyricsSheets:(p.lyricsSheets||[]).map(x=>x.id===activeLyricsSheet.id?{...x,content:e.target.value}:x)}))}} placeholder={'Verse 1…\n\nChorus…\n\nVerse 2…'} /></section>:null}
  <section className="studio-toolbar" aria-label="Editing toolbar">
   <IconButton fast label="Undo" onClick={s.undo}><RotateCcw/></IconButton>
   <IconButton fast label="Redo" onClick={s.redo}><RotateCcw className="redo-icon"/></IconButton>
   <IconButton fast label="Play from beginning" onClick={()=>void s.playFromStart()}><SkipBack/></IconButton>
   <IconButton fast label={s.playing?'Pause tracks':'Play tracks'} pressed={s.playing} onClick={()=>void s.togglePlay()}>{s.playing?<Pause/>:<Play/>}</IconButton>
    <IconButton fast label="Mixer: Live and layer volume" pressed={mixerOpen} className="mixer-toggle" onClick={()=>setMixerOpen(v=>!v)}><SlidersVertical/></IconButton>
   <IconButton fast label={cropMode?'Crop is on: drag the white handles at a clip\'s ends. Tap to turn off':'Crop: trim the start or end of a clip'} pressed={cropMode} className={cropMode?'crop-mode-active':''} onClick={()=>{
    if(cropMode){setCropMode(false);setCropDrag(null);s.notify('Crop off');return}
    if(s.engine.playing||s.engine.recording){s.notify('Stop playback before cropping');return}
    setCropMode(true);setClipMenu(null);
    s.notify('Crop on: drag the white handles at the start or end of a clip. Drag back out to restore.');
   }}><Crop/></IconButton>
   {mixerOpen&&<MixerCard s={s} onClose={()=>setMixerOpen(false)}/>}
   {selectedClipIds.length>1&&cur&&clipMergeTrackId===cur.id&&<IconButton label={`Merge ${selectedClipIds.length} selected clips`} onClick={()=>{void s.mergeClips(cur.id,selectedClipIds);setSelectedClipIds([]);setClipMergeTrackId(undefined)}}><Layers/></IconButton>}
   {s.mergeSelection.length>1&&<IconButton label={`Merge ${s.mergeSelection.length} selected tracks`} onClick={()=>void s.mergeSelectedTracks()}><Layers/></IconButton>}
  </section>


  <footer className="dock reference-dock">
   {s.currentTrack?<PresetEffectRow track={s.currentTrack} active={fxCard} onOpen={setFxCard} onAdd={()=>{s.ensureVoiceTrack();s.setScreen('fx')}}
    selected={fxSel} onSelect={k=>setFxSel([k])} onToggle={k=>setFxSel(l=>l.includes(k)?l.filter(x=>x!==k):[...l,k])} onCancel={()=>setFxSel([])}
    onDelete={()=>{const track=s.currentTrack;if(!track||!fxSel.length)return;const names=fxSel.length===1?dockTitle(fxSel[0]):`${fxSel.length} effects`;
     s.setModal({kind:'confirm',title:`Remove ${names}?`,body:`${names} will be switched off on ${track.name}. You can add them back with +.`,confirmLabel:'Remove',danger:true,onConfirm:()=>{const subs=fxSel.filter(isSubFx),whole=fxSel.filter((k):k is EffectKey=>!isSubFx(k));if(whole.length)s.removeEffects(whole,track);if(subs.length)s.removeSubFx(subs,track);setFxSel([]);if(fxCard&&fxSel.some(x=>x===fxCard))setFxCard(null)}})}}/>:<div className="preset-fx-row" role="toolbar" aria-label="Effects"><button type="button" className="preset-fx-icon preset-fx-add" aria-label="Add effect to try on your voice" onClick={()=>{if(s.ensureVoiceTrack())setAddOpen(true)}}><Plus size={18}/></button><span className="fx-empty-hint">Add effects, then turn on Monitor to hear them live</span></div>}
   <button type="button" className="dock-btn" aria-label="Open FX" onClick={()=>{s.ensureVoiceTrack();s.setScreen('fx')}}><AudioLines/><small>FX</small></button>
   <button type="button" className={`dock-btn ${s.monitorOn?'active':''}`} aria-pressed={s.monitorOn} {...fastTap(()=>void s.toggleMonitor())}><Headphones/><small>Monitor</small></button>
   <button type="button" className={`record-btn ${s.recording?'recording':''}`} aria-label={s.recording?'Stop recording':'Start recording'} {...fastTap(()=>void s.toggleRecord())}><span/></button>
   {s.recording?<button type="button" className="add-beat-dock next-review" onClick={()=>void s.toggleRecord()}><b>Stop</b><span><Pause/></span></button>:hasTracks?<button type="button" className="add-beat-dock next-review" aria-label="Export track and review" title="Export track and review" onClick={()=>void s.previewMix()} disabled={s.previewBusy} aria-busy={s.previewBusy}><span>{s.previewBusy?<LoaderCircle className="processing-spin" size={18}/>:<ArrowRight/>}</span></button>:<button type="button" className="add-beat-dock" onClick={s.pickBeat}><b>Add Beat</b><span><Plus/></span></button>}
  </footer>

  {settingsOpen&&<Sheet title="Studio Settings" eyebrow="Session & audio" subtitle="Preferences are saved on this device and restored next time." onClose={()=>setSettingsOpen(false)}>
   <div className="studio-settings-group"><b>Project settings</b><label className="setting-row"><span>Tempo <small>Tap tempo or enter BPM</small></span><input aria-label="Tempo BPM" type="number" min="40" max="240" value={bpm} onChange={e=>{const v=Math.max(40,Math.min(240,Number(e.target.value)||120));setBpm(v);persist('dfox.bpm',String(v))}}/></label><button className="btn subtle full" type="button" onClick={tapTempo}>Tap tempo · {tapTimes.length} taps</button><p className="hint">Quarter-note metronome and tempo-synced grid. Tap at least twice.</p></div>
   <div className="studio-settings-group"><b>Timeline</b><Toggle on={gridOn} label="Display Grid" onChange={v=>{setGridOn(v);persist('dfox.grid',v?'1':'0')}}/><Toggle on={snapOn} label="Snap to Grid" onChange={v=>{setSnapOn(v);persist('dfox.snap',v?'1':'0')}}/></div>
   <div className="studio-settings-group"><b>Audio</b><Control label="Metronome volume" value={metroVolume} min={0} max={100} onChange={v=>{setMetroVolume(v);persist('dfox.metro-volume',String(v))}}/><p className="hint">Click plays during recording and playback. Set to 0 to mute.</p><Toggle on={wavDefault} label="Default export: WAV" onChange={v=>{setWavDefault(v);persist('dfox.wav-default',v?'1':'0');if(v)s.setExportFormat('wav')}}/><Toggle on={safeMode} label="Audio Safe Mode · larger buffers" onChange={v=>{setSafeMode(v);setAudioSafeMode(v);s.notify(v?'Audio Safe Mode enabled. Restart audio to apply.':'Audio Safe Mode disabled.')}}/><p className="hint">Turn on if audio glitches or distorts. It prioritizes stability and increases latency.</p><div className="latency-modes" role="radiogroup" aria-label="Audio latency">{([['lowest','Lowest latency'],['balanced','Balanced'],['stable','Most stable']] as [LatencyMode,string][]).map(([m,label])=><button key={m} type="button" role="radio" aria-checked={latencyMode===m} className={latencyMode===m?'on':''} disabled={safeMode} onClick={()=>chooseLatency(m)}>{label}</button>)}</div><p className="hint">Lowest latency suits wired headphones on fast phones. Choose Most stable if the sound clicks or drops out. Safe Mode overrides this setting.</p><Toggle on={hissGuard} label="Noise guard · removes hiss, &quot;sss&quot; and breath noise at any gain" onChange={v=>{setHissGuardState(v);setHissGuard(v);s.notify(v?'Noise guard on. It applies the next time the mic starts or you record.':'Noise guard off.')}}/><p className="hint">Removes the "shhh" static from your mic between words, while monitoring and in new recordings. Your voice is not changed. Turn off only if the voice sounds muffled.</p><div className="latency-modes" role="radiogroup" aria-label="Effects performance">{([['auto','Auto'],['smooth','Smooth (slow phones)']] as [FxMode,string][]).map(([m,label])=><button key={m} type="button" role="radio" aria-checked={fxMode===m} className={fxMode===m?'on':''} onClick={()=>chooseFxMode(m)}>{label}</button>)}</div><p className="hint">Smooth mode keeps reverb, echo and other heavy effects from causing stutter or glitchy sound: it uses the biggest audio buffers, one light shared reverb room and skips extra decorative effects while you listen. Your exported song always keeps every effect at full quality. Restart the app after switching.</p><label className="setting-row"><span>Default time shift <small>Manual input latency correction (ms)</small></span><input type="number" min="-300" max="300" value={latencyMs} onChange={e=>{const v=Math.max(-300,Math.min(300,Number(e.target.value)||0));setLatencyMs(v);s.engine.roundTripOverride=v/1000;persist('dfox.latency-ms',String(v))}}/></label><button className="btn subtle full" type="button" onClick={()=>{s.engine.roundTripOverride=latencyMs/1000;void s.calibrateTiming()}}>Run audio loopback calibration</button></div>
  </Sheet>}
  {clipMenu&&<ClipMenu s={s} menu={clipMenu} onClose={()=>setClipMenu(null)} onTool={kind=>{setClipTool({kind,trackId:clipMenu.trackId,clipId:clipMenu.clipId,rect:clipMenu.rect});setClipMenu(null)}} onRemoved={()=>{setSelectedClipId(undefined);setSelectedClipIds([])}} onMergePick={()=>{setSelectedClipId(clipMenu.clipId);setSelectedClipIds([clipMenu.clipId]);setClipMergeTrackId(clipMenu.trackId);setClipMenu(null);s.notify('Tap other clips on this track, then Merge')}}/>}
  {(()=>{const t=s.currentTrack,c=t?.fxCards?.find(x=>x.id===fxCard);if(!t||!c)return null;const close=()=>setFxCard(null);
   return c.kind==='pan'?<PanPopup s={s} track={t} card={c} onClose={close}/>:<CardPopup s={s} track={t} card={c} onClose={close}/>})()}
  {s.previewBusy&&<div className="processing-overlay" role="status" aria-live="polite"><div className="processing-card"><LoaderCircle className="processing-spin" size={32}/><b>Preparing your export…</b><span>Processing audio... {s.renderProgress}%</span><div className="processing-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.renderProgress}><i style={{width:`${s.renderProgress}%`,animation:'none'}}/></div><button type="button" className="btn subtle" onClick={s.cancelRender}>Cancel</button></div></div>}
  {s.beatBusy&&<div className="processing-overlay" role="status" aria-live="polite"><div className="processing-card"><LoaderCircle className="processing-spin" size={32}/><b>Getting your beat ready…</b><span>Decoding the beat and finding its key</span></div></div>}
  {addOpen&&s.currentTrack&&<AddEffectSheet s={s} track={s.currentTrack} onClose={()=>setAddOpen(false)}/>}
  {clipTool&&clipTool.kind==='fade'&&<FadePanel s={s} tool={clipTool} onClose={()=>setClipTool(null)}/>}
  {clipTool&&clipTool.kind!=='fade'&&<ClipToolSheet s={s} tool={clipTool} onClose={()=>setClipTool(null)}/>}
  {s.showChoir&&(()=>{
   const busy=s.harmonyBusy,usable=!!cur&&cur.kind!=='beat',n=s.harmonyCount,inKey=s.harmonyMode==='key';
   const countLabel=(k:number)=>k===1?'Double':k===2?'Triple':k===3?'Quad':`+${k}`;
   return <Sheet title="Choir Studio" eyebrow="Harmony generator" subtitle="Turn one vocal take into a double, triple or bigger stack." onClose={()=>{if(!busy)s.setShowChoir(false)}}>
   <div className="chips" role="radiogroup" aria-label="Harmony voices to add">{Array.from({length:MAX_HARMONY_VOICES},(_,i)=>i+1).map(k=><button key={k} type="button" role="radio" aria-checked={n===k} className={n===k?'selected':''} disabled={!!busy} onClick={()=>s.setHarmonyCount(k)}>{countLabel(k)}</button>)}</div>
   <div className="chips" role="radiogroup" aria-label="Harmony style">
    <button type="button" role="radio" aria-checked={inKey} className={inKey?'selected':''} disabled={!!busy} onClick={()=>s.setHarmonyMode('key')}>In key (follows the melody)</button>
    <button type="button" role="radio" aria-checked={!inKey} className={!inKey?'selected':''} disabled={!!busy} onClick={()=>s.setHarmonyMode('fixed')}>Fixed intervals</button>
   </div>
   <div className="choir-grid" style={{gridTemplateColumns:'repeat(auto-fill,minmax(92px,1fr))'}}>{HARMONY_VOICES.slice(0,n).map((v,i)=><div key={v.id}><span style={{background:TRACK_COLORS[(i+1)%TRACK_COLORS.length]}}/><b>{v.name}</b><small>{inKey?'in key':`${v.semitones>0?'+':''}${v.semitones} st`}</small></div>)}</div>
   <p className="hint">{harmonyStackName(n)}: your original take plus {n} harmony {n===1?'voice':'voices'}. {inKey?`Each voice follows your melody note by note inside ${s.musicalKey} ${s.musicalScale}; change the key in the project if it is wrong.`:'Every note moves by the same fixed interval, whatever the key.'} Each voice becomes its own track under the original, placed on exactly the same spot and the same length, so you can mix, move or delete each one. Source: {cur&&cur.kind!=='beat'?cur.name:'select a vocal track first'}.</p>
   <button type="button" className="btn primary lg full" disabled={!usable||!!busy} onClick={s.makeChoir}>{busy?<><LoaderCircle className="processing-spin" size={17}/> Rendering voice {Math.min(busy.done+1,busy.total)} of {busy.total}…</>:<><Sparkles size={17}/> Create {n} harmony {n===1?'track':'tracks'}</>}</button>
  </Sheet>})()}
 </main>;
}

const dbOf=(v:number)=>v<=.001?-Infinity:20*Math.log10(v);
const fmtDb=(db:number)=>db===-Infinity?'-∞ dB':`${db>0?'+':''}${db.toFixed(1)} dB`;
/** Fader law: 0 dB (track volume 1) sits at 78. Above it a voice climbs steeply to +30 dB so a quiet take can be made very loud
 *  in a few steps (the master limiter stops the mix clipping); a beat stops at +12 dB. */
const boostDb=(kind:Track['kind'])=>kind==='beat'?12:30;
const volToPos=(v:number,top:number)=>{const db=dbOf(v);return db===-Infinity?0:Math.max(0,Math.min(100,78+db*(db<0?2.2:22/top)))};
const posToVol=(pos:number,top:number)=>{if(pos<=0)return 0;const db=pos<78?(pos-78)/2.2:(pos-78)*top/22;return Math.pow(10,db/20)};

/** Popup mixer: a Live (input monitor) fader plus one fader per recorded layer. New layers appear here automatically. */
function MixerCard({s,onClose}:{s:StudioState;onClose:()=>void}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const outside=(e:PointerEvent)=>{const t=e.target as HTMLElement;if(ref.current&&!ref.current.contains(t)&&!t.closest('.mixer-toggle'))onClose()};
  const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose()};
  window.addEventListener('pointerdown',outside);window.addEventListener('keydown',key);
  return()=>{window.removeEventListener('pointerdown',outside);window.removeEventListener('keydown',key)};
 },[onClose]);
 const layers=(s.project?.tracks||[]).filter(t=>!isEmptyTrack(t));
 const ordered=[...layers.filter(t=>t.kind!=='beat'),...layers.filter(t=>t.kind==='beat')];
 const liveFill=((s.liveDb+24)/33)*100,livePos=liveFill;
 return <div className="mixer-card" ref={ref} role="dialog" aria-label="Mixer">
  <div className="mixer-auto"><Wand2 size={20}/><div><b>Auto Mix</b><small>Balance levels across all tracks</small></div><button type="button" className="btn" disabled={layers.length<1} onClick={s.autoMixLevels}>Apply</button></div>
  <div className="mixer-rows">
   <div className={`mixer-row ${s.recording||s.monitorOn?'':'idle'}`}><span className="mixer-ico"><Mic2 size={20}/></span>
    <div className="mixer-body"><div className="mixer-head"><span>Live</span><output>{fmtDb(s.liveDb)}</output></div>
     <input type="range" aria-label="Live volume" min={-24} max={9} step={.5} value={s.liveDb} style={{'--lo':'0%','--hi':`${livePos}%`} as CSSProperties} onChange={e=>s.setLiveDb(Number(e.target.value))} onDoubleClick={()=>s.setLiveDb(0)}/>
     {!s.monitorOn&&!s.recording&&<small className="mixer-note">Turn on Monitor (headphones) to hear Live</small>}</div></div>
   {ordered.map(t=>{
    const auto=!!laneOf(t,'volume'),pos=volToPos(t.volume,boostDb(t.kind));
    return <div key={t.id} className={`mixer-row ${s.currentTrack?.id===t.id?'sel':''} ${t.muted?'idle':''}`} onClick={()=>s.setSelected(t.id)}><span className="mixer-ico" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={20}/>:t.kind==='choir'?<Layers size={20}/>:<Mic2 size={20}/>}</span>
     <div className="mixer-body"><div className="mixer-head"><span style={{color:s.currentTrack?.id===t.id?'var(--accent)':undefined}}>{t.name}</span><output>{auto?'Automated':fmtDb(dbOf(t.volume))}</output></div>
      <input type="range" aria-label={`${t.name} volume`} min={0} max={100} step={.5} disabled={auto} value={pos} style={{'--lo':'0%','--hi':`${pos}%`} as CSSProperties}
       onPointerDown={s.beginMixGesture} onKeyDown={e=>{if(e.key.startsWith('Arrow'))s.beginMixGesture()}} onChange={e=>s.setTrackVolume(t.id,posToVol(Number(e.target.value),boostDb(t.kind)))} onDoubleClick={()=>{s.beginMixGesture();s.setTrackVolume(t.id,1)}}/></div></div>;
   })}
   {!ordered.length&&<p className="mixer-empty">Record a vocal and it gets its own fader here.</p>}
  </div>
 </div>;
}

function effectGlyph(k:string){
 const glyph:Record<string,string>={fx:'✦',pitch:'〽',eq:'⌁',compressor:'▥',gate:'⌑',deesser:'≋',reverb:'◉',echo:'◌',chorus:'✳',saturation:'◒',stereo:'◎',limiter:'▤'};
 return <span aria-hidden="true">{glyph[k]||'◉'}</span>;
}

/** Effects the track's presets have switched on, in the FX order. */
function presetEffectKeys(track:Track):DockKey[]{return [...EFFECT_ORDER.filter(k=>track.effects[k]?.enabled),...activeSubFx(track)]}
/** Next or previous effect in the list; stops at the ends rather than wrapping. */
function stepFx(track:Track,current:DockKey,dir:1|-1):DockKey{
 const keys=presetEffectKeys(track),i=keys.indexOf(current);
 return keys[Math.max(0,Math.min(keys.length-1,i+dir))]??current;
}

/** Icons for the preset effects, shown under the dock's action buttons. */
function PresetEffectRow({track,active,onOpen,onAdd}:{track:Track;active:string|null;onOpen:(id:string)=>void;onAdd:()=>void;selected?:DockKey[];onSelect?:(k:DockKey)=>void;onToggle?:(k:DockKey)=>void;onCancel?:()=>void;onDelete?:()=>void}){
 const cards=track.fxCards||[];
 return <div className="preset-fx-row" role="toolbar" aria-label="Effects on this track">
  {cards.map(c=><button key={c.id} type="button" className={`preset-fx-icon ${active===c.id?'on':''}`} aria-label={c.name} aria-pressed={active===c.id} onClick={()=>onOpen(c.id)}>{(()=>{const Icon=fxIcon(c.name);return <Icon className="preset-fx-art" size={22} aria-hidden="true"/>})()}<span>{c.name}</span></button>)}
  <button type="button" className="preset-fx-icon preset-fx-add" aria-label="Add effect" onClick={onAdd}><Plus size={18}/></button>
 </div>;
}

/** Strength popup for one dock icon. Tune and voice changes re-bake the take after a short pause; effect changes apply live. */
function CardPopup({s,track,card,onClose}:{s:StudioState;track:Track;card:FxCard;onClose:()=>void}){
 const timer=useRef<number|undefined>(undefined);
 const latest=useRef<Track>(track);
 latest.current=track;
 const label=card.kind==='tune'?'Tune strength':card.kind==='shift'?'Voice strength':'Strength';
 const change=(v:number)=>{
  const r=cardChange(latest.current,{...card,strength:v});
  latest.current={...latest.current,...r.over};
  s.updateTrack(track.id,x=>({...x,...r.over}));
  if(r.bake){
   window.clearTimeout(timer.current);
   timer.current=window.setTimeout(()=>void s.bakeTrack(latest.current,r.bake!.strength,r.bake!.retune),350);
  }
 };
 const remove=()=>{
  const r=cardRemove(track,card);
  s.updateTrack(track.id,x=>({...x,...r.over}));
  if(r.bake)void s.bakeTrack({...track,...r.over},r.bake.strength,r.bake.retune);
  onClose();
 };
 return <Sheet title={card.name} eyebrow={track.name} subtitle={card.desc} onClose={onClose}>
  <div className="card"><Control label={label} value={card.strength} min={0} max={100} format={v=>v===0?'Off':`${v}%`} onChange={change}/></div>
  <button type="button" className="btn subtle full" onClick={remove}>Remove</button>
 </Sheet>;
}

/** Picker for single effects and sub-effects. Adding one that is already on the track shows a popup instead. */
function AddEffectSheet({s,track,onClose}:{s:StudioState;track:Track;onClose:()=>void}){
 const tryAdd=(k:EffectKey)=>{
  if(track.effects[k]?.enabled){s.setModal({kind:'info',title:'Already added',body:`${EFFECT_TITLE[k]} is already in ${track.name}. Open it from the effect icons under the dock to adjust it.`});return}
  s.addEffect(k,track);
  // Adding Pitch tunes the take straight away, so the dock and the take agree.
  if(k==='pitch')void s.autoTune(100,2);
  s.notify(`${EFFECT_TITLE[k]} added to ${track.name}`);
  onClose();
 };
 const trySub=(k:SubFxKey)=>{
  const d=subFxDef(k);
  if(subFxValue(track,k)>0){s.setModal({kind:'info',title:'Already added',body:`${d.title} is already in ${track.name}. Open it from the effect icons under the dock to adjust it.`});return}
  s.addSubFx(k,track);
  s.notify(`${d.title} added to ${track.name}`);
  onClose();
 };
 const groups=[...new Set(SUB_FX.map(d=>d.group))];
 return <Sheet title="Add effect" eyebrow={track.name} subtitle="Tap an effect to add it to this track." onClose={onClose}>
  <div className="add-fx-grid">{EFFECT_ORDER.map(k=>{const on=!!track.effects[k]?.enabled;return <button key={k} type="button" className={`add-fx-item ${on?'on':''}`} onClick={()=>tryAdd(k)}><b>{EFFECT_TITLE[k]}</b><small>{on?'Already added':'Add'}</small></button>})}</div>
  {groups.map(g=><Fragment key={g}>
   <p className="add-fx-group">{g} <small>Each one has its own slider</small></p>
   <div className="add-fx-grid">{SUB_FX.filter(d=>d.group===g).map(d=>{const on=subFxValue(track,d.key)>0;return <button key={d.key} type="button" className={`add-fx-item ${on?'on':''}`} onClick={()=>trySub(d.key)}><b>{d.title}</b><small>{on?'Already added':'Add'}</small></button>})}</div>
  </Fragment>)}
 </Sheet>;
}

/** One sub-effect: a single slider, shown in the same card shell as a whole effect. */
function SubFxPanel({s,track,effect}:{s:StudioState;track:Track;effect:SubFxKey}){
 const d=subFxDef(effect),v=subFxValue(track,effect);
 return <article className="fx-panel fx-active">
  <div className="fx-head">
   <div className="fx-thumb" style={{backgroundImage:`url(/images/studio-${d.art}.webp)`}}/>
   <div className="fx-title"><b>{d.title}</b><small>{d.group}</small></div>
   <button type="button" className="fx-preview" aria-label={s.previewTrackId===track.id?'Stop preview':`Preview ${d.title}`} onClick={()=>s.previewTrack(track)}>{s.previewTrackId===track.id?<Pause size={16}/>:<Play size={16}/>}<span>{s.previewTrackId===track.id?'Stop':'Play'}</span></button>
  </div>
  <Control label={d.title} value={Math.max(1,v)} min={1} max={100} onChange={x=>s.setSubFx(effect,x,track)}/>
  <p className="hint">{d.hint} Drag to change it. Remove it by long-pressing its icon under the dock.</p>
 </article>;
}

/** Raised card with one effect's controls. Swipe sideways for the next effect, swipe down from the handle or header to close. */
function EffectCard({s,track,effect,onClose,onStep}:{s:StudioState;track:Track;effect:DockKey;onClose:()=>void;onStep:(dir:1|-1)=>void}){
 const cardRef=useRef<HTMLDivElement>(null);
 const drag=useRef<{x:number;y:number;dx:number;dy:number;fromHead:boolean}|null>(null);
 const keys=presetEffectKeys(track),idx=keys.indexOf(effect);
 const down=(e:ReactPointerEvent<HTMLDivElement>)=>{
  const el=e.target as HTMLElement;
  if(el.closest('input,select,textarea,button,a,[role="slider"]'))return;
  drag.current={x:e.clientX,y:e.clientY,dx:0,dy:0,fromHead:!!el.closest('.fx-card-grab,.fx-card-head')};
  e.currentTarget.setPointerCapture?.(e.pointerId);
 };
 const move=(e:ReactPointerEvent<HTMLDivElement>)=>{
  const g=drag.current;if(!g)return;
  g.dx=e.clientX-g.x;g.dy=e.clientY-g.y;
  if(g.fromHead&&g.dy>0&&Math.abs(g.dy)>Math.abs(g.dx)&&cardRef.current)cardRef.current.style.transform=`translateY(${g.dy}px)`;
 };
 const end=()=>{
  const g=drag.current;drag.current=null;
  if(cardRef.current)cardRef.current.style.transform='';
  if(!g)return;
  if(g.fromHead&&g.dy>130&&g.dy>Math.abs(g.dx)*1.5){onClose();return}
  if(Math.abs(g.dx)>100&&Math.abs(g.dx)>Math.abs(g.dy)*1.5)onStep(g.dx<0?1:-1);
 };
 return <div className="fx-card" ref={cardRef} role="dialog" aria-label={`${dockTitle(effect)} controls`} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
  <div className="fx-card-grab" aria-hidden="true"><span/></div>
  <div className="fx-card-head"><b>{dockTitle(effect)}</b><small>{idx+1} of {keys.length} · swipe sideways for the next effect, down to close</small></div>
  <div className="fx-card-body">
   {isSubFx(effect)?<SubFxPanel s={s} track={track} effect={effect}/>:<EffectPanel effect={effect} state={track.effects[effect]} onChange={patch=>s.setFx(effect,patch)} onTune={(v,r)=>void s.autoTune(v,r)} onReset={()=>s.updateTrack(track.id,x=>({...x,effects:{...x.effects,[effect]:defaultEffects()[effect]}}))} onPreview={()=>s.previewTrack(track)} previewing={s.previewTrackId===track.id}/>}
  </div>
 </div>;
}

function FxPresetPicker({s,track}:{s:StudioState;track:Track}){
 const [genre,setGenre]=useState('All');
 if(track.kind==='beat')return <div className="empty slim"><p>Select a voice track to add presets.</p></div>;
 const genres=['All',...Array.from(new Set(presets.map(p=>p.genre)))];
 const shown=presets.filter(p=>genre==='All'||p.genre===genre);
 const active=track.fxPresets??[];
 return <div className="fx-presets">
  <div className="fx-presets-head"><b>Presets</b><small>Added presets show under the track. Tap Remove to take one off.</small></div>
  <nav className="chips" aria-label="Preset genres">{genres.map(g=><button type="button" key={g} className={genre===g?'selected':''} onClick={()=>setGenre(g)}>{g}</button>)}</nav>
  <div className="fx-preset-list">{shown.map(p=>{const on=active.includes(p.name);return <div key={p.name} className={`fx-preset-card ${on?'on':''}`}><div className="fx-preset-thumb" style={{backgroundImage:`url(${presetImage(p.name)}),url(/images/studio-mix-console.webp)`}}/><div><b>{p.name}</b><small>{p.genre} · {p.desc}</small></div>{on?<button type="button" className="btn subtle sm" onClick={()=>s.removeFxPreset(p.name,track.id)}>Remove</button>:<button type="button" className="btn primary sm" onClick={()=>s.addFxPreset(p,track)}>Add</button>}</div>})}</div>
 </div>;
}

const dbFmt=(v:number)=>`${v>0?'+':''}${v.toFixed(1)} dB`;
const hzFmt=(f:number)=>f>=1000?`${(f/1000).toFixed(f>=10000?0:1)} kHz`:`${Math.round(f)} Hz`;
const freqToPos=(f:number)=>Math.round(Math.log(Math.max(20,f)/20)/Math.log(1000)*100),posToFreq=(p:number)=>Math.round(20*Math.pow(1000,p/100));
const BAND_NAMES=['Low shelf','Low-mid','High-mid','High shelf'];
function EffectPanel({effect,state,onChange,onPreview,previewing=false,onTune}:{effect:EffectKey;state:EffectState;onChange:(p:Partial<EffectState>)=>void;onReset?:()=>void;onPreview:()=>void;previewing?:boolean;onTune?:(strength:number,retuneMs:number)=>void}){
 // One control per effect: Strength. It sets the amount and, for wet effects, the wet/dry blend together.
 const isPitch=effect==='pitch';
 const wet=['reverb','echo','chorus','stereo','saturation','ringRobot','ringBell','ringTremor'].includes(effect);
 const setStrength=(v:number)=>{const amount=v<=0?0:Math.pow(v/100,.65)*100;onChange({amount,enabled:v>0,mix:wet?Math.min(100,Math.max(14,Math.round(amount*1.25+6))):100})};
 // Hard Tune strength is the Pitch effect's own tune strength (not the pitch shift). Moving it updates the live monitor at once and re-tunes the take after a short pause.
 const tuneTimer=useRef<number|undefined>(undefined);
 const retuneFor=retuneForStrength;
 const setTune=(v:number)=>{onChange({enabled:v>0,strength:v,retuneSpeedMs:retuneFor(v)});window.clearTimeout(tuneTimer.current);tuneTimer.current=window.setTimeout(()=>onTune?.(v,retuneFor(v)),350)};
 return <article className={`fx-panel ${state.enabled?'fx-active':''}`}>
  <div className="fx-head">
   <div className="fx-thumb" style={{backgroundImage:`url(/images/studio-${EFFECT_ART[effect]}.webp)`}}/>
   <div className="fx-title"><b>{isPitch?'Pitch':EFFECT_TITLE[effect]}</b><small>{state.enabled?'On':'Off'}</small></div>
   <button type="button" className="fx-preview" aria-label={previewing?'Stop preview':`Preview ${EFFECT_TITLE[effect]}`} onClick={onPreview}>{previewing?<Pause size={16}/>:<Play size={16}/>}<span>{previewing?'Stop':'Play'}</span></button>
   <Toggle on={state.enabled} label={`${EFFECT_TITLE[effect]} on or off`} onChange={v=>onChange({enabled:v})}/>
  </div>
  {isPitch?<Control label="Hard tune strength" value={state.strength??85} min={0} max={100} format={v=>v===0?'Off':`${v}%`} onChange={setTune}/>:<Control label="Strength" value={Math.pow(Math.max(0,Math.min(100,state.amount))/100,1/.65)*100} onChange={setStrength}/>}
  <p className="hint">{isPitch?'Hard tune snaps the voice to the project key. The slider sets how strongly; 100% is the classic hard-tuned sound.':effect==='voiceHigh'||effect==='voiceBaby'?'Raises pitch by changing playback speed, like Pitch, and adds a little tone. The slider sets how far it lifts.':effect==='voiceBehind'?'Makes the voice darker and more distant. The slider sets how far back it sits.':'One slider sets how strongly this effect is applied.'}</p>
 </article>;
}

function ClipMenu({s,menu,onClose,onTool,onRemoved,onMergePick}:{s:StudioState;menu:{trackId:string;clipId:string;rect:{left:number;top:number;width:number;height:number}};onClose:()=>void;onTool:(k:'shift'|'fade'|'denoise'|'deess')=>void;onRemoved:()=>void;onMergePick:()=>void}){
 const t=s.project?.tracks.find(x=>x.id===menu.trackId);
 const ref=useRef<HTMLDivElement>(null);
 // The menu opens on the tap's pointer-up, and the browser's click for that same tap lands on whatever sits under the finger.
 // Items ignore clicks until the menu has been open for a moment, so a stray tap can't trigger Copy, Time Shift or Fade.
 const armedAt=useRef(performance.now());
 useLayoutEffect(()=>{armedAt.current=performance.now()},[menu]);
 const [pos,setPos]=useState<{left:number;top:number}>({left:12,top:80});
 useEffect(()=>{
  const el=ref.current;if(!el)return;
  const w=el.offsetWidth,h=el.offsetHeight,vw=window.innerWidth,vh=window.innerHeight,r=menu.rect,gap=8;
  const left=Math.max(12,Math.min(vw-w-12,r.left));
  let top=r.top-h-gap;if(top<64)top=Math.min(vh-h-12,r.top+r.height+gap);
  setPos({left,top:Math.max(12,top)});
 },[menu]);
 if(!t)return null;
 const isBeat=t.kind==='beat';
 const items:{label:string;icon:ReactNode;run:()=>void;danger?:boolean;hide?:boolean;pro?:boolean}[]=[
  {label:'Snap to start',icon:<ArrowLeftRight size={16}/>,hide:(trackClips(t).find(x=>x.id===menu.clipId)?.offsetMs??0)<10,run:()=>{const cl=trackClips(t).find(x=>x.id===menu.clipId);if(cl)s.shiftClip(t.id,menu.clipId,-cl.offsetMs);onClose()}},
  {label:'Time Shift',icon:<ArrowLeftRight size={16}/>,run:()=>onTool('shift')},
  {label:'Fade',icon:<TrendingUp size={16}/>,run:()=>onTool('fade')},
  {label:'Merge with other clips',icon:<Layers size={16}/>,hide:trackClips(t).length<2,run:()=>onMergePick()},
  {label:'Copy',icon:<Copy size={16}/>,run:()=>{s.copyClip(t.id,menu.clipId);onClose()}},
  {label:'Paste at playhead',icon:<Layers size={16}/>,run:()=>{s.pasteClip(t.id);onClose()}},
  {label:'Paste after this clip',icon:<Layers size={16}/>,hide:!s.clipClipboard,run:()=>{const cl=trackClips(t).find(x=>x.id===menu.clipId);s.pasteClip(t.id,cl?cl.offsetMs/1000+cl.buffer.duration:undefined,'after this clip');onClose()}},
  {label:'De-esser',icon:<Wand2 size={16}/>,hide:isBeat,run:()=>onTool('deess')},
  {label:'Denoise Voice',icon:<Wand2 size={16}/>,hide:isBeat,pro:true,run:()=>onTool('denoise')},
  {label:'Auto Key Corrector',icon:<Wand2 size={16}/>,hide:isBeat,pro:true,run:()=>{void s.autoKeyClip(t.id,menu.clipId);onClose()}},
  {label:'Remove',icon:<Trash2 size={15}/>,danger:true,run:()=>{s.deleteClip(t.id,menu.clipId);onRemoved();onClose()}},
 ];
 return <div ref={ref} className="clip-menu" role="menu" aria-label="Clip actions" style={{left:pos.left,top:pos.top}}>
  {items.filter(i=>!i.hide).map(i=><button type="button" role="menuitem" key={i.label} className={i.danger?'danger':''} onClick={()=>{if(performance.now()-armedAt.current<500)return;i.run()}}><span>{i.label}{i.pro&&!s.isPro&&<em className="clip-pro">PRO</em>}</span>{i.icon}</button>)}
 </div>;
}

function ClipToolSheet({s,tool,onClose}:{s:StudioState;tool:{kind:'shift'|'fade'|'denoise'|'deess';trackId:string;clipId:string};onClose:()=>void}){
 const t=s.project?.tracks.find(x=>x.id===tool.trackId);
 const clip=t?trackClips(t).find(c=>c.id===tool.clipId):undefined;
 const [delta,setDelta]=useState(0);
 const [den,setDen]=useState(82);
 const [ds,setDs]=useState(68);
 const [dsMode,setDsMode]=useState('Soft S control');
 if(!t||!clip)return null;
 const dur=clipWindow(clip).seconds;
 if(tool.kind==='shift')return <Sheet title="Time Shift" eyebrow={t.name} subtitle="Move this clip earlier or later without changing its audio." onClose={onClose}>
  <div className="card">
   <Control label="Shift" value={delta} min={-300} max={300} step={1} format={nudgeFmt} onChange={setDelta}/>
   <div className="row gap-8 pad-top">{[-50,-10,10,50].map(v=><button type="button" key={v} className="btn subtle sm" onClick={()=>setDelta(d=>Math.max(-300,Math.min(300,d+v)))}>{v>0?'+':''}{v} ms</button>)}<button type="button" className="btn ghost sm" onClick={()=>setDelta(0)}>Reset</button></div>
   <p className="hint">Clip starts at {(clip.offsetMs/1000).toFixed(2)}s{delta?` → ${((clip.offsetMs+delta)/1000).toFixed(2)}s`:''}. Negative values pull it earlier to fix latency.</p>
  </div>
  <button type="button" className="btn primary lg full" onClick={()=>{s.shiftClip(t.id,clip.id,delta);onClose()}}>Apply shift</button>
 </Sheet>;
 if(tool.kind==='deess')return <Sheet title="De-esser" eyebrow={t.name} subtitle="Soften harsh S and T sounds in this clip, then apply." onClose={onClose}>
  <div className="card">
   <Control label="Strength" value={ds} min={5} max={100} step={5} format={v=>`${v}% · ${v<35?'Light':v<70?'Balanced':'Strong'}`} onChange={setDs}/>
   <div className="row gap-8 pad-top">{['Soft S control','Strong S control','Air control'].map(p=><button type="button" key={p} className={`btn sm ${dsMode===p?'primary':'subtle'}`} aria-pressed={dsMode===p} onClick={()=>setDsMode(p)}>{p.replace(' control','')}</button>)}</div>
   <p className="hint">Soft is gentle for most voices. Strong listens lower and cuts harder. Air tames very bright, hissy top end. Start around 50% and use Undo if it dulls the voice.</p>
  </div>
  <button type="button" className="btn primary lg full" onClick={()=>{void s.deEssClip(t.id,clip.id,ds,dsMode);onClose()}}>Apply de-esser</button>
 </Sheet>;
 if(tool.kind==='denoise')return <Sheet title="Denoise Voice" eyebrow={t.name} subtitle="Choose how much background noise to remove, then apply." onClose={onClose}>
  <div className="card">
   <Control label="Strength" value={den} min={5} max={100} step={5} format={v=>`${v}% · ${v<35?'Light':v<70?'Balanced':'Strong'}`} onChange={setDen}/>
   <p className="hint">Light keeps the voice natural and removes a little hiss. Strong removes more room noise but can sound thin or watery. Start around 65% and use Undo if it is too much.</p>
  </div>
  <button type="button" className="btn primary lg full" onClick={()=>{void s.denoiseClip(t.id,clip.id,den/100);onClose()}}>Apply denoise</button>
 </Sheet>;
 return null;
}


const TUNE_STYLES=[{name:'Smooth',strength:70,retune:retuneForStrength(70)},{name:'Studio',strength:88,retune:retuneForStrength(88)},{name:'Hard Tune',strength:100,retune:retuneForStrength(100)}];
/** One tap for the big sound: switches on Bass (Massive deep) and Punch (Punchy attack) together, both at full strength to start. Strength is then set on each tab. */
function applyBassPunch(s:StudioState,track:Track){
 s.updateTrack(track.id,t=>({...t,
  effects:{...t.effects,
   bass:{...t.effects.bass,enabled:true,amount:70,mix:100,preset:'Massive deep'},
   transient:{...t.effects.transient,enabled:true,amount:65,mix:100,preset:'Punchy attack'}},
  fxBase:t.fxBase?{...t.fxBase,bass:{...t.fxBase.bass,enabled:true,amount:70,mix:100,preset:'Massive deep'},transient:{...t.fxBase.transient,enabled:true,amount:65,mix:100,preset:'Punchy attack'}}:undefined,
  manualFx:[...new Set<EffectKey>([...(t.manualFx??[]),'bass','transient'])]}));
 s.setEffectTab('bass');
 s.notify(`Bass & Punch on for ${track.name}`);
}
function FxList({s,track}:{s:StudioState;track:Track}){
 return <nav className="fx-tabs fx-sublist" aria-label="Effects in FX"><button type="button" className="fx-bass-punch" onClick={()=>applyBassPunch(s,track)}>Bass &amp; Punch</button>{FX_GROUP.map(k=><button type="button" key={k} className={`${s.effectTab===k?'chosen':''} ${track.effects[k].enabled?'enabled':''}`} aria-pressed={s.effectTab===k} onClick={()=>{if(!track.effects[k].enabled){s.addEffect(k,track);if(k==='pitch')void s.autoTune(100,2)}s.setEffectTab(k)}}>{EFFECT_TAB[k]}</button>)}</nav>;
}
