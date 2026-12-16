import {useCallback,useEffect,useRef,useState} from 'react';
import type {DfoxUser} from './authLazy';

/** Pricing is defined in USD; every price is shown with its naira equivalent. */
export type PlanId='daily'|'weekly'|'monthly'|'yearly';
/** Which card currency the payer chooses. The server prices the plan in it; the hosted page takes dollar and naira cards. */
export type PayCurrency='USD'|'NGN';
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

/** A checkout that was opened but not yet confirmed by the server. Only used to decide when to poll; it never grants Pro. */
export type PendingPay={plan:PlanId;at:number;prevExpiresAt:number;ref?:string};
const pendingKey=(uid:string)=>`dfox.pending-pay.${uid}`;
/** Polling for a payment stops mattering after this long (the payer has long since left or abandoned it). */
const PENDING_TTL=30*60_000;
function readPending(uid:string):PendingPay|null{try{const raw=localStorage.getItem(pendingKey(uid));if(!raw)return null;const p=JSON.parse(raw) as Partial<PendingPay>;
 if(!isPlan(p.plan)||!Number.isFinite(p.at)||Date.now()-Number(p.at)>PENDING_TTL||Number(p.at)>Date.now()+60_000){localStorage.removeItem(pendingKey(uid));return null}
 return{plan:p.plan,at:Number(p.at),prevExpiresAt:Number.isFinite(p.prevExpiresAt)?Number(p.prevExpiresAt):0,ref:typeof p.ref==='string'?p.ref:undefined}}catch{return null}}
function writePending(uid:string,p:PendingPay|null){try{if(p)localStorage.setItem(pendingKey(uid),JSON.stringify(p));else localStorage.removeItem(pendingKey(uid))}catch{/* storage unavailable: the server still grants Pro, the app just checks on focus instead */}}

const FETCH_MS=12_000;
// Card startup performs several sequential Flutterwave v4 calls. Give that route
// most of the serverless function's 30s budget instead of aborting it at 12s.
const sleep=(ms:number)=>new Promise<void>(r=>window.setTimeout(r,ms));
/** Authenticated call to our billing server: hard timeout, and one retry with a freshly minted ID token if the first one was rejected. */
async function billingFetch(user:DfoxUser,path:string,init:RequestInit={},timeoutMs=FETCH_MS):Promise<Response>{
 const ctl=new AbortController(),timer=window.setTimeout(()=>ctl.abort(),timeoutMs);
 try{
  const send=async(force:boolean)=>fetch(path,{...init,headers:{...(init.headers as Record<string,string>|undefined),Authorization:`Bearer ${await user.getIdToken(force)}`},signal:ctl.signal,cache:'no-store'});
  const res=await send(false);
  return res.status===401?await send(true):res;
 }finally{window.clearTimeout(timer)}
}
/** Only https links (or http on localhost for development) may be opened as a checkout page. */
export function safeCheckoutUrl(raw:string):string|null{
 try{const u=new URL(raw,window.location.origin);
  if(u.protocol==='https:'||(u.protocol==='http:'&&(u.hostname==='localhost'||u.hostname==='127.0.0.1')))return u.href;
 }catch{/* not a URL */}
 return null;
}
let checkoutBusy=false;
/**
 * Starts a one-time payment: the server creates the Flutterwave hosted checkout for the plan (the amount is decided server-side, never by the client)
 * and returns the page to pay on. The pending order is remembered so Pro can be confirmed the moment the payer comes back.
 */
export async function beginCheckout(user:DfoxUser,plan:PlanId,prevExpiresAt=0,currency:PayCurrency='NGN'):Promise<void>{
 if(checkoutBusy)throw new Error('A checkout is already opening. Please wait a moment.');
 if(!PLANS.some(p=>p.id===plan))throw new Error('Choose a plan to continue.');
 checkoutBusy=true;
 try{
  let res:Response;
  try{res=await billingFetch(user,'/api/billing/checkout',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan,currency})})}
  catch(e){throw new Error((e as Error)?.name==='AbortError'?'Checkout timed out. Check your connection and try again.':'Could not reach the billing server. Check your connection and try again.')}
  const data=await res.json().catch(()=>({})) as {checkoutUrl?:unknown;message?:unknown;txRef?:unknown;tx_ref?:unknown;reference?:unknown};
  if(!res.ok||typeof data.checkoutUrl!=='string'){
   const msg=typeof data.message==='string'&&data.message.trim()?data.message.trim().slice(0,200):res.status===404?'Billing is not set up on the server yet.':res.status===401?'Please sign in again to continue.':res.status===429?'Too many attempts. Please wait a minute and try again.':'Could not start checkout. Please try again.';
   throw new Error(msg);
  }
  const url=safeCheckoutUrl(data.checkoutUrl);
  if(!url)throw new Error('The billing server returned an invalid checkout link.');
  const ref=[data.txRef,data.tx_ref,data.reference].find((x):x is string=>typeof x==='string'&&x.length>0&&x.length<120);
  writePending(user.uid,{plan,at:Date.now(),prevExpiresAt,ref});
  window.location.assign(url);
 }finally{checkoutBusy=false}
}
/** Card details as typed by the payer. They go to the server once and are not kept in the app. */
export type CardInput={number:string;expiry_month:string;expiry_year:string;cvv:string};
/** What the server says to do next. */
export type CardStep=
 |{step:'pin'}|{step:'otp'}|{step:'redirect';url:string}|{step:'pending'}
 |{step:'paid';expiresAt:number|null}|{step:'failed';message:string};

