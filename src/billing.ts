import {useCallback,useEffect,useRef,useState} from 'react';
import type {DfoxUser} from './firebase';

/** Pricing is defined in USD; every price is shown with its naira equivalent. */
export type PlanId='daily'|'weekly'|'monthly'|'yearly';
export type Plan={id:PlanId;name:string;usd:number;days:number;period:string;popular?:boolean};
export const PLANS:Plan[]=[
 {id:'daily',name:'Daily',usd:0.5,days:1,period:'24 hours'},
 {id:'weekly',name:'Weekly',usd:1,days:7,period:'7 days'},
 {id:'monthly',name:'Monthly',usd:3,days:30,period:'30 days',popular:true},
 {id:'yearly',name:'Yearly',usd:34,days:365,period:'365 days'},
];
/** Fallback rate. The server's rate (from /api/billing/status) overrides it, so the amount shown is the amount charged. */
export const DEFAULT_USD_NGN=Number(import.meta.env.VITE_USD_NGN_RATE)||1500;

export const fmtUsd=(n:number)=>n<1?`$${n.toFixed(2)}`:`$${Number.isInteger(n)?n:n.toFixed(2)}`;
export const fmtNgn=(usd:number,rate:number)=>`₦${Math.round(usd*rate).toLocaleString('en-NG')}`;
export const priceLine=(p:Plan,rate:number)=>`${fmtUsd(p.usd)} (≈ ${fmtNgn(p.usd,rate)})`;
export const priceSummary=(rate:number)=>PLANS.map(p=>`${fmtUsd(p.usd)} / ${p.id==='daily'?'day':p.id==='weekly'?'week':p.id==='monthly'?'month':'year'} (≈ ${fmtNgn(p.usd,rate)})`).join(' · ');

export type Entitlement={plan:PlanId;expiresAt:number};
type StatusReply={active?:boolean;plan?:string;expiresAt?:number;serverTime?:number;usdNgnRate?:number};
type Cache={ent:Entitlement|null;offset:number;highWater:number;rate:number};

const cacheKey=(uid:string)=>`dfox.pro.${uid}`;
const MAX_TIMEOUT=2_147_000_000;
const isPlan=(x:unknown):x is PlanId=>x==='daily'||x==='weekly'||x==='monthly'||x==='yearly';
function readCache(uid:string):Cache|null{try{const raw=localStorage.getItem(cacheKey(uid));if(!raw)return null;const c=JSON.parse(raw) as Partial<Cache>;
 const e=c.ent;const ent=e&&isPlan(e.plan)&&Number.isFinite(e.expiresAt)?{plan:e.plan,expiresAt:e.expiresAt}:null;
 return{ent,offset:Number.isFinite(c.offset)?Number(c.offset):0,highWater:Number.isFinite(c.highWater)?Number(c.highWater):0,rate:Number(c.rate)>0?Number(c.rate):DEFAULT_USD_NGN}}catch{return null}}
function writeCache(uid:string,c:Cache){try{localStorage.setItem(cacheKey(uid),JSON.stringify(c))}catch{/* storage unavailable: server remains the source of truth */}}

export function remainingLabel(ms:number){
 if(ms<=0)return 'expired';const m=Math.floor(ms/60000),h=Math.floor(m/60),d=Math.floor(h/24);
 return d>=2?`${d} days left`:h>=1?`${h}h ${m%60}m left`:`${Math.max(1,m)} min left`;
}

/**
 * Pro entitlement.
 * - The server (/api/billing/status, Firebase ID token) is the only thing that can grant Pro.
 * - Access is time-boxed: it is checked against a server-corrected clock, with a rollback guard
 *   (the highest time ever seen is remembered), and locks itself at expiry without a reload.
 * - Offline, a cached grant is honoured only until its expiry date.
 * - Exports call verifyPro(), which re-checks with the server before every export.
 */
