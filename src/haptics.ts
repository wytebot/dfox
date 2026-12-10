/**
 * Haptic feedback. Uses the Capacitor Haptics plugin in the Android app and falls back to the Vibration API on the web.
 * Every call is fire-and-forget and never throws, so feedback can never break a transport or export action.
 */
import {Capacitor} from '@capacitor/core';
import {Haptics,ImpactStyle,NotificationType} from '@capacitor/haptics';

const KEY='dfox-haptics';
let enabled=true;
try{enabled=localStorage.getItem(KEY)!=='off'}catch{/* storage blocked: keep the default */}
const native=Capacitor.isNativePlatform();

export const hapticsEnabled=()=>enabled;
export function setHapticsEnabled(on:boolean){enabled=on;try{localStorage.setItem(KEY,on?'on':'off')}catch{/* ignore */}}

function fire(plugin:()=>Promise<void>,webPattern:number|number[]){
 if(!enabled)return;
 if(native){plugin().catch(()=>{});return}
 try{navigator.vibrate?.(webPattern)}catch{/* unsupported */}
}

export const haptic={
 /** Light tick: play, stop, small toggles. */
 tap:()=>fire(()=>Haptics.impact({style:ImpactStyle.Light}),8),
 /** Firmer press: record start/stop, long-press selection. */
 press:()=>fire(()=>Haptics.impact({style:ImpactStyle.Medium}),14),
 success:()=>fire(()=>Haptics.notification({type:NotificationType.Success}),[10,40,10]),
 warning:()=>fire(()=>Haptics.notification({type:NotificationType.Warning}),[30,40,30]),
 error:()=>fire(()=>Haptics.notification({type:NotificationType.Error}),[40,50,40,50,40]),
};
