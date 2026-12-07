import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import type {Track,EffectKey,EffectState} from './audio';

export type TrackSettings={id:string;trackId:string;trackName:string;savedAt:number;volume:number;pan:number;muted:boolean;solo:boolean;pitchSemitones?:number;offsetMs?:number;effects:Track['effects'];trimDb?:number;sendReverb?:number;sendEcho?:number;plugins?:Track['plugins']};
export type Project={id:string;name:string;updated:number;tracks:Track[];savedSettings:TrackSettings[];musicalKey?:string;musicalScale?:'Major'|'Minor'|'Harmonic Minor'|'Pentatonic Major'|'Pentatonic Minor'};
export type Screen='library'|'studio'|'presets'|'beats'|'settings'|'help'|'project-settings'|'preview'|'pro'|'fx';

export const TRACK_COLORS=['#8b7bff','#38b6ff','#f5a742','#3ecf8e','#f2709c','#a9b4c7'];

export const uid=()=>crypto.randomUUID?.()||`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;
export const safeName=(s:string)=>s.replace(/[^a-z0-9-_]+/gi,'-').replace(/^-|-$/g,'')||'dfox-project';
/** Saves a file. In the Android app a blob: link with `download` does nothing, so the file is written to the app cache with
 *  its real name and handed to the Android share sheet ("Save to Files", XPlayer, Drive...). In a browser it downloads normally. */
export async function downloadBlob(blob:Blob,name:string):Promise<void>{
 if(Capacitor.isNativePlatform()){
  const b64=await new Promise<string>((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]||'');r.onerror=()=>rej(new Error('read failed'));r.readAsDataURL(blob)});
  const path=`exports/${name}`;
  await Filesystem.writeFile({path,data:b64,directory:Directory.Cache,recursive:true});
  const {uri}=await Filesystem.getUri({path,directory:Directory.Cache});
  await Share.share({title:name,dialogTitle:`Save ${name}`,files:[uri]});
  return;
 }
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),4000);
}
export type ShareResult='shared'|'saved'|'cancelled';
/** "Download" flow: hands the finished file to the device share sheet (Save to Files, Drive, WhatsApp...).
 *  Android app: writes the file to the app cache and opens the native sheet. Browsers that support file sharing
 *  (mobile Chrome/Safari): navigator.share. Anything else falls back to a normal browser download. */
export async function saveViaShareSheet(blob:Blob,name:string):Promise<ShareResult>{
 if(Capacitor.isNativePlatform()){
  try{await downloadBlob(blob,name);return 'shared'}
  catch(e){if(/cancel|dismiss|abort/i.test(`${(e as Error)?.name||''} ${(e as Error)?.message||''}`))return 'cancelled';throw e}
 }
 if(typeof navigator!=='undefined'&&typeof navigator.share==='function'&&typeof File!=='undefined'){
  const file=new File([blob],name,{type:blob.type||'audio/wav'});
  if(typeof navigator.canShare!=='function'||navigator.canShare({files:[file]})){
   try{await navigator.share({files:[file],title:name});return 'shared'}
   catch(e){if((e as Error)?.name==='AbortError')return 'cancelled'}
  }
 }
 await downloadBlob(blob,name);return 'saved';
}
export function fmtTime(sec:number,tenths=true){
 const s=Math.max(0,sec),m=Math.floor(s/60),r=s-m*60;
 return `${String(m).padStart(2,'0')}:${String(Math.floor(r)).padStart(2,'0')}${tenths?'.'+Math.floor((r%1)*10):''}`;
}
export const fmtDate=(t:number)=>new Date(t).toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});

export const tips:Record<string,string>={
 record:'Record from your microphone. If the project already has tracks they play along so you can sing over them. Wired headphones are the most reliable option.',
 beat:'Import an instrumental or backing track from your device.',
 polish:'Analyses the selected vocal take and applies a gentle starting chain for EQ, dynamics, gating and room. You can adjust or bypass every stage afterwards.',
 choir:'Render five pitch-shifted harmony voices into one duration-aligned composite track from the selected vocal take.',
 export:'Render the full session, respecting mute and solo, to a WAV file on your device.',
 archive:'Package every original audio track and the project settings into a portable .dfox archive you can re-import later.',
 preset:'Apply a genre starting point to the selected track. You can still adjust every effect afterwards.',
 monitor:'Hear your microphone through your headphones while you record. Use headphones to avoid feedback.',
};

export const EFFECT_ORDER:EffectKey[]=['pitch','compressor','eq','echo','reverb','bass','chorus','gate','deesser','saturation','limiter','stereo','highpass','flanger','phaser','tremolo','bitcrusher','autopan','ringmod','lofitape','vinyl','filtersweep','voice','exciter','transient','autowah','spring','parallel'];
export const FX_GROUP:EffectKey[]=['pitch','bass','chorus','gate','deesser','saturation','limiter','stereo','highpass','flanger','phaser','tremolo','bitcrusher','autopan','ringmod','lofitape','vinyl','filtersweep','voice','exciter','transient','autowah','spring','parallel'];
export type FxCategory='fx'|'compressor'|'eq'|'echo'|'reverb';
export const FX_CATEGORIES:{id:FxCategory;label:string}[]=[{id:'fx',label:'FX'},{id:'compressor',label:'Compressor'},{id:'eq',label:'EQ'},{id:'echo',label:'Echo'},{id:'reverb',label:'Reverb'}];
export const categoryOf=(k:EffectKey):FxCategory=>FX_GROUP.includes(k)?'fx':k as FxCategory;
export const EFFECT_NAMES:Record<EffectKey,string>={pitch:'Pitch Shift',compressor:'Compressor',eq:'Equalizer',echo:'Echo / Delay',reverb:'Reverb',bass:'Bass Boost',chorus:'Chorus / Doubler',gate:'Noise Gate',deesser:'De-esser',saturation:'Saturation',limiter:'Limiter',stereo:'Stereo Width',highpass:'High-pass Filter',flanger:'Flanger',phaser:'Phaser',tremolo:'Tremolo',bitcrusher:'Bitcrusher',autopan:'Auto-pan',ringmod:'Ring Modulator',lofitape:'Lo-fi Tape',vinyl:'Vinyl Crackle',filtersweep:'Filter Sweep',voice:'Voice Character',exciter:'Exciter / Enhancer',transient:'Transient Shaper',autowah:'Auto-wah',spring:'Spring Reverb',parallel:'Parallel Compression'};
export const EFFECT_TAB:Record<EffectKey,string>={pitch:'Pitch',compressor:'Comp',eq:'EQ',echo:'Echo',reverb:'Reverb',bass:'Bass',chorus:'Chorus',gate:'Gate',deesser:'De-ess',saturation:'Sat',limiter:'Limit',stereo:'Width',highpass:'HPF',flanger:'Flange',phaser:'Phase',tremolo:'Tremolo',bitcrusher:'Crush',autopan:'Pan',ringmod:'Ring',lofitape:'Tape',vinyl:'Vinyl',filtersweep:'Sweep',voice:'Voice',exciter:'Exciter',transient:'Transient',autowah:'Wah',spring:'Spring',parallel:'NY comp'};
export const EFFECT_TITLE:Record<EffectKey,string>={pitch:'Pitch shift (changes playback speed)' ,compressor:'Compressor',eq:'Equalizer',echo:'Echo / Delay',reverb:'Reverb',bass:'Bass boost',chorus:'Chorus / Doubler',gate:'Noise gate (light)',deesser:'Sibilance control',saturation:'Tape saturation',limiter:'Peak limiter',stereo:'Stereo width',highpass:'High-pass / rumble cut',flanger:'Modulated flanger',phaser:'Phase modulation',tremolo:'Amplitude modulation',bitcrusher:'Bitcrusher (bit-depth crush)',autopan:'Auto-pan (left/right sweep)',ringmod:'Ring modulator (robot / metallic)',lofitape:'Lo-fi tape (wobble + hiss)',vinyl:'Vinyl crackle',filtersweep:'Filter sweep (low-pass / band-pass)',voice:'Voice character (super high / baby / behind you)',exciter:'Exciter (adds air and presence harmonics)',transient:'Transient shaper (attack punch and sustain control)',autowah:'Auto-wah (envelope-driven band-pass filter)',spring:'Spring reverb (boing and flutter tank)',parallel:'Parallel (New York) compression: dry plus squashed copy'};
export const EFFECT_ART:Record<EffectKey,string>={pitch:'vocal-mic',compressor:'mix-console',eq:'mastering-room',echo:'keyboard',reverb:'choir',bass:'african-percussion',chorus:'vocal-mic-purple',gate:'studio-mic',deesser:'studio-mic',saturation:'tape-machine',limiter:'mastering-room',stereo:'beat-production',highpass:'mix-console',flanger:'beat-production',phaser:'tape-machine',tremolo:'keyboard',bitcrusher:'percussion-close',autopan:'beat-production',ringmod:'vocal-mic-purple',lofitape:'tape-machine',vinyl:'acoustic',filtersweep:'mix-console',voice:'vocal-mic',exciter:'mastering-room',transient:'percussion-close',autowah:'mix-console',spring:'acoustic',parallel:'mix-console'};
export const EFFECT_PRESETS:Record<EffectKey,string[]>={
 pitch:['Natural','Down 5 semitones','Down 1 octave','Up 5 semitones','Up 1 octave'],
 compressor:['Gentle','Vocal','Rap punch','Heavy','Massive'],
 eq:['Vocal clarity','Brightness','Mid-range scoop','Low and high boost','Deep & clear','Telephone'],
 echo:['Right to left','8th note bounce','Resonant buzz','Slinky','Coin drop','Slapback','Dotted quarter','Ping-pong','Triplet bounce'],
 reverb:['Stereo width','Large hall','Small club','Long and narrow','Cathedral','Medium room'],
 bass:['Warmth','Deep bass','Bass lift','Massive deep'],
 chorus:['Subtle double','Wide chorus','Thick vocal'],
 gate:['Gentle','Room noise','Strong gate'],
 deesser:['Soft S control','Strong S control','Air control'],
 saturation:['Warm tape','Tube colour','Vintage drive'],
 limiter:['Transparent peak','Loudness catch','Firm ceiling'],
 stereo:['Natural width','Wide vocal','Narrow centre'],
 highpass:['Vocal rumble cut','Plosive cleanup','Thin radio'],
 flanger:['Classic sweep','Jet plane','Subtle width'], phaser:['Warm phase','Deep sweep','Vintage swirl'], tremolo:['Soft pulse','Vintage tremolo','Hard chop'],
 bitcrusher:['Lo-fi grit','Arcade 8-bit','Crunch'], autopan:['Smooth sweep','Fast flutter','Hard ping'], ringmod:['Robot voice','Metallic bell','Slow tremor'],
 lofitape:['Warm cassette','Worn VHS','Warped cassette'], vinyl:['Dusty record','Heavy crackle','Old 78'], filtersweep:['Low-pass sweep','Band-pass sweep','Slow tide'], voice:['Super high','Baby voice','Behind you'], exciter:['Air lift','Presence boost','Crisp edge'], transient:['Punchy attack','Tight decay','Soft attack'], autowah:['Classic wah','Quack','Gentle swell'], spring:['Surf twang','Dub tank','Short spring'], parallel:['New York punch','Heavy parallel','Smooth glue'],
};
export const PRESET_AMOUNT:Record<string,number>={'New York punch':55,'Heavy parallel':75,'Smooth glue':35,'Surf twang':50,'Dub tank':65,'Short spring':30,'Classic wah':55,'Quack':70,'Gentle swell':35,'Punchy attack':60,'Tight decay':45,'Soft attack':35,'Air lift':40,'Presence boost':55,'Crisp edge':70,'Gentle':25,'Vocal':45,'Rap punch':68,'Heavy':82,'Right to left':60,'8th note bounce':55,'Resonant buzz':72,'Slinky':38,'Coin drop':48,'Stereo width':58,'Large hall':72,'Small club':30,'Long and narrow':55,'Cathedral':90,'Medium room':42,'Warmth':32,'Deep bass':78,'Bass lift':55,'Subtle double':25,'Wide chorus':72,'Thick vocal':55,'Room noise':45,'Strong gate':80,'Down 5 semitones':18,'Down 1 octave':0,'Up 5 semitones':82,'Up 1 octave':100,'Mid-range scoop':62,'Brightness':70,'Low and high boost':68,'Vocal clarity':58,'Telephone':50,'Parametric':50,'Soft S control':32,'Strong S control':72,'Air control':45,'Warm tape':28,'Tube colour':48,'Vintage drive':72,'Transparent peak':35,'Loudness catch':65,'Firm ceiling':85,'Natural width':35,'Wide vocal':72,'Narrow centre':12,'Vocal rumble cut':28,'Plosive cleanup':80,'Thin radio':100,'Natural':50,'Classic sweep':42,'Jet plane':78,'Subtle width':25,'Warm phase':35,'Deep sweep':80,'Vintage swirl':58,'Soft pulse':28,'Vintage tremolo':52,'Hard chop':88,'Slapback':30,'Dotted quarter':58,'Ping-pong':68,'Triplet bounce':74,'Lo-fi grit':35,'Arcade 8-bit':60,'Crunch':80,'Smooth sweep':40,'Fast flutter':55,'Hard ping':70,'Robot voice':55,'Metallic bell':45,'Slow tremor':35,'Warm cassette':30,'Worn VHS':55,'Warped cassette':75,'Dusty record':30,'Heavy crackle':70,'Old 78':55,'Low-pass sweep':50,'Band-pass sweep':55,'Slow tide':40,'Super high':60,'Baby voice':50,'Behind you':55};
export const AMOUNT_LABEL:Record<EffectKey,string>={pitch:'Pitch amount',compressor:'Intensity',eq:'Tone intensity',echo:'Delay intensity',reverb:'Room / decay',bass:'Intensity',chorus:'Intensity',gate:'Threshold',deesser:'High-frequency reduction',saturation:'Drive',limiter:'Peak control',stereo:'Width',highpass:'Cutoff frequency',flanger:'Sweep intensity',phaser:'Phase depth',tremolo:'Pulse depth',bitcrusher:'Crush amount',autopan:'Pan width',ringmod:'Carrier pitch',lofitape:'Tape wear',vinyl:'Crackle level',filtersweep:'Sweep depth',voice:'Voice amount',exciter:'Harmonic drive',transient:'Shaping amount',autowah:'Wah depth',spring:'Tank size',parallel:'Squash depth'};
export const PRESET_ART=['african-percussion','keyboard','vocal-mic','vocal-mic-purple','choir','acoustic','mix-console','beat-production','studio-mic','tape-machine','mastering-room','percussion-close'];

export const CHOIR_SPEC=[['Bass',-12,-.55,.45],['Tenor',-5,-.25,.55],['Alto',4,.15,.55],['Soprano',7,.4,.4],['Treble',12,.65,.28]] as const;

export type {EffectKey,EffectState};

// Genre -> preset names used when a genre preset is applied (each one is now a fully tuned studio setting).
export const GENRE_EQ:Record<string,string>={Rap:'Vocal clarity',Amapiano:'Mid-range scoop',Trap:'Low and high boost',Pop:'Brightness',Drill:'Vocal clarity','Lo-fi':'Vocal clarity'};
export const GENRE_REVERB:Record<string,string>={Gospel:'Cathedral','R&B':'Large hall',Amapiano:'Medium room',Afrobeats:'Medium room',Acoustic:'Medium room',Pop:'Large hall',Indie:'Large hall',Soul:'Large hall',Choir:'Cathedral',Trap:'Long and narrow','Afro Soul':'Medium room','Lo-fi':'Medium room',Rap:'Small club',Drill:'Small club',Dancehall:'Small club',Spoken:'Small club'};
export const GENRE_ECHO:Record<string,string>={Trap:'8th note bounce',Amapiano:'Slinky','R&B':'Right to left',Afrobeats:'Dotted quarter',Dancehall:'8th note bounce',Pop:'Slapback',Indie:'Slapback',Drill:'Slapback',Soul:'Ping-pong',Gospel:'Dotted quarter'};
export const GENRE_COMP:Record<string,string>={Rap:'Rap punch',Trap:'Heavy',Drill:'Heavy',Dancehall:'Rap punch',Acoustic:'Gentle',Gospel:'Gentle',Choir:'Gentle',Soul:'Gentle','Afro Soul':'Gentle'};
export const GENRE_SAT:Record<string,string>={Drill:'Vintage drive','Lo-fi':'Warm tape','Afro Soul':'Tube colour',Soul:'Tube colour',Trap:'Vintage drive',Rap:'Tube colour'};
export const GENRE_LIMIT:Record<string,string>={Drill:'Firm ceiling',Trap:'Loudness catch',Rap:'Loudness catch',Pop:'Loudness catch',Dancehall:'Loudness catch'};

/** File name for a preset's photo: public/images/presets/<slug>.webp (see README in that folder). */
export const presetSlug=(name:string)=>name.toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export const presetImage=(name:string)=>`/images/presets/${presetSlug(name)}.webp`;

export const MUSICAL_SCALES=['Major','Minor','Harmonic Minor','Pentatonic Major','Pentatonic Minor'] as const;
export const asScale=(v:unknown):NonNullable<Project['musicalScale']>=>MUSICAL_SCALES.find(x=>x===v)??'Major';
/** Message of a caught value of unknown type, or `fallback` when it carries none. */
export const errorMessage=(e:unknown,fallback:string)=>typeof e==='object'&&e!==null&&'message' in e&&typeof e.message==='string'&&e.message?e.message:fallback;
export const errorName=(e:unknown)=>typeof e==='object'&&e!==null&&'name' in e&&typeof e.name==='string'?e.name:'';
/** A finite number, or undefined: used when reading untrusted archive fields. */
export const finiteNumber=(v:unknown):number|undefined=>typeof v==='number'&&Number.isFinite(v)?v:undefined;
