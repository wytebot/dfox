import {Capacitor} from '@capacitor/core';
import {Filesystem,Directory} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';
import type {Track,EffectKey,EffectState} from './audio';
import {LIGHT_FX_KEYS} from './audio';
import type {PluginId} from './plugins';

export type TrackSettings={id:string;trackId:string;trackName:string;savedAt:number;volume:number;pan:number;muted:boolean;solo:boolean;pitchSemitones?:number;offsetMs?:number;effects:Track['effects'];trimDb?:number;sendReverb?:number;sendEcho?:number;plugins?:Track['plugins']};
export type Project={id:string;name:string;updated:number;tracks:Track[];savedSettings:TrackSettings[];musicalKey?:string;musicalScale?:'Major'|'Minor'|'Harmonic Minor'|'Pentatonic Major'|'Pentatonic Minor';lyricsSheets?:{id:string;name:string;content:string}[];selectedLyricsSheetId?:string;coverArt?:string;/** True once exported; the studio Save button makes it unfinished again. */finished?:boolean;/** The exported song, kept so a finished project plays without opening the studio. */mix?:{blob:Blob;ext:string};/** Set while the audio is still on disk (library entries): `tracks` is empty until the project is opened. */stored?:import('./storage').StoredRow};
export type Screen='library'|'studio'|'presets'|'beats'|'settings'|'help'|'project-settings'|'preview'|'pro'|'fx';

export const TRACK_COLORS=['#e595c3','#af60d7','#f5a742','#3ecf8e','#f2709c','#a9b4c7'];

