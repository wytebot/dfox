/**
 * Firebase Auth is the biggest dependency at startup and nothing on the first screen needs it, so it loads after the
 * first paint (or on first use). Same API as ./firebase, so callers only change their import path.
 */
import type {User} from 'firebase/auth';
export type DfoxUser=User;
const load=()=>import('./firebase');

/** Same check as firebase.ts, kept here so error handling never has to wait for the Firebase chunk. */
export function isSignInCancelled(e:unknown){
 const code=typeof e==='object'&&e!==null&&'code' in e?String((e as {code?:unknown}).code):'';
 const msg=typeof e==='object'&&e!==null&&'message' in e?String((e as {message?:unknown}).message):'';
 return /cancel|dismiss|closed-by-user|popup-closed/i.test(`${code} ${msg}`);
}
/** Starts watching auth state once the browser is idle. Returns an unsubscribe that is safe to call at any time. */
export function watchUser(cb:(u:User|null)=>void){
 let cancelled=false,unsub:(()=>void)|undefined,timer=0,idle=0;
 const go=()=>{load().then(m=>{if(!cancelled)unsub=m.watchUser(cb)}).catch(()=>{if(!cancelled)cb(null)})};
 const ric=(window as Window&{requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;
 if(ric)idle=ric(go,{timeout:1200});else timer=window.setTimeout(go,250);
 return()=>{cancelled=true;if(timer)clearTimeout(timer);if(idle)(window as Window&{cancelIdleCallback?:(n:number)=>void}).cancelIdleCallback?.(idle);unsub?.()};
}
export const googleSignIn=async()=>(await load()).googleSignIn();
export const googleSignOut=async()=>(await load()).googleSignOut();
// A pending Google redirect is completed after first paint too; the sign-in buttons load Firebase immediately when tapped.
const idle=()=>new Promise<void>(r=>{const ric=(window as Window&{requestIdleCallback?:(f:()=>void,o?:{timeout:number})=>number}).requestIdleCallback;if(ric)ric(()=>r(),{timeout:1200});else window.setTimeout(r,250)});
export const completeRedirectSignIn=async()=>{await idle();return (await load()).completeRedirectSignIn()};
export const deleteAccount=async()=>(await load()).deleteCurrentAccount();