async function cardPost(user:DfoxUser,path:string,body:unknown):Promise<Record<string,unknown>>{
 let res:Response;
 try{
  // Keep this below vercel.json's 30s maxDuration while allowing the
  // customer lookup + payment-method + charge sequence to finish.
  res=await billingFetch(user,path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)},26_000)
 }
 catch(e){throw new Error((e as Error)?.name==='AbortError'?'The payment server did not respond in time. Check your connection and payment status before trying again.':'Could not reach the billing server. Check your connection and try again.')}
 const data=await res.json().catch(()=>({})) as Record<string,unknown>;
 if(!res.ok){
  const m=typeof data.message==='string'&&data.message.trim()?data.message.trim().slice(0,200):res.status===401?'Please sign in again to continue.':res.status===429?'Too many attempts. Please wait a minute and try again.':'Could not process the payment. Please try again.';
  throw new Error(m);
 }
 return data;
}

/** Turns a server step into the next screen. Pending or waiting states remember the order so Pro is confirmed when it lands. */
function applyStep(user:DfoxUser,plan:PlanId,prevExpiresAt:number,reference:string,data:Record<string,unknown>):CardStep{
 const st=String(data.step||'');
 if(st==='paid'){writePending(user.uid,null);return{step:'paid',expiresAt:typeof data.expiresAt==='number'?data.expiresAt:null}}
 if(st==='failed'){writePending(user.uid,null);return{step:'failed',message:typeof data.message==='string'?data.message:'The payment did not go through.'}}
 writePending(user.uid,{plan,at:Date.now(),prevExpiresAt,ref:reference});
 if(st==='redirect'&&typeof data.url==='string'){
  const url=safeCheckoutUrl(data.url);
  if(!url)throw new Error('The bank page link was not valid.');
  window.location.assign(url);
  return{step:'redirect',url};
 }
 if(st==='pin')return{step:'pin'};
 if(st==='otp')return{step:'otp'};
 return{step:'pending'};
}

/** Starts a card payment: sends the card once, then returns the next step (PIN, OTP, bank page, or the result). */
export async function cardStart(user:DfoxUser,plan:PlanId,currency:PayCurrency,card:CardInput,prevExpiresAt=0):Promise<{reference:string;result:CardStep}>{
 if(!PLANS.some(p=>p.id===plan))throw new Error('Choose a plan to continue.');
 const data=await cardPost(user,'/api/billing/card/start',{plan,currency,card});
 const reference=String(data.reference||'');
 return{reference,result:applyStep(user,plan,prevExpiresAt,reference,data)};
}

/** Sends the PIN or OTP the payer typed, and returns the next step. */
export async function cardAuthorize(user:DfoxUser,plan:PlanId,prevExpiresAt:number,reference:string,type:'pin'|'otp',value:string):Promise<CardStep>{
 const data=await cardPost(user,'/api/billing/card/authorize',{reference,type,value});
 return applyStep(user,plan,prevExpiresAt,reference,data);
}