export function useBilling(user:DfoxUser|null,onChange:(msg:string)=>void){
 const [ent,setEnt]=useState<Entitlement|null>(null);
 const [rate,setRate]=useState(DEFAULT_USD_NGN);
 const [tick,setTick]=useState(0);
 const offset=useRef(0),high=useRef(0),uidRef=useRef<string|null>(null),notify=useRef(onChange),wasPro=useRef(false);
 notify.current=onChange;

 const now=()=>{const t=Date.now()+offset.current;if(t<high.current-60_000)return high.current;if(t>high.current)high.current=t;return t};
 const active=!!ent&&ent.expiresAt>now();
 const msLeft=ent?Math.max(0,ent.expiresAt-now()):0;
 void tick;

 const persist=(uid:string,e:Entitlement|null,r:number)=>writeCache(uid,{ent:e,offset:offset.current,highWater:high.current,rate:r});

 const refresh=useCallback(async():Promise<boolean>=>{
  const u=user;if(!u)return false;
  try{
   const token=await u.getIdToken();
   const res=await fetch('/api/billing/status',{headers:{Authorization:`Bearer ${token}`},cache:'no-store'});
   if(!res.ok)throw new Error(`status ${res.status}`);
   const d=await res.json() as StatusReply;
   if(Number.isFinite(d.serverTime))offset.current=Number(d.serverTime)-Date.now();
   const r=Number(d.usdNgnRate)>0?Number(d.usdNgnRate):rate;setRate(r);
   const next=d.active&&isPlan(d.plan)&&Number.isFinite(d.expiresAt)&&Number(d.expiresAt)>Date.now()+offset.current?{plan:d.plan,expiresAt:Number(d.expiresAt)}:null;
   setEnt(next);persist(u.uid,next,r);return !!next;
  }catch{
   // Offline / server unreachable: fall back to the cached grant, but only inside its paid period.
   const c=readCache(u.uid);return !!c?.ent&&c.ent.expiresAt>now();
  }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user,rate]);

 // Load cache instantly, then verify with the server; re-verify when the app returns to the foreground.
 useEffect(()=>{
  if(!user){uidRef.current=null;setEnt(null);return}
  uidRef.current=user.uid;
  const c=readCache(user.uid);
  if(c){offset.current=c.offset;high.current=c.highWater;setRate(c.rate);setEnt(c.ent&&c.ent.expiresAt>now()?c.ent:null)}
  void refresh();
  const onVis=()=>{if(document.visibilityState==='visible')void refresh()};
  document.addEventListener('visibilitychange',onVis);window.addEventListener('focus',onVis);
  return()=>{document.removeEventListener('visibilitychange',onVis);window.removeEventListener('focus',onVis)};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user?.uid]);

 // Lock exactly when the billing period ends.
 useEffect(()=>{
  if(!ent)return;
  const wait=Math.min(MAX_TIMEOUT,Math.max(0,ent.expiresAt-now())+250);
  const id=window.setTimeout(()=>{if(now()>=ent.expiresAt){setEnt(null);if(uidRef.current)persist(uidRef.current,null,rate);}setTick(t=>t+1)},wait);
  return()=>window.clearTimeout(id);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[ent]);

 // Minute tick keeps the countdown label fresh.
 useEffect(()=>{if(!ent)return;const id=window.setInterval(()=>setTick(t=>t+1),60_000);return()=>window.clearInterval(id)},[ent]);

 useEffect(()=>{
  if(wasPro.current&&!active)notify.current('Your Pro period has ended. Premium exports are locked — renew to continue.');
  wasPro.current=active;
 },[active]);

 /** Authoritative check used before exports. */
 const verifyPro=useCallback(async()=>{const ok=await refresh();return ok},[refresh]);

 return{isPro:active,plan:active?ent!.plan:null,expiresAt:active?ent!.expiresAt:0,msLeft,rate,refresh,verifyPro};
}
