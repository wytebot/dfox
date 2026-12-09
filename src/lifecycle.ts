/**
 * App foreground/background notifications. In the Capacitor app the native `appStateChange` event is authoritative
 * (a WebView does not always fire `visibilitychange` when the screen locks or another app takes over); on the web
 * `visibilitychange` is used. Both feed one callback and repeats of the same state are dropped.
 */
import {Capacitor} from '@capacitor/core';

export function watchAppState(cb:(active:boolean)=>void):()=>void{
 let last:boolean|undefined,disposed=false,removeNative:(()=>void)|undefined;
 const emit=(active:boolean)=>{if(active===last)return;last=active;cb(active)};
 const onVisibility=()=>emit(document.visibilityState==='visible');
 document.addEventListener('visibilitychange',onVisibility);
 if(Capacitor.isNativePlatform()){
  import('@capacitor/app')
   .then(({App})=>App.addListener('appStateChange',({isActive})=>emit(isActive)))
   .then(handle=>{if(disposed)void handle.remove();else removeNative=()=>{void handle.remove()}})
   .catch(()=>{/* plugin missing: visibilitychange still covers it */});
 }
 return()=>{disposed=true;document.removeEventListener('visibilitychange',onVisibility);removeNative?.()};
}
