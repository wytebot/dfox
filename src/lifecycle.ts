/**
 * App foreground/background notifications. In the Capacitor app the native `appStateChange` event is authoritative
 * (a WebView does not always fire `visibilitychange` when the screen locks or another app takes over); on the web
 * `visibilitychange` is used. Both feed one callback and repeats of the same state are dropped.
 */
import {Capacitor} from '@capacitor/core';

// The system file picker covers the app, which looks like leaving it. Remember that it is open so it isn't treated that way.
let picking=false;
export const isPickingFile=()=>picking;
if(typeof document!=='undefined'){
 const isFile=(e:Event)=>e.target instanceof HTMLInputElement&&e.target.type==='file';
 document.addEventListener('click',e=>{if(isFile(e))picking=true},true);
 for(const type of ['change','cancel'])document.addEventListener(type,e=>{if(isFile(e))picking=false},true);
 document.addEventListener('pointerdown',()=>{picking=false},true);   // a touch inside the app means the picker is gone
}

export function watchAppState(cb:(active:boolean)=>void):()=>void{
 let last:boolean|undefined,disposed=false,removeNative:(()=>void)|undefined;
 const emit=(active:boolean)=>{if(active===last)return;last=active;if(active)picking=false;cb(active)};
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
