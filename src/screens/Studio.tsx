import {Fragment,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {CSSProperties,ReactNode,PointerEvent as ReactPointerEvent} from 'react';
import {perfTier,setAudioSafeMode,isAudioSafeMode} from '../perf';
import {SkipBack,ArrowLeft,LoaderCircle,AudioLines,Download,Headphones,Layers,Menu,Mic2,MoreHorizontal,Music2,Pause,Play,Plus,RotateCcw,Save,Search,SlidersHorizontal,Sparkles,Volume2,VolumeX,Package,Copy,Move,Settings2,Clock3,Settings,AudioWaveform,Activity,ChevronDown,ArrowLeftRight,TrendingUp,Wand2,Trash2,Send,X,SlidersVertical} from 'lucide-react';
import type {Studio as StudioState} from '../useStudio';
import {haptic} from '../haptics';
import {IconButton,Sheet,Control,Toggle,Waveform,Picker} from '../components/ui';
import MeterPanel from '../components/Meters';
import AutomationEditor from '../components/Automation';
import {EffectKey,EffectState,Track,presets,pitchSemitones,defaultEffects,trackSpan,trackClips,trackRate,isEmptyTrack,NUDGE_MIN,NUDGE_MAX,DEFAULT_EQ_BANDS,type EqBand} from '../audio';
import {VOCAL_PLUGINS} from '../plugins';
import {laneOf} from '../automation';
import {EFFECT_ART,EFFECT_ORDER,EFFECT_TAB,EFFECT_PRESETS,EFFECT_TITLE,AMOUNT_LABEL,PRESET_AMOUNT,CHOIR_SPEC,TRACK_COLORS,fmtTime,FX_GROUP,FX_CATEGORIES,categoryOf,presetImage,asScale,SUB_FX,subFxDef,subFxValue,activeSubFx,isSubFx,type SubFxKey} from '../lib';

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
 let pitch=0,retune=18,comp='Moderate',compAmount=50,eq='Vocal clarity',bass=36,bassPreset='Warmth',chorus=0,sat=12,stereo=0,rev='Small club',revAmount=24,revMix=16,echo='8th note bounce',echoAmount=0,echoMix=0,exciter=0,character:EffectKey|undefined,characterAmount=0,transpose=0;
 switch(name){
  case 'Hard Tune':pitch=98;retune=2;comp='Rap';compAmount=72;eq='Brightness';bass=42;chorus=12;revAmount=20;break;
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
  case 'High Pitch':pitch=100;retune=2;transpose=12;eq='Brightness';break;
  case 'Baby Voice':pitch=94;retune=5;transpose=5;eq='Brightness';chorus=18;break;
  case 'Behind You':pitch=72;character='autopan';characterAmount=68;stereo=58;rev='Large hall';revAmount=48;break;
  case 'Vinyl Tape':pitch=60;character='lofitape';characterAmount=55;put('vinyl',{amount:38,mix:32,preset:'Dusty record'});sat=32;break;
  case 'Telephone':pitch=0;eq='Telephone';comp='Pop';compAmount=55;revAmount=0;break;
  case 'Space Echo':pitch=75;echo='Ping-pong';echoAmount=72;echoMix=34;rev='Large hall';revAmount=46;stereo=70;break;
 }
 if(name==='Clean'){
  s.updateTrack(track.id,t=>({...t,effects:defaultEffects(),plugins:undefined,fxPresets:['Clean'],manualFx:[],pitchSemitones:0}));
  void s.autoTune(0,retune);s.notify('Clean vocal chain applied');return;
 }
 if(pitch>0)put('pitch',{strength:pitch,retuneSpeedMs:retune,mix:100,preset:pitch>=90?'Hard Tune':'Natural'});
 put('compressor',{preset:comp,amount:compAmount});
 put('eq',{preset:eq,amount:56});
 put('bass',{preset:bassPreset,amount:bass,mix:100});
 if(chorus>0)put('chorus',{preset:'Wide chorus',amount:chorus,mix:Math.min(60,chorus*.55)});
 if(sat>0)put('saturation',{preset:'Warm tape',amount:sat,mix:26});
 if(stereo>0)put('stereo',{preset:'Wide vocal',amount:stereo,mix:stereo});
 if(revAmount>0)put('reverb',{preset:rev,amount:revAmount,mix:revMix});
 if(echoAmount>0)put('echo',{preset:echo,amount:echoAmount,mix:echoMix,timeMs:echo==='Slapback'?110:echo==='Ping-pong'?360:240,feedback:28});
 if(exciter>0)put('exciter',{preset:'Air lift',amount:exciter,mix:28});
 if(character&&character!=='vinyl')put(character,{preset:character==='ringRobot'?'Robot voice':character==='ringBell'?'Metallic bell':character==='autopan'?'Smooth sweep':'Warm cassette',amount:characterAmount,mix:character==='autopan'?100:55});
 put('deesser',{preset:'Soft S control',amount:34});
 put('limiter',{preset:'Transparent peak',amount:35});
 s.updateTrack(track.id,t=>({...t,effects:fx,plugins:{mudCut:.65,presence:.60,air:.55},fxPresets:[name],manualFx:[],pitchSemitones:transpose}));
 if(pitch>0)void s.autoTune(pitch,retune);
 s.notify(`${name} applied to ${track.name}`);
}

