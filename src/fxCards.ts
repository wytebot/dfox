import type {Track,EffectKey} from './audio';
import {retuneForStrength,syncDelayMs,currentBpm} from './audio';

/** A one-tap card on the track. Its strength (0-100) is the only thing the user changes after the tap. */
export type FxCard={
 id:string;
 name:string;
 desc:string;
 kind:'tune'|'shift'|'effect'|'pan';
 /** Pro-only card: free users see it with a crown and are sent to the Pro screen. */
 pro?:boolean;
 strength:number;
 /** pan: manual position -100 (left)..100 (right), automatic sweep on/off, sweep speed 1..10. */
 pos?:number;
 auto?:boolean;
 speed?:number;
 /** tune: strong slider. A short slide is already heavy (about 45% on the slider is full, robotic tune). */
 heavy?:boolean;
 /** shift: semitones at 100%. */
 base?:number;
 /** effect: wet/dry mix at 100% strength (reverb keeps the dry voice, so this is below 100). */
 mix?:number;
 /** effect: level of each effect at 100%, and its preset. */
 levels?:Partial<Record<EffectKey,number>>;
 /** effect (delay): time between repeats in ms and how many repeats follow (0-100). */
 timeMs?:number;
 /** effect (delay): beat division ('1/4','1/8','1/8d','1/16','1/8t'). The delay time follows the Studio tempo (metronome) and is kept in step when it changes. */
 sync?:string;
 feedback?:number;
 presets?:Partial<Record<EffectKey,string>>;
};

/**
 * Telephone cards (EQ preset 'Telephone'): the voice is band-limited like a phone line (low cut + high cut, 24 dB/oct each side, plus a honky mid lift).
 * The level is how far the band closes: 25 is a thin phone, 45 is a classic call (about 525 Hz to 3.9 kHz), 100 is a tiny handset.
 * They share the EQ slot, so a Telephone card replaces other EQ cards (Clarity, Bright, ...) and the Strength slider fades the effect.
 */
export const TELEPHONE_CARDS:FxCard[]=[
 {id:'eq',name:'Telephone',desc:'Classic phone-call voice',kind:'effect',strength:100,levels:{eq:45},presets:{eq:'Telephone'}},
 {id:'eq',name:'Light Phone',pro:true,desc:'Thin, lightly filtered phone line',kind:'effect',strength:100,levels:{eq:25},presets:{eq:'Telephone'}},
 {id:'eq',name:'Old Phone',pro:true,desc:'Narrow, honky old handset',kind:'effect',strength:100,levels:{eq:70},presets:{eq:'Telephone'}},
 {id:'eq',name:'Tiny Handset',pro:true,desc:'Very small, tinny speaker',kind:'effect',strength:100,levels:{eq:100},presets:{eq:'Telephone'}},
];

/** Left-right cycles per second for speed steps 1..10. */
export const PAN_SPEEDS=[.1,.2,.3,.45,.65,.9,1.3,1.8,2.5,3.5];
export const panRateHz=(speed:number)=>PAN_SPEEDS[Math.max(1,Math.min(PAN_SPEEDS.length,Math.round(speed)))-1];

// Merged layers carry their own pan, which would override the track's: clear it so the card controls the whole track.
const unpinClips=(t:Track)=>t.clips?.map(c=>({...c,pan:undefined}));

/** Tune strength actually applied. The strong Auto Tune slider runs 2.2x steeper, so a short slide gives a heavy effect. */
export const tuneStrengthOf=(card:Pick<FxCard,'strength'|'heavy'>)=>Math.max(0,Math.min(100,Math.round(card.heavy?card.strength*2.2:card.strength)));

export type CardChange={over:Partial<Track>;bake?:{strength:number;retune?:number}};

const manual=(t:Track,keys:EffectKey[])=>[...new Set([...(t.manualFx??[]),...keys])];
const replaceCard=(list:FxCard[]|undefined,card:FxCard)=>{
 const keys=new Set(Object.keys(card.levels||{}) as EffectKey[]);
 const cards=(list||[]).filter(c=>c.id!==card.id&&(card.kind==='effect'||c.kind!==card.kind));
 // A single effect slot has one owner. When a newer card takes a shared effect,
 // leave the older card installed for any other effects it still controls.
 const retained:FxCard[]=[];
 for(const old of cards){
  if(old.kind!=='effect'||!keys.size){retained.push(old);continue}
  const levels={...(old.levels||{})},presets={...(old.presets||{})};
  for(const key of keys){delete levels[key];delete presets[key]}
  if(Object.keys(levels).length)retained.push({...old,levels,presets});
 }
 return [...retained,card];
};

