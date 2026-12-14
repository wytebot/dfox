/**
 * Haptic feedback. Uses the Capacitor Haptics plugin in the Android app and falls back to the Vibration API on the web.
 * Every call is fire-and-forget and never throws, so feedback can never break a transport or export action.
 */
import {Capacitor} from '@capacitor/core';
import {Haptics,ImpactStyle,NotificationType} from '@capacitor/haptics';

const KEY='dfox-haptics';
// Vibration is OFF by default. It only turns on if the user switches it on in Settings.
// (Key renamed from the old 'off'-based check so earlier installs also start with it off.)
let enabled=false;
try{enabled=localStorage.getItem(KEY)==='on-v2'}catch{/* storage blocked: keep the default (off) */}
const native=Capacitor.isNativePlatform();

export const hapticsEnabled=()=>enabled;
export function setHapticsEnabled(on:boolean){enabled=on;try{localStorage.setItem(KEY,on?'on-v2':'off')}catch{/* ignore */}}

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