/** Result of returning from the payment page, read from the redirect URL. The URL is only a hint to start checking: the server decides. */
function readPaymentReturn():'failed'|'return'|null{
 try{
  const q=new URLSearchParams(window.location.search),keys=['status','payment','tx_ref','transaction_id','charge_id','billing'];
  if(!keys.some(k=>q.has(k)))return null;
  const st=(q.get('status')||q.get('payment')||'').toLowerCase();
  const failed=['cancelled','canceled','failed','declined','error'].includes(st);
  const ours=q.has('tx_ref')||q.has('transaction_id')||q.has('charge_id')||q.get('billing')==='return'||q.has('payment');
  if(!ours&&!failed)return null;
  keys.forEach(k=>q.delete(k));
  const rest=q.toString();window.history.replaceState(null,'',window.location.pathname+(rest?`?${rest}`:'')+window.location.hash);
  return failed?'failed':'return';
 }catch{return null}
}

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
 const [pending,setPending]=useState<PendingPay|null>(null);
 const [checking,setChecking]=useState(false);
 const inflight=useRef<Promise<boolean>|null>(null),serverEnt=useRef<Entitlement|null>(null),serverOk=useRef(false),waiting=useRef(false),confirmRef=useRef<(ms?:number)=>Promise<boolean>>(async()=>false);
 notify.current=onChange;

 const now=()=>{const t=Date.now()+offset.current;if(t<high.current-60_000)return high.current;if(t>high.current)high.current=t;return t};
 const active=!!ent&&ent.expiresAt>now();
 const msLeft=ent?Math.max(0,ent.expiresAt-now()):0;
 void tick;

 const persist=(uid:string,e:Entitlement|null,r:number)=>writeCache(uid,{ent:e,offset:offset.current,highWater:high.current,rate:r});

 const doRefresh=useCallback(async():Promise<boolean>=>{
  const u=user;if(!u)return false;
  const attempt=async()=>{
   const res=await billingFetch(u,'/api/billing/status');
   // A definite "no" (signed in but no entitlement) is an answer; only server trouble falls through to the cache.
   if(res.status>=500||res.status===429)throw new Error(`status ${res.status}`);
   if(!res.ok)return null;
   return await res.json() as StatusReply;
  };
  try{
   let d:StatusReply|null;
   try{d=await attempt()}catch{await sleep(700);d=await attempt()}
   if(!d)throw new Error('status rejected');
   if(Number.isFinite(d.serverTime))offset.current=Number(d.serverTime)-Date.now();
   const r=Number(d.usdNgnRate)>0?Number(d.usdNgnRate):rate;setRate(r);
   const next=d.active&&isPlan(d.plan)&&Number.isFinite(d.expiresAt)&&Number(d.expiresAt)>Date.now()+offset.current?{plan:d.plan,expiresAt:Number(d.expiresAt)}:null;
   serverEnt.current=next;serverOk.current=true;setEnt(next);persist(u.uid,next,r);return !!next;
  }catch{
   serverOk.current=false;serverEnt.current=null;
   // Offline / server unreachable: the cached grant only keeps the screen showing Pro. It never unlocks exports (see verifyPro).
   const c=readCache(u.uid);return !!c?.ent&&c.ent.expiresAt>now();
  }
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user,rate]);
 /** One status call at a time: focus, visibility, polling and export checks share the same request. */
 const refresh=useCallback(():Promise<boolean>=>{
  if(inflight.current)return inflight.current;
  const p=doRefresh().finally(()=>{inflight.current=null});inflight.current=p;return p;
 },[doRefresh]);

 /**
  * After a payment: asks the server until it has verified the charge and extended Pro (the webhook can lag the redirect by a few seconds).
  * Success needs the SERVER to report an expiry later than before the purchase, so a cached or stale answer can never count.
  */
 confirmRef.current=async(maxMs=120_000)=>{
  const u=user;if(!u||waiting.current)return false;
  const p=readPending(u.uid);if(!p){setPending(null);return false}
  waiting.current=true;setPending(p);setChecking(true);
  const end=Date.now()+maxMs;let delay=1500;
  try{
   for(;;){
    await refresh();
    const e=serverEnt.current;
    if(e&&e.expiresAt>now()&&e.expiresAt>p.prevExpiresAt){
     writePending(u.uid,null);setPending(null);
     notify.current(`Payment confirmed. Pro is unlocked · ${remainingLabel(e.expiresAt-now())}`);return true;
    }
    if(Date.now()+delay>end)break;
    await sleep(delay);delay=Math.min(8000,Math.round(delay*1.5));
    if(!readPending(u.uid)){setPending(null);return false}
   }
   if(maxMs>=60_000)notify.current('Still confirming your payment. Pro unlocks by itself once it is verified, so you can keep working.');
   return false;
  }finally{waiting.current=false;setChecking(false)}
 };
 const confirmPayment=useCallback((ms?:number)=>confirmRef.current(ms),[]);
 /** "I didn't complete a payment": stops waiting for it. */
 const dismissPending=useCallback(()=>{if(uidRef.current)writePending(uidRef.current,null);setPending(null)},[]);
 /** Opens the payment page for a plan. Extending while Pro is active stacks on the current expiry. */
 const checkout=useCallback(async(plan:PlanId,currency:PayCurrency='USD')=>{
  if(!user)throw new Error('Sign in with Google to continue to payment.');
  await beginCheckout(user,plan,serverEnt.current?.expiresAt??ent?.expiresAt??0,currency);
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[user,ent]);

 // Load cache instantly, then verify with the server; re-verify when the app returns to the foreground.
 useEffect(()=>{
  if(!user){uidRef.current=null;setEnt(null);return}
  uidRef.current=user.uid;
  const c=readCache(user.uid);
  if(c){offset.current=c.offset;high.current=c.highWater;setRate(c.rate);setEnt(c.ent&&c.ent.expiresAt>now()?c.ent:null)}
  const back=readPaymentReturn(),p=readPending(user.uid);
  if(back==='failed'&&p){writePending(user.uid,null);setPending(null);notify.current('Payment was not completed. You can try again whenever you are ready.')}
  else setPending(p);
  void refresh().then(()=>{if(readPending(user.uid))void confirmRef.current(back==='return'?120_000:30_000)});
  const onVis=()=>{if(document.visibilityState!=='visible')return;if(readPending(user.uid))void confirmRef.current(20_000);else void refresh()};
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

 /** Authoritative check used before exports: the server must answer now and report an unexpired grant. A cached grant is never enough. */
 const verifyPro=useCallback(async()=>{await refresh();const e=serverEnt.current;return serverOk.current&&!!e&&e.expiresAt>now()},[refresh]);

 return{isPro:active,plan:active?ent!.plan:null,expiresAt:active?ent!.expiresAt:0,msLeft,rate,refresh,verifyPro,pending,checking,confirmPayment,dismissPending,checkout};
}