export const uid=()=>crypto.randomUUID?.()||`${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;
export const safeName=(s:string)=>s.replace(/[^a-z0-9-_]+/gi,'-').replace(/^-|-$/g,'')||'dfox-project';
/** Saves a file. In the Android app a blob: link with `download` does nothing, so the file is written to the app cache with
 *  its real name and handed to the Android share sheet ("Save to Files", XPlayer, Drive...). In a browser it downloads normally. */
export async function downloadBlob(blob:Blob,name:string):Promise<void>{
 if(Capacitor.isNativePlatform()){
  const path=`exports/${name}`;
  // Written in 768 KB pieces (a multiple of 3 bytes, so every piece is valid Base64 on its own). One giant Base64 string of a whole
  // mix is tens of MB and froze or crashed small phones; pieces also let the UI breathe between writes.
  const STEP=3*256*1024;
  const b64Of=(part:Blob)=>new Promise<string>((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]||'');r.onerror=()=>rej(new Error('read failed'));r.readAsDataURL(part)});
  for(let off=0;off<blob.size||off===0;off+=STEP){
   const data=await b64Of(blob.slice(off,off+STEP));
   if(off===0)await Filesystem.writeFile({path,data,directory:Directory.Cache,recursive:true});
   else await Filesystem.appendFile({path,data,directory:Directory.Cache});
   if(blob.size===0)break;
  }
  const {uri}=await Filesystem.getUri({path,directory:Directory.Cache});
  await Share.share({title:name,dialogTitle:`Save ${name}`,files:[uri]});
  return;
 }
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
 window.setTimeout(()=>URL.revokeObjectURL(url),4000);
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
 choir:'Turn the selected vocal take into a double, triple or bigger stack. Every harmony voice becomes its own track, timed exactly with the original, so you can mix and edit each one.',
 export:'Render the full session, respecting mute and solo, to a WAV file on your device.',
 archive:'Package every original audio track and the project settings into a portable .dfox archive you can re-import later.',
 preset:'Apply a genre starting point to the selected track. You can still adjust every effect afterwards.',
 monitor:'Hear your microphone through your headphones while you record. Use headphones to avoid feedback.',
};

export const EFFECT_ORDER:EffectKey[]=(['pitch','compressor','eq','echo','reverb','bass','chorus','gate','deesser','saturation','limiter','stereo','highpass','flanger','phaser','tremolo','bitcrusher','autopan','ringRobot','ringBell','ringTremor','lofitape','vinyl','sweepLow','sweepBand','sweepTide','voiceHigh','voiceBaby','voiceBehind','exciter','transient','autowah','spring','parallel','vocalDepth'] as EffectKey[]).filter(k=>(LIGHT_FX_KEYS as readonly string[]).includes(k));
export const FX_GROUP:EffectKey[]=(['pitch','bass','chorus','gate','deesser','saturation','limiter','stereo','highpass','flanger','phaser','tremolo','bitcrusher','autopan','ringRobot','ringBell','ringTremor','lofitape','vinyl','sweepLow','sweepBand','sweepTide','voiceHigh','voiceBaby','voiceBehind','exciter','transient','autowah','spring','parallel','vocalDepth'] as EffectKey[]).filter(k=>(LIGHT_FX_KEYS as readonly string[]).includes(k));
export type FxCategory='fx'|'compressor'|'eq';
export const FX_CATEGORIES:{id:FxCategory;label:string}[]=[{id:'fx',label:'FX'},{id:'compressor',label:'Compressor'},{id:'eq',label:'EQ'}];
export const categoryOf=(k:EffectKey):FxCategory=>FX_GROUP.includes(k)?'fx':k as FxCategory;
export const EFFECT_NAMES:Record<EffectKey,string>={pitch:'Pitch Shift',compressor:'Compressor',eq:'Equalizer',echo:'Echo / Delay',reverb:'Reverb',bass:'Bass Boost',chorus:'Chorus / Doubler',gate:'Noise Gate',deesser:'De-esser',saturation:'Saturation',limiter:'Limiter',stereo:'Stereo Width',highpass:'High-pass Filter',flanger:'Flanger',phaser:'Phaser',tremolo:'Tremolo',bitcrusher:'Bitcrusher',autopan:'Auto-pan',lofitape:'Lo-fi Tape',vinyl:'Vinyl Crackle',exciter:'Exciter / Enhancer',transient:'Transient Shaper',autowah:'Auto-wah',spring:'Spring Reverb',parallel:'Parallel Compression',vocalDepth:'Vocal Depth & Smooth',voiceHigh:'Super High Voice',voiceBaby:'Baby Voice',voiceBehind:'Behind You',ringRobot:'Robot Voice',ringBell:'Metallic Bell',ringTremor:'Slow Tremor',sweepLow:'Low-pass Sweep',sweepBand:'Band-pass Sweep',sweepTide:'Slow Tide'};
export const EFFECT_TAB:Record<EffectKey,string>={pitch:'Pitch',compressor:'Comp',eq:'EQ',echo:'Echo',reverb:'Reverb',bass:'Bass',chorus:'Chorus',gate:'Gate',deesser:'De-ess',saturation:'Sat',limiter:'Limit',stereo:'Width',highpass:'HPF',flanger:'Flange',phaser:'Phase',tremolo:'Tremolo',bitcrusher:'Crush',autopan:'Pan',lofitape:'Tape',vinyl:'Vinyl',exciter:'Exciter',transient:'Transient',autowah:'Wah',spring:'Spring',parallel:'NY comp',vocalDepth:'Depth',voiceHigh:'High',voiceBaby:'Baby',voiceBehind:'Behind',ringRobot:'Robot',ringBell:'Bell',ringTremor:'Tremor',sweepLow:'Low sweep',sweepBand:'Band sweep',sweepTide:'Tide'};
export const EFFECT_TITLE:Record<EffectKey,string>={pitch:'Pitch shift (changes playback speed)' ,compressor:'Compressor',eq:'Equalizer',echo:'Echo / Delay',reverb:'Reverb',bass:'Bass boost',chorus:'Chorus / Doubler',gate:'Noise gate (light)',deesser:'Sibilance control',saturation:'Tape saturation',limiter:'Peak limiter',stereo:'Stereo width',highpass:'High-pass / rumble cut',flanger:'Modulated flanger',phaser:'Phase modulation',tremolo:'Amplitude modulation',bitcrusher:'Bitcrusher (bit-depth crush)',autopan:'Auto-pan (left/right sweep)',lofitape:'Lo-fi tape (wobble + hiss)',vinyl:'Vinyl crackle',exciter:'Exciter (adds air and presence harmonics)',transient:'Transient shaper (attack punch and sustain control)',autowah:'Auto-wah (envelope-driven band-pass filter)',spring:'Spring reverb (boing and flutter tank)',parallel:'Parallel (New York) compression: dry plus squashed copy',vocalDepth:'Adds gentle compression, presence and room-like depth for vocals',voiceHigh:'Super high voice (raises pitch)',voiceBaby:'Baby voice (raises pitch)',voiceBehind:'Behind you (dark, distant voice)',ringRobot:'Robot voice (ring modulator)',ringBell:'Metallic bell (ring modulator)',ringTremor:'Slow tremor (ring modulator)',sweepLow:'Low-pass sweep',sweepBand:'Band-pass sweep',sweepTide:'Slow tide sweep'};
export const EFFECT_ART:Record<EffectKey,string>={pitch:'vocal-mic',compressor:'mix-console',eq:'mastering-room',echo:'keyboard',reverb:'choir',bass:'african-percussion',chorus:'vocal-mic-purple',gate:'studio-mic',deesser:'studio-mic',saturation:'tape-machine',limiter:'mastering-room',stereo:'beat-production',highpass:'mix-console',flanger:'beat-production',phaser:'tape-machine',tremolo:'keyboard',bitcrusher:'percussion-close',autopan:'beat-production',lofitape:'tape-machine',vinyl:'acoustic',exciter:'mastering-room',transient:'percussion-close',autowah:'mix-console',spring:'acoustic',parallel:'mix-console',vocalDepth:'vocal-mic',voiceHigh:'vocal-mic',voiceBaby:'vocal-mic-purple',voiceBehind:'choir',ringRobot:'vocal-mic-purple',ringBell:'keyboard',ringTremor:'tape-machine',sweepLow:'mix-console',sweepBand:'beat-production',sweepTide:'acoustic'};
export const EFFECT_PRESETS:Record<EffectKey,string[]>={
 pitch:['Natural','Down 5 semitones','Down 1 octave','Up 5 semitones','Up 1 octave'],
 compressor:['Vocal leveler','Gentle','Vocal','Rap punch','Heavy','Massive'],
 vocalDepth:['Vocal depth','Smooth lead','Forward and warm'],
 eq:['Vocal clarity','Brightness','Mid-range scoop','Low and high boost','Deep & clear','Telephone','Behind you'],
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
 bitcrusher:['Lo-fi grit','Arcade 8-bit','Crunch'], autopan:['Smooth sweep','Fast flutter','Hard ping'], ringRobot:['Robot voice'], ringBell:['Metallic bell'], ringTremor:['Slow tremor'], lofitape:['Warm cassette','Worn VHS','Warped cassette'], vinyl:['Dusty record','Heavy crackle','Old 78'], sweepLow:['Low-pass sweep'], sweepBand:['Band-pass sweep'], sweepTide:['Slow tide'], voiceHigh:['Super high'], voiceBaby:['Baby voice'], voiceBehind:['Distant voice'], exciter:['Air lift','Presence boost','Crisp edge'], transient:['Punchy attack','Tight decay','Soft attack'], autowah:['Classic wah','Quack','Gentle swell'], spring:['Surf twang','Dub tank','Short spring'], parallel:['New York punch','Heavy parallel','Smooth glue'],
};
export const PRESET_AMOUNT:Record<string,number>={'New York punch':55,'Heavy parallel':75,'Smooth glue':35,'Surf twang':50,'Dub tank':65,'Short spring':30,'Classic wah':55,'Quack':70,'Gentle swell':35,'Punchy attack':60,'Tight decay':45,'Soft attack':35,'Air lift':40,'Presence boost':55,'Crisp edge':70,'Gentle':25,'Vocal':45,'Rap punch':68,'Vocal leveler':72,'Heavy':82,'Right to left':60,'8th note bounce':55,'Resonant buzz':72,'Slinky':38,'Coin drop':48,'Stereo width':58,'Large hall':72,'Small club':30,'Long and narrow':55,'Cathedral':90,'Medium room':42,'Warmth':32,'Deep bass':78,'Bass lift':55,'Subtle double':25,'Wide chorus':72,'Thick vocal':55,'Room noise':45,'Strong gate':80,'Down 5 semitones':18,'Down 1 octave':0,'Up 5 semitones':82,'Up 1 octave':100,'Mid-range scoop':62,'Brightness':70,'Low and high boost':68,'Vocal clarity':58,'Telephone':75,'Parametric':50,'Soft S control':32,'Strong S control':72,'Air control':45,'Warm tape':28,'Tube colour':48,'Vintage drive':72,'Transparent peak':35,'Loudness catch':65,'Firm ceiling':85,'Natural width':35,'Wide vocal':72,'Narrow centre':12,'Vocal rumble cut':28,'Plosive cleanup':80,'Thin radio':100,'Natural':50,'Classic sweep':42,'Jet plane':78,'Subtle width':25,'Warm phase':35,'Deep sweep':80,'Vintage swirl':58,'Soft pulse':28,'Vintage tremolo':52,'Hard chop':88,'Slapback':30,'Dotted quarter':58,'Ping-pong':68,'Triplet bounce':74,'Lo-fi grit':35,'Arcade 8-bit':60,'Crunch':80,'Smooth sweep':40,'Fast flutter':55,'Hard ping':70,'Robot voice':55,'Metallic bell':45,'Slow tremor':35,'Warm cassette':30,'Worn VHS':55,'Warped cassette':75,'Dusty record':30,'Heavy crackle':70,'Old 78':55,'Low-pass sweep':50,'Band-pass sweep':55,'Slow tide':40,'Super high':60,'Baby voice':75,'Behind you':75,'Distant voice':75};
/** Sub-effects: single-slider parts of a bigger control (the Vocal tone EQ stages and the two sends). Each one can be picked on its own,
 *  appears in the dock as its own icon and has its own slider. They are stored where they always were (`track.plugins` and
 *  `track.sendReverb/sendEcho`), so saved projects, Fine-tune sliders and the audio engine need no migration. A sub-effect is "on"
 *  while its value is above 0, which is why its dock slider starts at 1 and removing it sets the value back to 0. */
export type SubFxKey=PluginId|'sendReverb'|'sendEcho';
export type SubFxDef={key:SubFxKey;title:string;tab:string;group:string;art:string;start:number;hint:string};
export const SUB_FX:readonly SubFxDef[]=[
 {key:'mudCut',title:'Mud cut',tab:'Mud',group:'Vocal tone',art:'studio-mic',start:50,hint:'Removes boxy build-up around 280 Hz (up to -3 dB).'},
 {key:'presence',title:'Presence',tab:'Presence',group:'Vocal tone',art:'vocal-mic',start:50,hint:'Adds forward clarity around 3.2 kHz (up to +3 dB).'},
 {key:'air',title:'Air',tab:'Air',group:'Vocal tone',art:'mastering-room',start:50,hint:'Adds sheen above 11 kHz (up to +3 dB).'},
 {key:'sendReverb',title:'Reverb send',tab:'Rev send',group:'Sends',art:'choir',start:25,hint:'Feeds the shared reverb after the fader, so one space can glue several tracks together.'},
 {key:'sendEcho',title:'Echo send',tab:'Echo send',group:'Sends',art:'keyboard',start:25,hint:'Feeds the shared echo after the fader, so one delay can sit behind several tracks.'},
];
export const SUB_FX_KEYS:readonly SubFxKey[]=SUB_FX.map(d=>d.key);
export const isSubFx=(k:string):k is SubFxKey=>(SUB_FX_KEYS as readonly string[]).includes(k);
export const subFxDef=(k:SubFxKey):SubFxDef=>SUB_FX.find(d=>d.key===k)!;
/** Current value of a sub-effect on a track, 0..100 (0 = off). */
export function subFxValue(t:Pick<Track,'plugins'|'sendReverb'|'sendEcho'>,k:SubFxKey):number{
 const v=k==='sendReverb'?t.sendReverb:k==='sendEcho'?t.sendEcho:(t.plugins?.[k]??0)*100;
 return Math.max(0,Math.min(100,Math.round(Number.isFinite(v as number)?(v as number):0)));
}
/** Returns the track with one sub-effect set to `value` (0..100). 0 switches it off and drops the stored field. */
export function withSubFx(t:Track,k:SubFxKey,value:number):Track{
 const v=Math.max(0,Math.min(100,Math.round(Number.isFinite(value)?value:0)));
 if(k==='sendReverb')return{...t,sendReverb:v>0?v:undefined};
 if(k==='sendEcho')return{...t,sendEcho:v>0?v:undefined};
 const next={...t.plugins};if(v>0)next[k]=v/100;else delete next[k];
 return{...t,plugins:Object.keys(next).length?next:undefined};
}
/** Sub-effects that are on for this track, in picker order. */
export const activeSubFx=(t:Pick<Track,'plugins'|'sendReverb'|'sendEcho'>):SubFxKey[]=>SUB_FX_KEYS.filter(k=>subFxValue(t,k)>0);

export const AMOUNT_LABEL:Record<EffectKey,string>={pitch:'Pitch amount',compressor:'Intensity',eq:'Tone intensity',echo:'Delay intensity',reverb:'Room / decay',bass:'Intensity',chorus:'Intensity',gate:'Threshold',deesser:'High-frequency reduction',saturation:'Drive',limiter:'Peak control',stereo:'Width',highpass:'Cutoff frequency',flanger:'Sweep intensity',phaser:'Phase depth',tremolo:'Pulse depth',bitcrusher:'Crush amount',autopan:'Pan width',lofitape:'Tape wear',vinyl:'Crackle level',exciter:'Harmonic drive',transient:'Shaping amount',autowah:'Wah depth',spring:'Tank size',parallel:'Squash depth',vocalDepth:'Depth & smoothness',voiceHigh:'Pitch lift',voiceBaby:'Pitch lift',voiceBehind:'Distance',ringRobot:'Carrier pitch',ringBell:'Carrier pitch',ringTremor:'Carrier pitch',sweepLow:'Sweep depth',sweepBand:'Sweep depth',sweepTide:'Sweep depth'};
export const PRESET_ART=['african-percussion','keyboard','vocal-mic','vocal-mic-purple','choir','acoustic','mix-console','beat-production','studio-mic','tape-machine','mastering-room','percussion-close'];

/** The harmony voices Choir Studio can add, in the order they are used: asking for N voices takes the first N, so every count is a musical
 *  stack (2 = high + low third, 3 adds the fifth, 4 adds the octave below ...). `degrees`/`octaves` drive the in-key mode (scale steps from the
 *  note being sung), `semitones` the fixed-interval mode. `pan` -1..1 and `volume` are the track's starting fader values; voices alternate sides. */
export type HarmonyVoice={id:string;name:string;semitones:number;degrees:number;octaves:number;pan:number;volume:number};
export const HARMONY_VOICES:readonly HarmonyVoice[]=[
 {id:'high3',name:'High 3rd',semitones:4,degrees:2,octaves:0,pan:-.35,volume:.8},
 {id:'low3',name:'Low 3rd',semitones:-3,degrees:-2,octaves:0,pan:.35,volume:.8},
 {id:'high5',name:'High 5th',semitones:7,degrees:4,octaves:0,pan:-.65,volume:.7},
 {id:'oct-down',name:'Octave down',semitones:-12,degrees:0,octaves:-1,pan:.1,volume:.62},
 {id:'oct-up',name:'Octave up',semitones:12,degrees:0,octaves:1,pan:-.1,volume:.55},
 {id:'low5',name:'Low 5th',semitones:-7,degrees:-4,octaves:0,pan:.65,volume:.62},
 {id:'high6',name:'High 6th',semitones:9,degrees:5,octaves:0,pan:-.9,volume:.55},
 {id:'top3',name:'Top 3rd',semitones:16,degrees:2,octaves:1,pan:.9,volume:.48},
];
/** Most harmony voices one run can add (= HARMONY_VOICES.length). The picker counts voices ADDED to the original take. */
export const MAX_HARMONY_VOICES=HARMONY_VOICES.length;
/** "Double", "Triple" ... for the number of voices added; the original take counts as one of the stack. */
export const harmonyStackName=(added:number)=>added<=1?'Double':added===2?'Triple':added===3?'Quad':`${added+1}-voice stack`;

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