export default function Studio({s}:{s:StudioState}){
 const [fxCard,setFxCard]=useState<DockKey|null>(null);
 const [addOpen,setAddOpen]=useState(false);
 const [mixerOpen,setMixerOpen]=useState(false);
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
 const lead=0,lowTier=perfTier()==='low';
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
 const [latencyMs,setLatencyMs]=useState(()=>{try{return Number(localStorage.getItem('dfox.latency-ms'))||0}catch{return 0}});
 const [tapTimes,setTapTimes]=useState<number[]>([]);
 const metroRef=useRef<{timer:number;next:number;beat:number}>({timer:0,next:0,beat:0});
 const persist=(key:string,value:string)=>{try{localStorage.setItem(key,value)}catch{s.notify('Could not persist this setting on this device')}};
 const snapTime=(sec:number)=>snapOn?Math.max(0,Math.round(sec*bpm/60*4)/(bpm/60*4)):Math.max(0,sec);
 const tapTempo=()=>{const now=performance.now(),recent=[...tapTimes.filter(t=>now-t<4000),now];setTapTimes(recent);if(recent.length>=2){const gaps=recent.slice(1).map((t,i)=>t-recent[i]).filter(x=>x>250&&x<2000);if(gaps.length){const next=Math.round(Math.max(40,Math.min(240,60000/(gaps.reduce((a,b)=>a+b,0)/gaps.length))));setBpm(next);persist('dfox.bpm',String(next))}}};
 useEffect(()=>{if(!(s.recording||s.playing)||metroVolume<=0){if(metroRef.current.timer)window.clearInterval(metroRef.current.timer);metroRef.current.timer=0;return}const ctx=s.engine.ctx;if(!ctx)return;let next=ctx.currentTime+.04;const interval=60/bpm;const tick=()=>{const now=ctx.currentTime;while(next<now+.12){const osc=ctx.createOscillator(),gain=ctx.createGain();osc.frequency.value=metroRef.current.beat%4===0?1200:850;gain.gain.setValueAtTime(Math.max(.0001,metroVolume/100*.12),next);gain.gain.exponentialRampToValueAtTime(.0001,next+.035);osc.connect(gain);gain.connect(ctx.destination);osc.start(next);osc.stop(next+.04);metroRef.current.beat++;next+=interval}};metroRef.current.timer=window.setInterval(tick,25);return()=>{if(metroRef.current.timer)window.clearInterval(metroRef.current.timer);metroRef.current.timer=0}},[s.recording,s.playing,metroVolume,bpm,s.engine]);
 useEffect(()=>()=>{if(metroRef.current.timer)window.clearInterval(metroRef.current.timer)},[]);
 const [lyrics,setLyrics]=useState('');
 const [selectedLyricsSheetId,setSelectedLyricsSheetId]=useState('');
 const [selectedClipId,setSelectedClipId]=useState<string|undefined>(undefined);
 const [selectedClipIds,setSelectedClipIds]=useState<string[]>([]);
 const [clipMergeTrackId,setClipMergeTrackId]=useState<string|undefined>(undefined);
 const [clipMenu,setClipMenu]=useState<{trackId:string;clipId:string;rect:{left:number;top:number;width:number;height:number}}|null>(null);
 const [clipTool,setClipTool]=useState<{kind:'shift'|'fade'|'denoise'|'autoclean';trackId:string;clipId:string}|null>(null);
 const pinch=useRef<number|null>(null);
 const timelineWidth=Math.max(560,(len+20)*pxPerSecond);
 const tick=len<=40?5:len<=120?15:30;
 const ticks=useMemo(()=>{const a:number[]=[];for(let t=0;t<=len;t+=tick)a.push(t);return a},[len,tick]);

 const timeRef=useRef<HTMLSpanElement>(null),headRef=useRef<HTMLDivElement>(null),meterRef=useRef<HTMLDivElement>(null),timelineScrollRef=useRef<HTMLDivElement>(null);
 const userScrollAt=useRef(0);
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
  const f=()=>{centerPx.current=0};f();
  const ro=new ResizeObserver(f);ro.observe(el);return()=>ro.disconnect();
 },[p?.id,lyricsMode]);
 useEffect(()=>{
  const e=s.engine;let raf=0,frameNo=0;
  const frame=()=>{
   frameNo++;const live=e.recording||e.playing,sc=timelineScrollRef.current;
   // The white line can sit anywhere: drag it, or tap the ruler / an empty lane spot. While playing or recording the tracks scroll
   // under it so it stays where you put it; while stopped it simply marks the position and scrolls with the tracks.
   const vw=sc?Math.max(60,sc.clientWidth-104):300;let t:number,xh:number;
   if(e.playing)t=e.position();
   else if(e.recording)t=e.recordFrom+(performance.now()-e.recordStart)/1000;
   else t=e.headSec;
   t=Math.max(0,t);e.headSec=t;
   if(live&&sc){const A=Math.min(Math.max(anchorX.current,Math.min(vw*.35,140)),vw*.6),target=Math.max(0,t*pxPerSecond-A);if(Math.abs(sc.scrollLeft-target)>.5)sc.scrollLeft=target;xh=t*pxPerSecond-target}
   else{xh=t*pxPerSecond-(sc?sc.scrollLeft:0);anchorX.current=Math.max(0,Math.min(vw,xh))}
   xh=Math.max(0,Math.min(vw,xh));
   if(headRef.current)headRef.current.style.left=`${104+xh}px`;
   if(lowTier&&frameNo%3!==0){raf=requestAnimationFrame(frame);return}
   if(timeRef.current){const txt=fmtTime(t);if(timeRef.current.textContent!==txt)timeRef.current.textContent=txt}
   if(meterRef.current)meterRef.current.style.transform=`scaleX(${live||s.monitorOn?e.level():0})`;
   const cv=liveRef.current;
   if(cv&&sc&&e.recording){
    const dpr=Math.min(2,window.devicePixelRatio||1),w=Math.max(1,Math.round(vw)),h=Math.max(1,cv.parentElement?.clientHeight||60);
    if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);cv.style.width=`${w}px`;cv.style.height=`${h}px`}
    cv.style.left=`${sc.scrollLeft}px`;
    const g=cv.getContext('2d');
    if(g){
     g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,w,h);
     const start=e.liveStartSec??e.recordFrom,pps=e.ctx.sampleRate/e.livePeakStep,peaks=e.livePeaks,x0=Math.max(0,start*pxPerSecond-sc.scrollLeft),x1=Math.min(w,t*pxPerSecond-sc.scrollLeft);
     if(x1>x0){g.fillStyle='rgba(255,59,48,.16)';g.fillRect(x0,0,x1-x0,h)}
     g.fillStyle='#ff3b30';const mid=h/2;
     for(let x=0;x<w;x+=2){
      const ts=(sc.scrollLeft+x)/pxPerSecond-start,te=(sc.scrollLeft+x+2)/pxPerSecond-start;
      if(te<0||ts>t-start)continue;
      const i0=Math.max(0,Math.floor(ts*pps)),i1=Math.min(peaks.length-1,Math.max(i0,Math.floor(te*pps)));
      let m=0;for(let i=i0;i<=i1;i++)if(peaks[i]>m)m=peaks[i];
      const bh=Math.max(1.5,Math.min(1,m*3)*(h-16));g.fillRect(x,mid-bh/2,1.5,bh);
     }
    }
   }
   raf=requestAnimationFrame(frame);
  };
  frame();return()=>cancelAnimationFrame(raf);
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
   <div className="top-actions"><IconButton label="Level meters and key" pressed={meterOpen} onClick={toggleMeters}><Activity/></IconButton><IconButton label="Studio settings" onClick={()=>setSettingsOpen(true)}><Settings/></IconButton></div>
  </header>

  <section className="vocal-quick-studio" aria-label="One-tap vocal studio">
   <div className="vocal-quick-head"><div><span className="eyebrow">VOCAL CHAIN</span><b>{cur?.fxPresets?.[0] || 'One-tap vocal sound'}</b></div><div className="vocal-head-actions"><button type="button" className="vocal-preset-open" onClick={()=>setVocalPresetOpen(true)}>Preset <ChevronDown size={15}/></button><button type="button" className="vocal-preset-open" aria-expanded={vocalPanelExpanded} onClick={()=>setVocalPanelExpanded(v=>!v)}>{vocalPanelExpanded?'Collapse':'Open FX'} <ChevronDown size={15}/></button></div></div>
   {cur&&cur.kind!=='beat'?<>
    <div className="vocal-node-row">
     {([['FX','fx'],['COMP','compressor'],['EQ','eq'],['ECHO','echo'],['VERB','reverb']] as const).map(([label,key],i)=><button type="button" key={key} className={`vocal-node ${vocalNodeTab===key?'active':''}`} onClick={()=>{setVocalNodeTab(key);setVocalPanelExpanded(true)}}><span>{i+1}</span><b>{label}</b><small>{key==='fx'?(cur.effects.pitch.enabled?'Tuned':'Off'):cur.effects[key].enabled?cur.effects[key].preset:'Off'}</small></button>)}
    </div>
    {vocalPanelExpanded&&<div className="vocal-expanded-panel">
    <div className="vocal-chip-panel" aria-label={`${vocalNodeTab} quick presets`}>
     {vocalNodeTab==='fx'?VOCAL_PACK_GROUPS.map(group=><div className="vocal-pack-category" key={group.label}><b>{group.label}</b><div>{group.names.map(name=><button type="button" key={name} className="vocal-chip" onClick={()=>applyQuickVocalPack(s,cur,name)}>{name}</button>)}</div></div>):
      (vocalNodeTab==='compressor'?['Rap','Pop','Moderate','Parallel Compression','Blasted']:vocalNodeTab==='eq'?['Low and high boost','Vocal clarity','Mid-range scoop','Brightness','Telephone']:vocalNodeTab==='echo'?['8th note bounce','Right to left','Slapback','Resonant buzz','Dream tail']:['Small club','Medium room','Large hall','Stereo width','Cathedral']).map(name=>{
       const key:EffectKey=vocalNodeTab==='compressor'?'compressor':vocalNodeTab==='eq'?'eq':vocalNodeTab==='echo'?'echo':'reverb';
       const patch:Partial<EffectState>=key==='compressor'?{preset:name,amount:name==='Blasted'?92:name==='Rap'?76:name==='Pop'?58:48}:key==='eq'?{preset:name,amount:50}:key==='echo'?{preset:name==='Dream tail'?'8th note bounce':name,amount:32,mix:22}:{preset:name,amount:name==='Cathedral'?65:42,mix:22};
       return <button type="button" key={name} className="vocal-chip" onClick={()=>s.updateTrack(cur.id,t=>({...t,effects:{...t.effects,[key]:{...t.effects[key],...patch,enabled:true}}}))}>{name}</button>;
      })}
    </div>
    <div className="vocal-quick-controls">
     <label>Pitch correction <b>{cur.effects.pitch.strength??85}%</b><input aria-label="Pitch correction strength" type="range" min="0" max="100" value={cur.effects.pitch.strength??85} onChange={e=>{s.updateTrack(cur.id,t=>({...t,effects:{...t.effects,pitch:{...t.effects.pitch,enabled:Number(e.target.value)>0,strength:Number(e.target.value),retuneSpeedMs:Number(e.target.value)>=85?2:Number(e.target.value)>=65?8:Math.round(80-(Number(e.target.value)*.85))}}}));window.clearTimeout(vocalTuneTimer.current);vocalTuneTimer.current=window.setTimeout(()=>void s.autoTune(Number(e.target.value),Number(e.target.value)>=85?2:Number(e.target.value)>=65?8:Math.round(80-(Number(e.target.value)*.85))),450)}}/></label>
     <button type="button" className="pro-tweaks-toggle" onClick={()=>setProTweaksOpen(v=>!v)}>{proTweaksOpen?'Hide':'Pro Tweaks'} <ChevronDown size={14}/></button>
    </div>
    {proTweaksOpen&&<div className="vocal-pro-note"><b>Advanced controls</b><p>Open FX to adjust individual effect parameters. Raw DSP controls remain grouped by effect to avoid accidental changes while recording.</p><button type="button" className="btn subtle sm" onClick={()=>s.setScreen('fx')}>Open full FX controls</button></div>}
     </div>}
   </>:<div className="vocal-quick-empty">Select or create a vocal track to shape your sound.</div>}
  </section>
  {vocalPresetOpen&&<Sheet title="One-Tap Vocal Presets" eyebrow="Artist & vibe chains" subtitle="Each preset configures pitch, compression, EQ, echo and reverb together." onClose={()=>setVocalPresetOpen(false)}>
   {cur&&cur.kind!=='beat'&&<button type="button" className="btn primary full" onClick={()=>s.setModal({kind:'prompt',title:'Save vocal preset as',placeholder:'My signature sound',confirmLabel:'Save preset',onConfirm:name=>{const clean=name.trim().slice(0,40);if(!clean)return;setSavedVocalPresets(v=>[...v.filter(x=>x.name.toLowerCase()!==clean.toLowerCase()),{id:`vp-${Date.now()}`,name:clean,effects:cur.effects,plugins:cur.plugins}]);s.notify(`${clean} saved`)}})}><Save size={15}/> Save As</button>}
   {savedVocalPresets.length>0&&<div className="saved-vocal-presets"><b>Your presets</b>{savedVocalPresets.map(preset=><div key={preset.id}><button type="button" onClick={()=>{if(!cur||cur.kind==='beat')return;s.updateTrack(cur.id,t=>({...t,effects:preset.effects,plugins:preset.plugins,fxPresets:[preset.name],manualFx:[]}));const pitch=preset.effects.pitch;void s.autoTune(pitch.enabled?pitch.strength||0:0,pitch.retuneSpeedMs||18);setVocalPresetOpen(false);s.notify(`${preset.name} loaded`)}}>{preset.name}</button><button type="button" aria-label={`Delete ${preset.name}`} onClick={()=>setSavedVocalPresets(v=>v.filter(x=>x.id!==preset.id))}>×</button></div>)}</div>}
   <div className="vocal-preset-grid">{[
    {name:'Afrobeats Hit',desc:'Warm chest, crisp air and rhythmic space',pitch:88,comp:66,eq:'Low and high boost',echo:'8th note bounce',reverb:'Small club',bass:68,sat:24},
    {name:'Punchy Bass Vocal',desc:'Full low-end weight with a tight, punchy attack',pitch:88,comp:78,eq:'Low and high boost',echo:'Slapback',reverb:'Small club',bass:76,sat:28,punch:46},
    {name:'Hard Trap',desc:'Hard tune, tight punch and bright presence',pitch:98,comp:86,eq:'Brightness',echo:'Slapback',reverb:'Small club',bass:42,sat:38},
    {name:'Bass Rap Boss',desc:'Heavy vocal body with forward attack',pitch:90,comp:82,eq:'Low and high boost',echo:'Right to left',reverb:'Medium room',bass:82,sat:35},
    {name:'Smooth R&B / P-Tain',desc:'Soft tuning, rounded warmth and lush tail',pitch:72,comp:48,eq:'Vocal clarity',echo:'Dream tail',reverb:'Large hall',bass:54,sat:16},
    {name:'Radio Pop',desc:'Clear, controlled and polished',pitch:84,comp:62,eq:'Brightness',echo:'Slapback',reverb:'Medium room',bass:36,sat:18},
    {name:'Podcast / Studio Clean',desc:'Natural tone, close and dry',pitch:0,comp:58,eq:'Vocal clarity',echo:'Slapback',reverb:'Small club',bass:28,sat:8},
    {name:'Wide Doubler',desc:'Wide stereo vocal with gentle ambience',pitch:78,comp:54,eq:'Vocal clarity',echo:'Right to left',reverb:'Stereo width',bass:38,sat:14}
   ].map(preset=><button type="button" key={preset.name} className="vocal-preset-card" onClick={()=>{if(!cur||cur.kind==='beat'){s.notify('Select a vocal track first');return}const base=defaultEffects();const next={...base};const put=(k:EffectKey,patch:Partial<EffectState>)=>{next[k]={...next[k],...patch,enabled:true}};if(preset.pitch>0)put('pitch',{strength:preset.pitch,amount:50,mix:100,preset:'Hard Tune',retuneSpeedMs:preset.pitch>=90?2:preset.pitch>=80?5:16});put('compressor',{amount:preset.comp,preset:preset.comp>=80?'Blasted':preset.comp>=60?'Rap':'Pop'});put('eq',{amount:50,preset:preset.eq});put('echo',{amount:30,mix:22,preset:preset.echo==='Dream tail'?'8th note bounce':preset.echo,timeMs:preset.echo==='Slapback'?110:240,feedback:28});put('reverb',{amount:42,mix:preset.reverb==='Large hall'?34:18,preset:preset.reverb==='Stereo width'?'Stereo width':preset.reverb});put('bass',{amount:preset.bass,mix:100,preset:preset.bass>=65?'Deep bass':'Warmth'});if(preset.punch)put('transient',{amount:preset.punch,preset:'Punchy attack'});put('saturation',{amount:preset.sat,mix:24,preset:'Warm tape'});put('deesser',{amount:42,preset:'Soft S control'});put('gate',{amount:28,preset:'Room noise'});put('highpass',{amount:16,preset:'Vocal rumble cut'});if(preset.name==='Podcast / Studio Clean'){next.echo.enabled=false;next.reverb.enabled=false;}s.updateTrack(cur.id,t=>({...t,effects:next,fxPresets:[preset.name],fxBase:undefined,manualFx:[]}));void s.autoTune(preset.pitch,preset.pitch>=90?2:preset.pitch>=80?5:16);setVocalPresetOpen(false);s.notify(`${preset.name} applied to ${cur.name}`)}}><b>{preset.name}</b><span>{preset.desc}</span><small>Apply full chain <ArrowLeftRight size={12}/></small></button>)}</div>
  </Sheet>}

  <section className="transport-readout" aria-label="Transport">
   <span ref={timeRef} className={`time ${s.recording?'rec':''}`}>00:00.0</span>
   <div className="meter" aria-hidden="true"><div ref={meterRef}/></div>
   {s.recording&&<span className="rec-badge">● REC</span>}
   {s.preparingCount>0&&<span className="prep-badge" role="status">Preparing {s.preparingCount}…</span>}
  </section>
  {meterOpen&&<MeterPanel engine={s.engine}/>}

  {!lyricsMode&&<section className={`timeline ${gridOn?'grid-visible':''}`} aria-label="Timeline" onTouchStart={e=>{if(e.touches.length===2)pinch.current=Math.abs(e.touches[0].clientX-e.touches[1].clientX)}} onTouchMove={e=>{if(e.touches.length===2&&pinch.current!==null){const d=Math.abs(e.touches[0].clientX-e.touches[1].clientX);if(Math.abs(d-pinch.current)>18){setPxPerSecond(v=>Math.max(20,Math.min(120,v*(d>pinch.current! ? 1.08:.92))));pinch.current=d}}}} onTouchEnd={()=>{pinch.current=null}} style={{'--info-w':'104px','--timeline-width':`${timelineWidth}px`,'--lead':`${lead}px`,'--grid-step':`${Math.max(4,pxPerSecond*60/bpm/4)}px`} as CSSProperties}>
   <div ref={headRef} className="playhead-fixed" aria-hidden="true" onPointerDown={e=>{if(s.engine.playing||s.engine.recording)return;e.preventDefault();e.stopPropagation();(e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);dragHead.current=true;moveHead(e.clientX)}} onPointerMove={e=>{if(dragHead.current)moveHead(e.clientX)}} onPointerUp={()=>{dragHead.current=false}} onPointerCancel={()=>{dragHead.current=false}}/>
   <div className="timeline-x" ref={timelineScrollRef} onTouchMove={()=>{userScrollAt.current=performance.now();setClipMenu(m=>m?null:m)}} onWheel={()=>{userScrollAt.current=performance.now();setClipMenu(m=>m?null:m)}}>
   <div className="ruler" style={{width:timelineWidth+124+lead}}><div className="ruler-spacer"/><div className="ruler-scale" style={{width:timelineWidth}} onClick={e=>{if(s.engine.playing||s.engine.recording)return;const r=e.currentTarget.getBoundingClientRect();s.engine.headSec=snapTime((e.clientX-r.left)/pxPerSecond)}}>{ticks.map(t=><span key={t} style={{left:`${t*pxPerSecond}px`}}>{fmtTime(t,false)}</span>)}</div></div>
   <div className="track-scroll"><div className="track-list" style={{width:timelineWidth+124+lead}}>
    <button type="button" className="add-track-row" onClick={s.addLayer} aria-label="Add layer"><Plus size={18}/><span>Add layer</span></button>
    {s.recording&&<div className="track-row is-live"><div className="track-info"><span className="track-icon" style={{color:'#ff3b30'}}><Mic2 size={17}/></span><div className="track-name"><b>Recording</b><small>Live</small></div></div><div className="track-lane"><canvas ref={liveRef} className="live-wave" aria-hidden="true"/></div></div>}
    {displayTracks.map(t=>{
     const span=trackSpan(t),start=Math.max(0,span.offset),width=Math.max(1.5,(span.end-start)*pxPerSecond);
     return <Fragment key={t.id}><div className={`track-row ${t.kind==='beat'?'is-beat':''} ${s.armedTrackId===t.id?'armed':''} ${cur?.id===t.id?'selected':''} ${t.muted?'is-muted':''} ${s.mergeSelection.includes(t.id)?'merge-selected':''}`} onClick={e=>{const target=e.target as HTMLElement;if(longPressed.current){longPressed.current=false;return}if(target.closest('.clip,.track-buttons,.track-more,.track-mute'))return;if(!s.engine.playing&&!s.engine.recording){const lane=target.closest('.track-lane') as HTMLElement|null;if(lane)s.engine.headSec=snapTime((e.clientX-lane.getBoundingClientRect().left)/pxPerSecond)}s.setSelected(t.id)}} onPointerDown={e=>{rowDown.current={x:e.clientX,y:e.clientY};longPressed.current=false;holdTimer.current=window.setTimeout(()=>{longPressed.current=true;s.setSelected(t.id);s.toggleMergeSelection(t);s.notify(s.mergeSelection.includes(t.id)?'Removed from merge selection':'Added to merge selection · long-press more clips to merge')},520)}} onPointerUp={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerLeave={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerCancel={()=>{if(holdTimer.current)window.clearTimeout(holdTimer.current)}} onPointerMove={e=>{if(holdTimer.current&&Math.hypot(e.clientX-rowDown.current.x,e.clientY-rowDown.current.y)>10)window.clearTimeout(holdTimer.current)}} onContextMenu={e=>e.preventDefault()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const from=e.dataTransfer.getData('text/plain');if(from)s.reorderTrack(from,t.id)}}>
      <div className="track-info" onPointerDown={e=>{e.currentTarget.draggable=e.pointerType==='mouse'}} onDragStart={e=>{e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='move'}}>
       <span className="track-icon" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={17}/>:t.kind==='choir'?<Layers size={17}/>:<Mic2 size={17}/>}</span>
       <div className="track-name" role="button" tabIndex={0} aria-label={t.kind==='beat'?t.name:`${s.armedTrackId===t.id?'Disarm':'Arm'} ${t.name} for recording`} onClick={e=>{e.stopPropagation();s.armTrack(t)}} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();s.armTrack(t)}}}><b>{t.name}</b><small>{s.armedTrackId===t.id?(isEmptyTrack(t)?'● Armed · ready to record':'● Armed · will replace take'):t.kind==='beat'?'Beat':t.kind==='choir'?`Choir ${semi(t)>0?'+':''}${semi(t)} st`:isEmptyTrack(t)?'Tap label to record':'Voice · tap label to re-record'}</small>{t.fxPresets?.length?<div className="track-fx-chips">{t.fxPresets.map(n=><span key={n} className="track-fx-chip">{n}<button type="button" aria-label={`Remove ${n} from ${t.name}`} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();s.removeFxPreset(n,t.id)}}>×</button></span>)}</div>:null}</div>
       <button type="button" className={`track-mute ${t.muted?'on':''}`} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onPointerDown={e=>e.stopPropagation()} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}));s.notify(t.muted?`${t.name} unmuted`:`${t.name} muted`)}}>{t.muted?<VolumeX size={18}/>:<Volume2 size={18}/>}</button>
       <button type="button" className="track-more" aria-label={`Actions for ${t.name}`} onClick={e=>{e.stopPropagation();s.setSelected(t.id);s.trackActions(t,selectedClipId)}}><MoreHorizontal size={16}/></button>
       <div className="track-buttons">
        <button type="button" className={t.muted?'on':''} aria-pressed={t.muted} aria-label={t.muted?`Unmute ${t.name}`:`Mute ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,muted:!x.muted}))}}>{t.muted?<VolumeX size={14}/>:<Volume2 size={14}/>}</button>
        <button type="button" className={t.solo?'on solo':''} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} onClick={e=>{e.stopPropagation();s.updateTrack(t.id,x=>({...x,solo:!x.solo}))}}>S</button>
        <button type="button" className={s.armedTrackId===t.id?'arm-on':''} aria-pressed={s.armedTrackId===t.id} aria-label={s.armedTrackId===t.id?`Disarm ${t.name}`:`Arm ${t.name} for a new take`} onClick={e=>{e.stopPropagation();s.setArmedTrackId(s.armedTrackId===t.id?null:t.id);s.setSelected(t.id)}}>{s.armedTrackId===t.id?'● ARM':'ARM'}</button>
       </div>
      </div>
      <div className="track-lane">{trackClips(t).filter(c=>c.buffer.length>1).map(c=>{
       const rate=trackRate({...t,pitchSemitones:c.pitchSemitones??t.pitchSemitones,effects:c.effects||t.effects});
       const clipStart=Math.max(0,c.offsetMs/1000),clipWidth=Math.max(1.5,c.buffer.duration/rate*pxPerSecond);
       return <Fragment key={c.id}><button type="button" className={`clip ${cur?.id===t.id&&selectedClipId===c.id?'clip-selected':''} ${selectedClipIds.includes(c.id)?'merge-selected':''}`} aria-label={`Select clip in ${t.name}`} aria-pressed={cur?.id===t.id&&selectedClipId===c.id} onPointerDown={e=>{e.stopPropagation();const liftEl=e.currentTarget as HTMLButtonElement;liftEl.setPointerCapture(e.pointerId);longPressed.current=false;const target=e.target as HTMLElement;const mode=target.closest('.clip-handle-left')?'left':target.closest('.clip-handle-right')?'right':'move';clipGesture.current={id:t.id,clipId:c.id,mode,startX:e.clientX,offset:c.offsetMs,duration:c.buffer.duration,moved:false,t0:performance.now(),sx:timelineScrollRef.current?.scrollLeft||0,sy:timelineScrollRef.current?.scrollTop||0,lastX:e.clientX};holdTimer.current=window.setTimeout(()=>{const g=clipGesture.current;if(g&&!g.moved&&g.mode==='move'&&g.id===t.id&&g.clipId===c.id){longPressed.current=true;g.lifted=true;setClipMenu(null);s.setSelected(t.id);setSelectedClipId(c.id);liftEl.classList.add('lifted');(liftEl.nextElementSibling as HTMLElement|null)?.classList.add('on');startEdge(liftEl);haptic.press()}},360)}} onPointerMove={e=>{const g=clipGesture.current;if(!g||g.id!==t.id||g.clipId!==c.id)return;const dx=e.clientX-g.startX;const isSel=cur?.id===t.id&&selectedClipId===c.id;if(g.mode==='move'&&!isSel&&!g.lifted)return;if(Math.abs(dx)>14||(g.lifted&&Math.abs(dx)>1)){g.moved=true;setClipMenu(null);if(holdTimer.current)window.clearTimeout(holdTimer.current);const el=e.currentTarget as HTMLButtonElement;if(g.mode==='move'){g.lastX=e.clientX;applyLift(g,el);}else if(g.mode==='left'){const d=Math.max(0,Math.min(g.duration-.01,dx/pxPerSecond));el.style.left=`calc(var(--lead, 0px) + ${clipStart*pxPerSecond+d*pxPerSecond}px)`;el.style.width=`${Math.max(1,(g.duration-d)*pxPerSecond)}px`}else{const d=Math.max(.01,Math.min(g.duration,g.duration+dx/pxPerSecond));el.style.width=`${Math.max(1,d*pxPerSecond)}px`}}}} onPointerUp={e=>{e.stopPropagation();if(holdTimer.current)window.clearTimeout(holdTimer.current);const g=clipGesture.current;clipGesture.current=null;stopEdge();(e.currentTarget as HTMLButtonElement).classList.remove('lifted');((e.currentTarget as HTMLElement).nextElementSibling as HTMLElement|null)?.classList.remove('on');if(g?.moved){const dx=g.mode==='move'&&g.dx!==undefined?g.dx:e.clientX-g.startX,delta=dx/pxPerSecond;if(g.mode==='move')s.moveClip(t.id,snapOn?Math.round((c.offsetMs/1000+delta)*bpm/15)/(bpm/15)-c.offsetMs/1000:delta,c.id);else if(g.mode==='left')s.trimTrack(t.id,Math.max(0,delta),g.duration,c.id);else s.trimTrack(t.id,0,Math.max(.01,g.duration+delta),c.id);(e.currentTarget as HTMLButtonElement).style.transform='';}else if(!longPressed.current){if(s.engine.playing||s.engine.recording){if(g&&performance.now()-g.t0<500&&Math.abs(e.clientX-g.startX)<=10)s.notify('Pause to edit clips');(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId);return}const sc=timelineScrollRef.current,real=g&&performance.now()-g.t0<500&&Math.abs((sc?.scrollLeft||0)-g.sx)<4&&Math.abs((sc?.scrollTop||0)-g.sy)<4&&Math.abs(e.clientX-g.startX)<=10;if(!real){(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId);return}if(clipMergeTrackId===t.id){(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId);setSelectedClipId(c.id);setSelectedClipIds(ids=>ids.includes(c.id)?ids.filter(x=>x!==c.id):[...ids,c.id]);return}if(clipMenu?.clipId===c.id){setClipMenu(null)}else{const r=(e.currentTarget as HTMLButtonElement).getBoundingClientRect();s.setSelected(t.id);setSelectedClipId(c.id);setClipMenu({trackId:t.id,clipId:c.id,rect:{left:r.left,top:r.top,width:r.width,height:r.height}})}}(e.currentTarget as HTMLButtonElement).releasePointerCapture?.(e.pointerId)}} onPointerCancel={e=>{const el=e.currentTarget as HTMLButtonElement;stopEdge();el.classList.remove('lifted');(el.nextElementSibling as HTMLElement|null)?.classList.remove('on');el.style.transform='';if(holdTimer.current)window.clearTimeout(holdTimer.current);clipGesture.current=null}} onClick={e=>{e.stopPropagation();if(longPressed.current)longPressed.current=false}} onContextMenu={e=>e.preventDefault()} style={{left:`calc(var(--lead, 0px) + ${clipStart*pxPerSecond}px)`,width:`${clipWidth}px`,'--clip':t.color} as CSSProperties}>
        <Waveform buffer={c.buffer} color={t.color}/>
        {cur?.id===t.id&&selectedClipId===c.id&&<><span className="clip-handle clip-handle-left"/><span className="clip-handle clip-handle-right"/><span className="clip-selection-line"/></>}
       </button><span className="clip clip-ghost" aria-hidden="true" style={{left:`calc(var(--lead, 0px) + ${clipStart*pxPerSecond}px)`,width:`${clipWidth}px`}}/></Fragment>;
      })}</div>
     </div></Fragment>;
    })}
    {!tracks.length&&<div className="timeline-empty"><AudioLines size={30}/><b>Your timeline is ready</b><span>Record a vocal or add a beat to begin.</span></div>}
   </div></div></div>
  </section>}

  {lyricsMode?<section className="lyrics-dock-sheet" aria-label="Lyrics writing"><div className="lyrics-head"><div><b>Lyrics Studio</b><span>Write and follow along while recording</span></div><div className="lyrics-actions"><select aria-label="Select lyric sheet" value={activeLyricsSheet?.id||''} onChange={e=>{setSelectedLyricsSheetId(e.target.value);s.updateProject(p=>({...p,selectedLyricsSheetId:e.target.value}))}}>{lyricSheets.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select><button type="button" aria-label="Create lyric sheet" onClick={()=>s.setModal({kind:'prompt',title:'New lyric sheet',placeholder:'Verse, Chorus, Bridge…',confirmLabel:'Create',onConfirm:name=>{const clean=name.trim().slice(0,40)||`Lyrics ${lyricSheets.length+1}`,id=`lyric-${Date.now()}`;s.updateProject(p=>({...p,lyricsSheets:[...(p.lyricsSheets||[]),{id,name:clean,content:''}],selectedLyricsSheetId:id}));setSelectedLyricsSheetId(id);setLyrics('')}})}><Plus size={17}/></button></div></div><textarea value={lyrics} onChange={e=>{setLyrics(e.target.value);if(activeLyricsSheet)s.updateProject(p=>({...p,lyricsSheets:(p.lyricsSheets||[]).map(x=>x.id===activeLyricsSheet.id?{...x,content:e.target.value}:x)}))}} placeholder={'Verse 1…\n\nChorus…\n\nVerse 2…'} /></section>:null}
  <section className="studio-toolbar" aria-label="Editing toolbar">
   <IconButton label="Undo" onClick={s.undo}><RotateCcw/></IconButton>
   <IconButton label="Redo" onClick={s.redo}><RotateCcw className="redo-icon"/></IconButton>
   <IconButton label="Play from beginning" onClick={()=>void s.playFromStart()}><SkipBack/></IconButton>
   <IconButton label={s.playing?'Pause tracks':'Play tracks'} pressed={s.playing} onClick={()=>void s.togglePlay()}>{s.playing?<Pause/>:<Play/>}</IconButton>
   <IconButton label="Auto balance pitch, tone and mix" onClick={()=>void s.autoBalance()}><Sparkles/></IconButton>
   <IconButton label="Mixer: Live and layer volume" pressed={mixerOpen} className="mixer-toggle" onClick={()=>setMixerOpen(v=>!v)}><SlidersVertical/></IconButton>
   {mixerOpen&&<MixerCard s={s} onClose={()=>setMixerOpen(false)}/>}
   {selectedClipIds.length>1&&cur&&clipMergeTrackId===cur.id&&<IconButton label={`Merge ${selectedClipIds.length} selected clips`} onClick={()=>{void s.mergeClips(cur.id,selectedClipIds);setSelectedClipIds([]);setClipMergeTrackId(undefined)}}><Layers/></IconButton>}
   {s.mergeSelection.length>1&&<IconButton label={`Merge ${s.mergeSelection.length} selected tracks`} onClick={()=>void s.mergeSelectedTracks()}><Layers/></IconButton>}
  </section>


  <footer className="dock reference-dock">
   {s.currentTrack?<PresetEffectRow track={s.currentTrack} active={fxCard&&presetEffectKeys(s.currentTrack).includes(fxCard)?fxCard:null} onOpen={setFxCard} onAdd={()=>setAddOpen(true)}
    selected={fxSel} onSelect={k=>setFxSel([k])} onToggle={k=>setFxSel(l=>l.includes(k)?l.filter(x=>x!==k):[...l,k])} onCancel={()=>setFxSel([])}
    onDelete={()=>{const track=s.currentTrack;if(!track||!fxSel.length)return;const names=fxSel.length===1?dockTitle(fxSel[0]):`${fxSel.length} effects`;
     s.setModal({kind:'confirm',title:`Remove ${names}?`,body:`${names} will be switched off on ${track.name}. You can add them back with +.`,confirmLabel:'Remove',danger:true,onConfirm:()=>{const subs=fxSel.filter(isSubFx),whole=fxSel.filter((k):k is EffectKey=>!isSubFx(k));if(whole.length)s.removeEffects(whole,track);if(subs.length)s.removeSubFx(subs,track);setFxSel([]);if(fxCard&&fxSel.includes(fxCard))setFxCard(null)}})}}/>:<div className="preset-fx-row" role="toolbar" aria-label="Effects"><button type="button" className="preset-fx-icon preset-fx-add" aria-label="Add effect to try on your voice" onClick={()=>{if(s.ensureVoiceTrack())setAddOpen(true)}}><Plus size={18}/></button><span className="fx-empty-hint">Add effects, then turn on Monitor to hear them live</span></div>}
   <button type="button" className="dock-btn" aria-label="Open FX" onClick={()=>{s.ensureVoiceTrack();s.setScreen('fx')}}><AudioLines/><small>FX</small></button>
   <button type="button" className={`dock-btn ${s.monitorOn?'active':''}`} aria-pressed={s.monitorOn} onClick={()=>{if(s.monitorOn)void s.toggleMonitor();else s.run('monitor',()=>{void s.toggleMonitor()})}}><Headphones/><small>Monitor</small></button>
   <button type="button" className={`record-btn ${s.recording?'recording':''}`} aria-label={s.recording?'Stop recording':'Start recording'} onClick={()=>{if(s.recording)void s.toggleRecord();else s.run('record',()=>{void s.toggleRecord()})}}><span/></button>
   {s.recording?<button type="button" className="add-beat-dock next-review" onClick={()=>void s.toggleRecord()}><b>Stop</b><span><Pause/></span></button>:hasTracks?<button type="button" className="add-beat-dock next-review" onClick={()=>void s.previewMix()} disabled={s.previewBusy}><b>Next</b><span><ArrowLeftRight/></span></button>:<button type="button" className="add-beat-dock" onClick={s.pickBeat}><b>Add Beat</b><span><Plus/></span></button>}
  </footer>

  {settingsOpen&&<Sheet title="Studio Settings" eyebrow="Session & audio" subtitle="Preferences are saved on this device and restored next time." onClose={()=>setSettingsOpen(false)}>
   <div className="studio-settings-group"><b>Project settings</b><label className="setting-row"><span>Tempo <small>Tap tempo or enter BPM</small></span><input aria-label="Tempo BPM" type="number" min="40" max="240" value={bpm} onChange={e=>{const v=Math.max(40,Math.min(240,Number(e.target.value)||120));setBpm(v);persist('dfox.bpm',String(v))}}/></label><button className="btn subtle full" type="button" onClick={tapTempo}>Tap tempo · {tapTimes.length} taps</button><p className="hint">Quarter-note metronome and tempo-synced grid. Tap at least twice.</p></div>
   <div className="studio-settings-group"><b>Timeline</b><Toggle on={gridOn} label="Display Grid" onChange={v=>{setGridOn(v);persist('dfox.grid',v?'1':'0')}}/><Toggle on={snapOn} label="Snap to Grid" onChange={v=>{setSnapOn(v);persist('dfox.snap',v?'1':'0')}}/></div>
   <div className="studio-settings-group"><b>Audio</b><Control label="Metronome volume" value={metroVolume} min={0} max={100} onChange={v=>{setMetroVolume(v);persist('dfox.metro-volume',String(v))}}/><p className="hint">Click plays during recording and playback. Set to 0 to mute.</p><Toggle on={wavDefault} label="Default export: WAV" onChange={v=>{setWavDefault(v);persist('dfox.wav-default',v?'1':'0');if(v)s.setExportFormat('wav')}}/><Toggle on={safeMode} label="Audio Safe Mode · larger buffers" onChange={v=>{setSafeMode(v);setAudioSafeMode(v);s.notify(v?'Audio Safe Mode enabled. Restart audio to apply.':'Audio Safe Mode disabled.')}}/><p className="hint">Turn on if audio glitches or distorts. It prioritizes stability and increases latency.</p><label className="setting-row"><span>Default time shift <small>Manual input latency correction (ms)</small></span><input type="number" min="-300" max="300" value={latencyMs} onChange={e=>{const v=Math.max(-300,Math.min(300,Number(e.target.value)||0));setLatencyMs(v);s.engine.roundTripOverride=v/1000;persist('dfox.latency-ms',String(v))}}/></label><button className="btn subtle full" type="button" onClick={()=>{s.engine.roundTripOverride=latencyMs/1000;void s.calibrateTiming()}}>Run audio loopback calibration</button></div>
  </Sheet>}
  {clipMenu&&<ClipMenu s={s} menu={clipMenu} onClose={()=>setClipMenu(null)} onTool={kind=>{setClipTool({kind,trackId:clipMenu.trackId,clipId:clipMenu.clipId});setClipMenu(null)}} onRemoved={()=>{setSelectedClipId(undefined);setSelectedClipIds([])}} onMergePick={()=>{setSelectedClipId(clipMenu.clipId);setSelectedClipIds([clipMenu.clipId]);setClipMergeTrackId(clipMenu.trackId);setClipMenu(null);s.notify('Tap other clips on this track, then Merge')}}/>}
  {addOpen&&s.currentTrack&&<AddEffectSheet s={s} track={s.currentTrack} onClose={()=>setAddOpen(false)}/>}
  {fxCard&&s.currentTrack&&presetEffectKeys(s.currentTrack).includes(fxCard)&&<EffectCard s={s} track={s.currentTrack} effect={fxCard} onClose={()=>setFxCard(null)} onStep={dir=>setFxCard(stepFx(s.currentTrack!,fxCard,dir))}/>}
  {clipTool&&<ClipToolSheet s={s} tool={clipTool} onClose={()=>setClipTool(null)}/>}
  {s.showChoir&&<Sheet title="Choir Studio" eyebrow="Harmony generator" subtitle="Create one aligned composite harmony clip from one vocal take." onClose={()=>s.setShowChoir(false)}>
   <div className="choir-grid">{CHOIR_SPEC.map(([n,st],i)=><div key={n}><span style={{background:TRACK_COLORS[(i+1)%TRACK_COLORS.length]}}/><b>{n}</b><small>{st>0?'+':''}{st} st</small></div>)}</div>
   <p className="hint">Five pitch-shifted voices are rendered into one clip with matched start and duration. Edit the resulting stack as a single track. Source: {cur&&cur.kind!=='beat'?cur.name:'select a vocal track first'}.</p>
   <button type="button" className="btn primary lg full" onClick={s.makeChoir}><Sparkles size={17}/> Generate one harmony track</button>
  </Sheet>}
 </main>;
}

const dbOf=(v:number)=>v<=.001?-Infinity:20*Math.log10(v);
const fmtDb=(db:number)=>db===-Infinity?'-∞ dB':`${db>0?'+':''}${db.toFixed(1)} dB`;
/** Fader law: slider 0..100 maps to -∞ … +12 dB (0 dB at 78). Track volume 1 = 0 dB. */
const volToPos=(v:number)=>{const db=dbOf(v);return db===-Infinity?0:Math.max(0,Math.min(100,78+db*(db<0?2.2:1.83)))};
const posToVol=(pos:number)=>{if(pos<=0)return 0;const db=pos<78?(pos-78)/2.2:(pos-78)/1.83;return Math.pow(10,db/20)};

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
    const auto=!!laneOf(t,'volume'),pos=volToPos(t.volume);
    return <div key={t.id} className={`mixer-row ${s.currentTrack?.id===t.id?'sel':''} ${t.muted?'idle':''}`} onClick={()=>s.setSelected(t.id)}><span className="mixer-ico" style={{color:t.color}}>{t.kind==='beat'?<Music2 size={20}/>:t.kind==='choir'?<Layers size={20}/>:<Mic2 size={20}/>}</span>
     <div className="mixer-body"><div className="mixer-head"><span style={{color:s.currentTrack?.id===t.id?'var(--accent)':undefined}}>{t.name}</span><output>{auto?'Automated':fmtDb(dbOf(t.volume))}</output></div>
      <input type="range" aria-label={`${t.name} volume`} min={0} max={100} step={.5} disabled={auto} value={pos} style={{'--lo':'0%','--hi':`${pos}%`} as CSSProperties}
       onPointerDown={s.beginMixGesture} onKeyDown={e=>{if(e.key.startsWith('Arrow'))s.beginMixGesture()}} onChange={e=>s.setTrackVolume(t.id,posToVol(Number(e.target.value)))} onDoubleClick={()=>{s.beginMixGesture();s.setTrackVolume(t.id,1)}}/></div></div>;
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
function PresetEffectRow({track,active,onOpen,onAdd,selected,onSelect,onToggle,onCancel,onDelete}:{track:Track;active:DockKey|null;onOpen:(k:DockKey)=>void;onAdd:()=>void;selected:DockKey[];onSelect:(k:DockKey)=>void;onToggle:(k:DockKey)=>void;onCancel:()=>void;onDelete:()=>void}){
 const selecting=selected.length>0;
 const timer=useRef<number|undefined>(undefined);
 const fired=useRef(false);
 // Long-press picks an icon for selection; the click that follows the release is then ignored.
 const press=(k:DockKey)=>{fired.current=false;window.clearTimeout(timer.current);timer.current=window.setTimeout(()=>{fired.current=true;onSelect(k);haptic.press()},420)};
 const release=()=>window.clearTimeout(timer.current);
 return <>
  {selecting&&<div className="fx-select-bar" role="group" aria-label="Selected effects">
   <span className="fx-select-count">{selected.length} selected</span>
   <button type="button" className="fx-delete" aria-label={`Delete ${selected.length} selected`} onClick={onDelete}><Trash2 size={15}/> Delete</button>
   <button type="button" className="fx-cancel" aria-label="Cancel selection" onClick={onCancel}><X size={15}/></button>
  </div>}
  <div className="preset-fx-row" role="toolbar" aria-label="Effects on this track">
  {presetEffectKeys(track).map(k=>{const sel=selected.includes(k);return <button key={k} type="button" className={`preset-fx-icon ${!selecting&&active===k?'on':''} ${sel?'picked':''}`} aria-label={dockTitle(k)} aria-pressed={selecting?sel:active===k} style={{backgroundImage:`url(/images/studio-${dockArt(k)}.webp)`}}
   onPointerDown={()=>press(k)} onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onContextMenu={e=>e.preventDefault()}
   onClick={()=>{if(fired.current){fired.current=false;return}if(selecting)onToggle(k);else onOpen(k)}}><span>{dockTab(k)}</span></button>})}
  {!selecting&&<button type="button" className="preset-fx-icon preset-fx-add" aria-label="Add effect" onClick={onAdd}><Plus size={18}/></button>}
 </div>
 </>;
}

/** Picker for single effects and sub-effects. Adding one that is already on the track shows a popup instead. */
function AddEffectSheet({s,track,onClose}:{s:StudioState;track:Track;onClose:()=>void}){
 const tryAdd=(k:EffectKey)=>{
  if(track.effects[k]?.enabled){s.setModal({kind:'info',title:'Already added',body:`${EFFECT_TITLE[k]} is already in ${track.name}. Open it from the effect icons under the dock to adjust it.`});return}
  s.addEffect(k,track);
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
  if(g.fromHead&&g.dy>90&&g.dy>Math.abs(g.dx)){onClose();return}
  if(Math.abs(g.dx)>60&&Math.abs(g.dx)>Math.abs(g.dy))onStep(g.dx<0?1:-1);
 };
 return <div className="fx-card" ref={cardRef} role="dialog" aria-label={`${dockTitle(effect)} controls`} onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
  <div className="fx-card-grab" aria-hidden="true"><span/></div>
  <div className="fx-card-head"><b>{dockTitle(effect)}</b><small>{idx+1} of {keys.length} · swipe sideways for the next effect, down to close</small></div>
  <div className="fx-card-body">
   {isSubFx(effect)?<SubFxPanel s={s} track={track} effect={effect}/>:<EffectPanel effect={effect} state={track.effects[effect]} onChange={patch=>s.setFx(effect,patch)} onReset={()=>s.updateTrack(track.id,x=>({...x,effects:{...x.effects,[effect]:defaultEffects()[effect]}}))} onPreview={()=>s.previewTrack(track)} previewing={s.previewTrackId===track.id}/>}
  </div>
 </div>;
}

export function FxPage({s}:{s:StudioState}){
 const t=s.currentTrack;
 const tuneTimer=useRef<number|undefined>(undefined);
 return <main className="page">
  <header className="topbar"><IconButton label="Back" onClick={()=>s.setScreen('studio')}><ArrowLeft/></IconButton><b className="bar-title">{t?`FX · ${t.name}`:'FX'}</b>{t?<button type="button" className="btn subtle sm" onClick={()=>s.saveTrackSettings(t)}><Save size={14}/> Save</button>:<span/>}</header>
  {!t?<div className="empty slim"><p>Select a track in the studio, then open FX again.</p><button type="button" className="btn primary sm" onClick={()=>s.setScreen('studio')}>Go to studio</button></div>:<>
   <FxPresetPicker s={s} track={t}/>
   <details className="fx-advanced"><summary>Fine-tune effects</summary>
   <div className="card">
    <Control label="Volume" value={Math.round(t.volume*100)} max={400} onChange={v=>s.updateTrack(t.id,x=>({...x,volume:v/100}))}/>
    <Control label="Pan" value={Math.round(t.pan*100)} min={-100} max={100} format={panFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,pan:v/100}))}/>
    <Control label="Nudge (timing)" value={Math.round(t.offsetMs||0)} min={NUDGE_MIN} max={NUDGE_MAX} step={10} format={nudgeFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,offsetMs:v}))}/>
    <Control label="Input trim" value={t.trimDb||0} min={-24} max={12} step={.5} format={dbFmt} onChange={v=>s.updateTrack(t.id,x=>({...x,trimDb:v}))}/>
    <Control label="Reverb send" value={t.sendReverb||0} onChange={v=>s.updateTrack(t.id,x=>({...x,sendReverb:v}))}/>
    <Control label="Echo send" value={t.sendEcho||0} onChange={v=>s.updateTrack(t.id,x=>({...x,sendEcho:v}))}/>
    <div className="auto-section"><b>Vocal tone</b><small>Gentle studio EQ at the start of the chain. Each is limited to about 3 dB, so it cannot overdo it.</small>
     {VOCAL_PLUGINS.map(pl=><Control key={pl.id} label={pl.name} value={Math.round((t.plugins?.[pl.id]??0)*100)} min={0} max={100} format={v=>v===0?'Off':`${v}%`} onChange={v=>s.updateTrack(t.id,x=>{const next={...x.plugins,[pl.id]:v/100};if(v===0)delete next[pl.id];return{...x,plugins:Object.keys(next).length?next:undefined}})}/>)}
     <p className="hint">{VOCAL_PLUGINS.map(pl=>pl.description).join(' ')}</p></div>
    <p className="hint">Input trim sets the level going into the effects. Sends feed a shared reverb and echo after the fader, so one space can glue several tracks together.</p>
    <div className="auto-section"><b>Automation</b><small>Draw volume or pan changes over time. They play live and are included in WAV, MP3, M4A and stem exports.</small>
     <AutomationEditor track={t} headSec={s.engine.cursor()} onChange={(k,pts)=>s.updateTrack(t.id,x=>{const a={...x.automation};if(pts)a[k]=pts;else delete a[k];return{...x,automation:Object.keys(a).length?a:undefined}})}/></div>
   </div>
   <div className="tuning-settings">
    <div className="tuning-head"><div><b>Auto Tune</b><small>Drag to set how strongly notes are pulled into the key</small></div><button type="button" className="btn subtle sm" onClick={()=>s.setShowTuneSettings(v=>!v)}><Settings2 size={15}/>{s.showTuneSettings?'Hide':'Key'}</button></div>
    <div className="chips tune-styles" aria-label="Auto Tune style">{TUNE_STYLES.map(st=>{const on=(t.effects.pitch.strength??0)===st.strength&&(t.effects.pitch.retuneSpeedMs??55)===st.retune;return <button type="button" key={st.name} className={on?'selected':''} onClick={()=>{window.clearTimeout(tuneTimer.current);s.updateTrack(t.id,x=>({...x,effects:{...x.effects,pitch:{...x.effects.pitch,strength:st.strength,retuneSpeedMs:st.retune}}}));void s.autoTune(st.strength,st.retune)}}>{st.name}</button>})}</div>
    <Control label="Auto Tune strength" value={t.effects.pitch.strength??0} min={0} max={100} format={v=>v===0?'Off':`${v}%`} onChange={v=>{s.updateTrack(t.id,x=>({...x,effects:{...x.effects,pitch:{...x.effects.pitch,strength:v}}}));window.clearTimeout(tuneTimer.current);tuneTimer.current=window.setTimeout(()=>void s.autoTune(v),450)}}/>
    {s.showTuneSettings&&<div className="tuning-selects"><Picker label="Key" value={s.musicalKey} options={['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']} onChange={s.setMusicalKey}/><Picker label="Scale" value={s.musicalScale} options={['Major','Minor','Harmonic Minor','Pentatonic Major','Pentatonic Minor']} onChange={v=>s.setMusicalScale(asScale(v))}/></div>}
   </div>
   {t.kind!=='beat'&&(()=>{const pl=trackClips(t)[0]?.polishLevel;const done=trackClips(t).some(c=>c.polish);return <div className="tuning-settings">
    <div className="tuning-head"><div><b>Vocal Polish</b><small>One tap: clean between phrases, even out and lift the level, add width, then protect the peaks</small></div></div>
    <div className="chips" aria-label="Vocal Polish strength">{(['light','balanced','strong'] as const).map(l=><button type="button" key={l} disabled={s.polishBusy} className={pl===l?'selected':''} onClick={()=>{void s.polishTrack(l)}}>{l[0].toUpperCase()+l.slice(1)}</button>)}</div>
    <div className="row gap-8 pad-top"><button type="button" className="btn primary sm" disabled={s.polishBusy} onClick={()=>{void s.polishTrack(pl||'balanced')}}><Sparkles size={14}/> {s.polishBusy?'Polishing…':done?'Re-polish':'Polish vocal'}</button>{done&&<button type="button" className="btn subtle sm" disabled={s.polishBusy} onClick={s.undoPolish}><RotateCcw size={14}/> Undo</button>}</div>
   </div>})()}
   <nav className="fx-tabs" aria-label="Effect categories">{FX_CATEGORIES.map(c=><button type="button" key={c.id} className={`${categoryOf(s.effectTab)===c.id?'chosen':''}`} aria-pressed={categoryOf(s.effectTab)===c.id} onClick={()=>s.setEffectTab(c.id==='fx'?(categoryOf(s.effectTab)==='fx'?s.effectTab:'pitch'):c.id as EffectKey)}>{c.label}</button>)}</nav>
   {categoryOf(s.effectTab)==='fx'&&<FxList s={s} track={t}/>}
   <div className="fx-card-list"><EffectPanel effect={s.effectTab} state={t.effects[s.effectTab]} onChange={patch=>s.updateTrack(t.id,x=>({...x,effects:{...x.effects,[s.effectTab]:{...x.effects[s.effectTab],...patch}}}))} onReset={()=>s.updateTrack(t.id,x=>({...x,effects:{...x.effects,[s.effectTab]:defaultEffects()[s.effectTab]}}))} onPreview={()=>s.previewTrack(t)} previewing={s.previewTrackId===t.id} /></div>
   <div className="row gap-8 pad-top">
    <button type="button" className="btn subtle" onClick={()=>s.resetTrackSettings(t.id)}><RotateCcw size={14}/> Reset track</button>
    <button type="button" className="btn subtle" onClick={()=>{s.setShowEffects(false);s.setShowChoir(true)}}><Layers size={14}/> Choir Studio</button>
   </div>
  </details></>}
 </main>;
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
/** Four-band parametric EQ (gain, frequency, Q per band). Switching it on seeds flat bands; switching it off returns to the preset EQ. */
function ParametricEq({state,onChange}:{state:EffectState;onChange:(p:Partial<EffectState>)=>void}){
 const on=state.preset==='Parametric',bands=state.bands?.length===4?state.bands:DEFAULT_EQ_BANDS;
 const setBand=(i:number,patch:Partial<EqBand>)=>onChange({enabled:true,preset:'Parametric',bands:bands.map((b,j)=>j===i?{...b,...patch}:b)});
 return <div className="eq-param">
  <div className="eq-param-head"><div><b>Parametric mode</b><small>Four bands with gain, frequency and Q</small></div><Toggle on={on} label="Parametric EQ on or off" onChange={v=>onChange(v?{enabled:true,preset:'Parametric',bands}:{preset:'Vocal clarity'})}/></div>
  {on&&<>{bands.map((b,i)=><div className="eq-band" key={i}>
   <b>{BAND_NAMES[i]}</b>
   <Control label="Gain" value={b.gain} min={-18} max={18} step={.5} format={dbFmt} onChange={v=>setBand(i,{gain:v})}/>
   <Control label="Frequency" value={freqToPos(b.freq)} min={0} max={100} format={()=>hzFmt(b.freq)} onChange={v=>setBand(i,{freq:posToFreq(v)})}/>
   {b.type==='peaking'&&<Control label="Q (width)" value={b.q} min={.3} max={8} step={.1} format={v=>v.toFixed(1)} onChange={v=>setBand(i,{q:v})}/>}
  </div>)}
  <button type="button" className="btn subtle sm" onClick={()=>onChange({bands:DEFAULT_EQ_BANDS})}>Flatten all bands</button></>}
 </div>;
}
/** Reverb shape overrides. Unset means "follow the room preset"; touching a slider sets all three so the tail is predictable. */
function ReverbShape({state,onChange}:{state:EffectState;onChange:(p:Partial<EffectState>)=>void}){
 const custom=state.decayS!=null||state.preDelayMs!=null||state.damping!=null;
 const cur={decayS:state.decayS??1.5,preDelayMs:state.preDelayMs??14,damping:state.damping??50};
 const set=(patch:Partial<EffectState>)=>onChange({enabled:true,...cur,...patch});
 return <div className="eq-param">
  <div className="eq-param-head"><div><b>Reverb shape</b><small>{custom?'Custom tail':'Following the room preset'}</small></div>{custom&&<button type="button" className="btn subtle sm" onClick={()=>onChange({decayS:undefined,preDelayMs:undefined,damping:undefined})}>Use preset</button>}</div>
  <Control label="Decay" value={cur.decayS} min={.2} max={8} step={.1} format={v=>`${v.toFixed(1)} s`} onChange={v=>set({decayS:v})}/>
  <Control label="Pre-delay" value={cur.preDelayMs} min={0} max={120} step={1} format={v=>`${v} ms`} onChange={v=>set({preDelayMs:v})}/>
  <Control label="Damping (darker tail)" value={cur.damping} min={0} max={100} step={5} format={v=>`${v}%`} onChange={v=>set({damping:v})}/>
 </div>;
}
function EffectPanel({effect,state,onChange,onPreview,previewing=false}:{effect:EffectKey;state:EffectState;onChange:(p:Partial<EffectState>)=>void;onReset?:()=>void;onPreview:()=>void;previewing?:boolean}){
 // One control per effect: Strength. It sets the amount and, for wet effects, the wet/dry blend together.
 const isPitch=effect==='pitch';
 const wet=['reverb','echo','chorus','stereo','saturation','ringRobot','ringBell','ringTremor'].includes(effect);
 const setStrength=(v:number)=>onChange({amount:v,enabled:true,mix:wet?Math.min(100,Math.max(14,Math.round(v*1.25+6))):100});
 const pitchFmt=(v:number)=>{const st=pitchSemitones(v,state.strength??70);return `${st>0?'+':''}${st.toFixed(1)} st`};
 return <article className={`fx-panel ${state.enabled?'fx-active':''}`}>
  <div className="fx-head">
   <div className="fx-thumb" style={{backgroundImage:`url(/images/studio-${EFFECT_ART[effect]}.webp)`}}/>
   <div className="fx-title"><b>{isPitch?'Pitch':EFFECT_TITLE[effect]}</b><small>{state.enabled?'On':'Off'}</small></div>
   <button type="button" className="fx-preview" aria-label={previewing?'Stop preview':`Preview ${EFFECT_TITLE[effect]}`} onClick={onPreview}>{previewing?<Pause size={16}/>:<Play size={16}/>}<span>{previewing?'Stop':'Play'}</span></button>
   <Toggle on={state.enabled} label={`${EFFECT_TITLE[effect]} on or off`} onChange={v=>onChange({enabled:v})}/>
  </div>
  {effect==='eq'&&<><EqResponse state={state}/><ParametricEq state={state} onChange={onChange}/></>}
  {!(effect==='eq'&&state.preset==='Parametric')&&<Control label="Strength" value={state.amount} format={isPitch?pitchFmt:undefined} onChange={setStrength}/>}
  {effect==='reverb'&&<ReverbShape state={state} onChange={onChange}/>}
  <p className="hint">{isPitch?'Pitch changes playback speed. Auto Tune is set in its own panel.':effect==='voiceHigh'||effect==='voiceBaby'?'Raises pitch by changing playback speed, like Pitch, and adds a little tone. The slider sets how far it lifts.':effect==='voiceBehind'?'Makes the voice darker and more distant. The slider sets how far back it sits.':'One slider sets how strongly this effect is applied.'}</p>
 </article>;
}

function EqResponse({state}:{state:EffectState}){
 const bands=state.bands?.length===4?state.bands:DEFAULT_EQ_BANDS;
 const points=Array.from({length:96},(_,i)=>{const hz=20*Math.pow(1000,i/95),x=12+i/95*276;let db=0;if(state.preset==='Parametric'){for(const b of bands){const oct=Math.log2(hz/b.freq),width=Math.max(.12,1/(b.q||.7));db+=(b.gain||0)*Math.exp(-.5*(oct/width)**2)}}else{const presets:Record<string,[number,number,number]>={'Vocal clarity':[1,-1,2],'Brightness':[-.5,0,3],'Mid-range scoop':[0,-3,1],'Low and high boost':[2,-1,2],'Deep & clear':[3,-2,1],'Telephone':[-5,2,-7]};const a=presets[state.preset]||[0,0,0];db=a[0]*Math.exp(-Math.pow(Math.log(hz/120)/1.1,2))+a[1]*Math.exp(-Math.pow(Math.log(hz/700)/.9,2))+a[2]/(1+Math.exp(-(Math.log(hz/3500))*2))}return `${x.toFixed(1)},${48-Math.max(-12,Math.min(12,db))*2.65}`}).join(' ');
 return <div className="eq-response"><div className="eq-response-label"><span>+12 dB</span><span>0 dB</span><span>−12 dB</span></div><svg viewBox="0 0 300 82" role="img" aria-label="Live EQ frequency response"><path d="M12 16H288M12 48H288M12 80H288" stroke="#343a46" strokeDasharray="3 4" fill="none"/><polygon points={`12,48 ${points} 288,48`} fill="rgba(47,123,255,.16)"/><polyline points={points} fill="none" stroke="#2f7bff" strokeWidth="2.4" strokeLinejoin="round"/><text x="12" y="11" fill="#9099aa" fontSize="8">20 Hz</text><text x="145" y="11" fill="#9099aa" fontSize="8">1 kHz</text><text x="263" y="11" fill="#9099aa" fontSize="8">20 kHz</text></svg></div>
}

function ClipMenu({s,menu,onClose,onTool,onRemoved,onMergePick}:{s:StudioState;menu:{trackId:string;clipId:string;rect:{left:number;top:number;width:number;height:number}};onClose:()=>void;onTool:(k:'shift'|'fade'|'denoise'|'autoclean')=>void;onRemoved:()=>void;onMergePick:()=>void}){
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
 const items:{label:string;icon:ReactNode;run:()=>void;danger?:boolean;hide?:boolean}[]=[
  {label:'FX',icon:<AudioLines size={16}/>,run:()=>{s.setSelected(t.id);s.setScreen('fx');onClose()}},
  {label:'Snap to start',icon:<ArrowLeftRight size={16}/>,hide:(trackClips(t).find(x=>x.id===menu.clipId)?.offsetMs??0)<10,run:()=>{const cl=trackClips(t).find(x=>x.id===menu.clipId);if(cl)s.shiftClip(t.id,menu.clipId,-cl.offsetMs);onClose()}},
  {label:'Time Shift',icon:<ArrowLeftRight size={16}/>,run:()=>onTool('shift')},
  {label:'Fade',icon:<TrendingUp size={16}/>,run:()=>onTool('fade')},
  {label:'Merge with other clips',icon:<Layers size={16}/>,hide:trackClips(t).length<2,run:()=>onMergePick()},
  {label:'Copy',icon:<Copy size={16}/>,run:()=>{s.copyClip(t.id,menu.clipId);onClose()}},
  {label:'Paste at playhead',icon:<Layers size={16}/>,run:()=>{s.pasteClip(t.id);onClose()}},
  {label:'Paste after this clip',icon:<Layers size={16}/>,hide:!s.clipClipboard,run:()=>{const cl=trackClips(t).find(x=>x.id===menu.clipId);s.pasteClip(t.id,cl?cl.offsetMs/1000+cl.buffer.duration:undefined,'after this clip');onClose()}},
  {label:'Denoise Voice',icon:<Wand2 size={16}/>,hide:isBeat,run:()=>onTool('denoise')},
  {label:'Auto Clean',icon:<Sparkles size={16}/>,hide:isBeat,run:()=>onTool('autoclean')},
  {label:'Remove',icon:<Trash2 size={15}/>,danger:true,run:()=>{s.deleteClip(t.id,menu.clipId);onRemoved();onClose()}},
 ];
 return <div ref={ref} className="clip-menu" role="menu" aria-label="Clip actions" style={{left:pos.left,top:pos.top}}>
  {items.filter(i=>!i.hide).map(i=><button type="button" role="menuitem" key={i.label} className={i.danger?'danger':''} onClick={()=>{if(performance.now()-armedAt.current<500)return;i.run()}}><span>{i.label}</span>{i.icon}</button>)}
 </div>;
}

function ClipToolSheet({s,tool,onClose}:{s:StudioState;tool:{kind:'shift'|'fade'|'denoise'|'autoclean';trackId:string;clipId:string};onClose:()=>void}){
 const t=s.project?.tracks.find(x=>x.id===tool.trackId);
 const clip=t?trackClips(t).find(c=>c.id===tool.clipId):undefined;
 const [delta,setDelta]=useState(0);
 const [fin,setFin]=useState(.3);
 const [fout,setFout]=useState(.5);
 const [den,setDen]=useState(65);
 if(!t||!clip)return null;
 const dur=clip.buffer.duration;
 if(tool.kind==='shift')return <Sheet title="Time Shift" eyebrow={t.name} subtitle="Move this clip earlier or later without changing its audio." onClose={onClose}>
  <div className="card">
   <Control label="Shift" value={delta} min={-300} max={300} step={1} format={nudgeFmt} onChange={setDelta}/>
   <div className="row gap-8 pad-top">{[-50,-10,10,50].map(v=><button type="button" key={v} className="btn subtle sm" onClick={()=>setDelta(d=>Math.max(-300,Math.min(300,d+v)))}>{v>0?'+':''}{v} ms</button>)}<button type="button" className="btn ghost sm" onClick={()=>setDelta(0)}>Reset</button></div>
   <p className="hint">Clip starts at {(clip.offsetMs/1000).toFixed(2)}s{delta?` → ${((clip.offsetMs+delta)/1000).toFixed(2)}s`:''}. Negative values pull it earlier to fix latency.</p>
  </div>
  <button type="button" className="btn primary lg full" onClick={()=>{s.shiftClip(t.id,clip.id,delta);onClose()}}>Apply shift</button>
 </Sheet>;
 if(tool.kind==='autoclean')return <Sheet title="Auto Clean" eyebrow={t.name} subtitle="Repair clipping, soften background noise and smooth harsh or shaky note edges. The original clip is kept for Undo." onClose={onClose}>
  <div className="card"><p className="hint">Auto Clean uses gentle peak repair, noise reduction and voice cleanup. It does not force pitch correction, so your notes and expression stay natural. Severe clipped distortion may only be reduced, not fully recovered.</p></div>
  <button type="button" className="btn primary lg full" onClick={()=>{void s.autoCleanClip(t.id,clip.id);onClose()}}><Sparkles size={17}/> Clean this clip</button>
 </Sheet>;
 if(tool.kind==='denoise')return <Sheet title="Denoise Voice" eyebrow={t.name} subtitle="Choose how much background noise to remove, then apply." onClose={onClose}>
  <div className="card">
   <Control label="Strength" value={den} min={5} max={100} step={5} format={v=>`${v}% · ${v<35?'Light':v<70?'Balanced':'Strong'}`} onChange={setDen}/>
   <p className="hint">Light keeps the voice natural and removes a little hiss. Strong removes more room noise but can sound thin or watery. Start around 65% and use Undo if it is too much.</p>
  </div>
  <button type="button" className="btn primary lg full" onClick={()=>{void s.denoiseClip(t.id,clip.id,den/100);onClose()}}>Apply denoise</button>
 </Sheet>;
 const maxFade=Math.max(.1,Math.min(5,dur/2));
 return <Sheet title="Fade" eyebrow={t.name} subtitle="Smooth the start and end of this clip." onClose={onClose}>
  <div className="card">
   <Control label="Fade in" value={Math.min(fin,maxFade)} min={0} max={maxFade} step={.05} format={v=>`${v.toFixed(2)} s`} onChange={setFin}/>
   <Control label="Fade out" value={Math.min(fout,maxFade)} min={0} max={maxFade} step={.05} format={v=>`${v.toFixed(2)} s`} onChange={setFout}/>
  </div>
  <button type="button" className="btn primary lg full" onClick={()=>{s.fadeClip(t.id,clip.id,Math.min(fin,maxFade),Math.min(fout,maxFade));onClose()}}>Apply fade</button>
 </Sheet>;
}


const TUNE_STYLES=[{name:'Natural',strength:40,retune:150},{name:'Studio',strength:62,retune:80},{name:'Hard Tune',strength:100,retune:5}];
function FxList({s,track}:{s:StudioState;track:Track}){
 return <nav className="fx-tabs fx-sublist" aria-label="Effects in FX">{FX_GROUP.map(k=><button type="button" key={k} className={`${s.effectTab===k?'chosen':''} ${track.effects[k].enabled?'enabled':''}`} aria-pressed={s.effectTab===k} onClick={()=>s.setEffectTab(k)}>{EFFECT_TAB[k]}</button>)}</nav>;
}
