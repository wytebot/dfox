import type {Track,EffectKey} from './audio';
import {retuneForStrength} from './audio';

/** A one-tap card on the track. Its strength (0-100) is the only thing the user changes after the tap. */
export type FxCard={
 id:string;
 name:string;
 desc:string;
 kind:'tune'|'shift'|'denoise'|'effect'|'volume';
 strength:number;
 /** shift: semitones at 100%. volume: the track's level before the slider was used. */
 base?:number;
 /** effect: wet/dry mix at 100% strength (reverb keeps the dry voice, so this is below 100). */
 mix?:number;
 /** effect: level of each effect at 100%, and its preset. */
 levels?:Partial<Record<EffectKey,number>>;
 presets?:Partial<Record<EffectKey,string>>;
};

export type CardChange={over:Partial<Track>;bake?:{strength:number;retune?:number}};

/** Heavy response curve: a small slider move already gives a big change (10% -> 28%, 25% -> 47%, 50% -> 68%). */
export const heavy=(strength:number)=>Math.pow(Math.max(0,Math.min(100,strength))/100,.55);
/** Volume slider: 0% leaves the level alone, 10% adds ~4.5 dB, 25% ~9 dB, 50% ~12 dB, 100% +18 dB. */
export const volumeBoostDb=(strength:number)=>18*Math.pow(Math.max(0,Math.min(100,strength))/100,.6);
const manual=(t:Track,keys:EffectKey[])=>[...new Set([...(t.manualFx??[]),...keys])];
const replaceCard=(list:FxCard[]|undefined,card:FxCard)=>{
 const cards=list||[];
 const same=(c:FxCard)=>c.id===card.id||(card.kind!=='effect'&&c.kind===card.kind);
 return [...cards.filter(c=>!same(c)),card];
};

/** Adds a card, or changes its strength. Tune and shift cards re-bake the take; effect cards change the live chain only. */
export function cardChange(t:Track,card:FxCard):CardChange{
 if(card.kind==='tune'){
  // The slider shows what the user chose; the take is tuned with the heavy curve, so a small move already snaps notes.
  const eff=card.strength>0?Math.round(100*heavy(card.strength)):0,retune=retuneForStrength(eff);
  const effects={...t.effects,pitch:{...t.effects.pitch,enabled:card.strength>0,strength:eff,retuneSpeedMs:retune}};
  return {over:{effects,manualFx:manual(t,['pitch']),fxCards:replaceCard(t.fxCards,card)},bake:{strength:eff,retune}};
 }
 if(card.kind==='shift'){
  const semis=(card.base??0)*card.strength/100,p=t.effects.pitch;
  return {over:{voiceShift:semis,fxCards:replaceCard(t.fxCards,card)},bake:{strength:p.enabled?(p.strength??0):0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='denoise'){
  const d=card.strength/100,p=t.effects.pitch;
  return {over:{denoise:d>0?Math.max(.05,d):0,fxCards:replaceCard(t.fxCards,card)},bake:{strength:p.enabled?(p.strength??0):0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='volume'){
  const base=(t.fxCards||[]).find(c=>c.id===card.id)?.base??t.volume,db=volumeBoostDb(card.strength);
  return {over:{volume:Math.min(16,base*Math.pow(10,db/20)),fxCards:replaceCard(t.fxCards,{...card,base})}};
 }
 const keys=Object.keys(card.levels||{}) as EffectKey[];
 let eff=t.effects;
 for(const k of keys)eff={...eff,[k]:{...eff[k],enabled:card.strength>0,mix:(card.mix??100)*(k==='reverb'?card.strength/100:heavy(card.strength)),// A reverb keeps its room size: Strength only sets how much of it is heard, so each space stays at its own distance.
   amount:(card.levels?.[k]??50)*(k==='reverb'?1:heavy(card.strength)),preset:card.presets?.[k]??eff[k].preset}};
 return {over:{effects:eff,manualFx:manual(t,keys),fxCards:replaceCard(t.fxCards,card)}};
}

/** Removes a card and switches its sound off. */
export function cardRemove(t:Track,card:FxCard):CardChange{
 const cards=(t.fxCards||[]).filter(c=>!(c.id===card.id||(card.kind!=='effect'&&c.kind===card.kind)));
 if(card.kind==='tune'){
  const p=t.effects.pitch;
  return {over:{effects:{...t.effects,pitch:{...p,enabled:false}},fxCards:cards},bake:{strength:0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='shift'){
  const p=t.effects.pitch;
  return {over:{voiceShift:0,fxCards:cards},bake:{strength:p.enabled?(p.strength??0):0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='denoise'){
  const p=t.effects.pitch;
  return {over:{denoise:0,fxCards:cards},bake:{strength:p.enabled?(p.strength??0):0,retune:p.retuneSpeedMs}};
 }
 if(card.kind==='volume'){
  const base=(t.fxCards||[]).find(c=>c.id===card.id)?.base??t.volume;
  return {over:{volume:base,fxCards:cards}};
 }
 let eff=t.effects;
 for(const k of Object.keys(card.levels||{}) as EffectKey[])eff={...eff,[k]:{...eff[k],enabled:false}};
 return {over:{effects:eff,fxCards:cards}};
}