/** Adds a card, or changes its strength. Tune and shift cards re-bake the take; effect cards change the live chain only. */
function cardChangeRaw(t:Track,card:FxCard):CardChange{
 if(card.kind==='tune'){
  const eff=tuneStrengthOf(card),retune=retuneForStrength(eff);
  const effects={...t.effects,pitch:{...t.effects.pitch,enabled:eff>0,strength:eff,retuneSpeedMs:retune}};
  return {over:{effects,fxBase:t.fxBase?{...t.fxBase,pitch:effects.pitch}:undefined,manualFx:manual(t,['pitch']),fxCards:replaceCard(t.fxCards,card)},bake:{strength:eff,retune}};
 }
 if(card.kind==='shift'){
  /* The slider is eased so even a low setting is clearly audible (50% gives about 60% of the full shift). */const semis=(card.base??0)*Math.pow(Math.max(0,Math.min(100,card.strength))/100,.75),p=t.effects.pitch;
  return {over:{voiceShift:semis,fxCards:replaceCard(t.fxCards,card)},bake:{strength:p.enabled?(p.strength??0):0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='pan'){
  const auto=!!card.auto;
  const autopan={...t.effects.autopan,enabled:auto,amount:100,mix:100,preset:'Smooth sweep',rateHz:panRateHz(card.speed??4)};
  // While Auto pan sweeps, the voice sits in the middle; the manual position is remembered for when it is switched off.
  return {over:{pan:auto?0:(card.pos??0)/100,clips:unpinClips(t),effects:{...t.effects,autopan},fxBase:t.fxBase?{...t.fxBase,autopan}:undefined,manualFx:manual(t,['autopan']),fxCards:replaceCard(t.fxCards,card)}};
 }
 const keys=Object.keys(card.levels||{}) as EffectKey[];
 // Make the first part of the strength slider musically useful: a short move should
 // create an obvious effect, while the upper range still gives fine control.
 // 10% slider ~= 42% of the target, 25% ~= 57%, 50% ~= 77%, 100% = full.
 const slider= Math.max(0,Math.min(100,card.strength))/100;
 const intensity=slider===0?0:Math.pow(slider,.30);
 let eff=t.effects;
 for(const k of keys)eff={...eff,[k]:{...eff[k],enabled:card.strength>0,mix:(card.mix??100)*intensity,// Non-linear wet level makes small slider movements immediately audible.
   // Reverb room-size presets retain their character; other effects scale their depth non-linearly.
   amount:Math.min(100,(card.levels?.[k]??50)*(k==='eq'&&card.presets?.eq==='Telephone'?slider:k==='reverb'?1:intensity)*(k==='bass'||k==='transient'||(k==='eq'&&card.presets?.eq!=='Telephone')?1.42:1)),preset:card.presets?.[k]??eff[k].preset,
   ...(k==='echo'&&card.sync?{timeMs:syncDelayMs(currentBpm(),card.sync),feedback:card.feedback??eff[k].feedback,sync:card.sync}:k==='echo'&&card.timeMs!==undefined?{timeMs:card.timeMs,feedback:card.feedback??eff[k].feedback,sync:undefined}:{})}};
 return {over:{effects:eff,fxBase:t.fxBase?{...t.fxBase,...Object.fromEntries(keys.map(k=>[k,eff[k]]))}:undefined,manualFx:manual(t,keys),fxCards:replaceCard(t.fxCards,card)}};
}

/** Removes a card and switches its sound off. */
function cardRemoveRaw(t:Track,card:FxCard):CardChange{
 const cards=(t.fxCards||[]).filter(c=>!(c.id===card.id||(card.kind!=='effect'&&c.kind===card.kind)));
 if(card.kind==='tune'){
  const p=t.effects.pitch;
  const pitch={...p,enabled:false};
  return {over:{effects:{...t.effects,pitch},fxBase:t.fxBase?{...t.fxBase,pitch}:undefined,manualFx:manual(t,['pitch']),fxCards:cards},bake:{strength:0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='shift'){
  const p=t.effects.pitch;
  return {over:{voiceShift:0,fxCards:cards},bake:{strength:p.enabled?(p.strength??0):0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='pan'){
  const autopan={...t.effects.autopan,enabled:false};
  return {over:{pan:0,clips:unpinClips(t),effects:{...t.effects,autopan},fxBase:t.fxBase?{...t.fxBase,autopan}:undefined,fxCards:cards}};
 }
 let eff=t.effects;
 for(const k of Object.keys(card.levels||{}) as EffectKey[])eff={...eff,[k]:{...eff[k],enabled:false}};
 const base=t.fxBase?{...t.fxBase}:undefined;
 if(base)for(const k of Object.keys(card.levels||{}) as EffectKey[])base[k]={...base[k],enabled:false};
 return {over:{effects:eff,fxBase:base,manualFx:manual(t,Object.keys(card.levels||{}) as EffectKey[]),fxCards:cards}};
}

/** Merged/pasted clips keep their own effects, and a clip's effects win over the track's, so a card change would never be heard on them. Push the new track effects into those clips. */
function syncClipFx(t:Track,r:CardChange):CardChange{
 const fx=r.over.effects;if(!fx)return r;
 const src=r.over.clips??t.clips;if(!src?.some(c=>c.effects))return r;
 return{...r,over:{...r.over,clips:src.map(c=>c.effects?{...c,effects:fx}:c)}};
}
export function cardChange(t:Track,card:FxCard):CardChange{return syncClipFx(t,cardChangeRaw(t,card))}
export function cardRemove(t:Track,card:FxCard):CardChange{return syncClipFx(t,cardRemoveRaw(t,card))}
