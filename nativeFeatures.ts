/**
 * Native-feeling behaviour: Android hardware back button (and browser back in the PWA), left-edge swipe to go back
 * or open the menu, swipe-left to close the menu, status bar styling. Everything degrades silently on the web.
 */
import {useEffect,useRef} from 'react';
import {Capacitor} from '@capacitor/core';
import type {Studio} from './useStudio';
import {haptic} from './haptics';

const EDGE_PX=24,MIN_SWIPE=70,MAX_MS=650,EXIT_WINDOW_MS=2000;

/** Closes the top-most thing. Returns false when the app is at its root (library with nothing open). */
export function handleBack(s:Studio):boolean{
 if(s.exportJob){s.cancelExport();return true}
 if(s.modal){s.setModal(null);return true}
 if(s.showSearch){s.setShowSearch(false);return true}
 if(s.menu){s.setMenu(false);return true}
 if(s.showEffects){s.setShowEffects(false);return true}
 if(s.showChoir){s.setShowChoir(false);return true}
 if(s.showTuneSettings){s.setShowTuneSettings(false);return true}
 switch(s.screen){
  case 'fx':case 'preview':s.setScreen('studio');return true;
  case 'pro':s.setScreen('settings');return true;
  case 'presets':s.setScreen(s.project?'studio':'library');return true;
  case 'beats':case 'settings':case 'help':case 'project-settings':s.setScreen('library');return true;
  case 'studio':s.goLibrary();return true;
  default:return false;
 }
}

export function useNativeFeatures(s:Studio){
 const ref=useRef(s);ref.current=s;
 const lastRootBack=useRef(0);

 // Status bar: light icons on the dark UI, no overlay (Android app only).
 useEffect(()=>{
  if(!Capacitor.isNativePlatform())return;
  void import('@capacitor/status-bar').then(({StatusBar,Style})=>{
   void StatusBar.setStyle({style:Style.Dark}).catch(()=>{});
   void StatusBar.setOverlaysWebView({overlay:false}).catch(()=>{});
   void StatusBar.setBackgroundColor({color:'#000000'}).catch(()=>{});
  }).catch(()=>{});
 },[]);

 // Back button. Root screen: press twice within 2 s to leave.
 useEffect(()=>{
  const root=()=>{
   const now=Date.now();
   if(now-lastRootBack.current<EXIT_WINDOW_MS)return true;
   lastRootBack.current=now;ref.current.notify('Press back again to exit');haptic.tap();return false;
  };
  if(Capacitor.isNativePlatform()){
   let remove:(()=>void)|undefined,gone=false;
   void import('@capacitor/app').then(({App})=>App.addListener('backButton',()=>{
    if(handleBack(ref.current)){haptic.tap();return}
    if(root())void App.exitApp();
   })).then(h=>{if(gone)void h.remove();else remove=()=>{void h.remove()}}).catch(()=>{});
   return()=>{gone=true;remove?.()};
  }
  // Browser / installed PWA: keep one history entry so the back gesture is handled in-app first.
  history.pushState({dfox:1},'');
  const onPop=()=>{
   if(handleBack(ref.current)){history.pushState({dfox:1},'');return}
   if(root()){history.back();return}
   history.pushState({dfox:1},'');
  };
  window.addEventListener('popstate',onPop);
  return()=>window.removeEventListener('popstate',onPop);
 },[]);

 // Swipes: from the left edge → back (or open the menu on the library); swipe left on the open menu → close.
 useEffect(()=>{
  let x0=0,y0=0,t0=0,edge=false,inMenu=false,live=false;
  const skip=(el:EventTarget|null)=>el instanceof Element&&!!el.closest('input[type="range"],textarea,[data-no-gesture]');
  const start=(e:TouchEvent)=>{
   if(e.touches.length!==1||skip(e.target)){live=false;return}
   const t=e.touches[0];x0=t.clientX;y0=t.clientY;t0=Date.now();live=true;
   edge=x0<=EDGE_PX;inMenu=e.target instanceof Element&&!!e.target.closest('.side-menu,.menu-backdrop');
  };
  const end=(e:TouchEvent)=>{
   if(!live)return;live=false;
   const t=e.changedTouches[0],dx=t.clientX-x0,dy=t.clientY-y0;
   if(Date.now()-t0>MAX_MS||Math.abs(dy)>Math.abs(dx)*0.6)return;
   const cur=ref.current;
   if(cur.menu){if(inMenu&&dx<=-MIN_SWIPE){cur.setMenu(false);haptic.tap()}return}
   if(cur.modal||cur.showSearch||!edge||dx<MIN_SWIPE)return;
   if(cur.screen==='library'){cur.setMenu(true);haptic.tap();return}
   // never leave the studio by accident while a take is being recorded or the transport is running
   if(cur.screen==='studio'&&(cur.recording||cur.playing)){haptic.warning();cur.notify('Stop playback before leaving the studio');return}
   if(handleBack(cur))haptic.tap();
  };
  document.addEventListener('touchstart',start,{passive:true});
  document.addEventListener('touchend',end,{passive:true});
  document.addEventListener('touchcancel',()=>{live=false},{passive:true});
  return()=>{document.removeEventListener('touchstart',start);document.removeEventListener('touchend',end)};
 },[]);
}
