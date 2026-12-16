import {useState,type FormEvent} from 'react';
import {LoaderCircle,ShieldCheck,Crown} from 'lucide-react';
import type {Studio} from '../useStudio';
import {errorMessage} from '../lib';
import {PLANS,fmtUsd,fmtNgn,cardStart,cardAuthorize,type PlanId,type PayCurrency,type CardInput,type CardStep} from '../billing';
import {Sheet} from '../components/ui';

type Stage='card'|'pin'|'otp'|'busy'|'done';
const EMPTY:CardInput={number:'',expiry_month:'',expiry_year:'',cvv:''};

/** Card, PIN and OTP entry for one plan. The server decides every step; the app only shows what it is told. */
export function CardCheckout({s,plan,currency,onClose}:{s:Studio;plan:PlanId;currency:PayCurrency;onClose:()=>void}){
 const [stage,setStage]=useState<Stage>('card');
 const [card,setCard]=useState<CardInput>(EMPTY);
 const [ref,setRef]=useState('');
 const [code,setCode]=useState('');
 const [err,setErr]=useState('');
 const [waiting,setWaiting]=useState('');
 const p=PLANS.find(x=>x.id===plan)!;
 const price=currency==='USD'?fmtUsd(p.usd):fmtNgn(p.usd,s.billing.rate);
 const user=s.user;

 const apply=(r:CardStep,reference:string)=>{
  setRef(reference);
  setCode('');
  switch(r.step){
   case 'pin': setStage('pin'); return;
   case 'otp': setStage('otp'); return;
   case 'redirect': setStage('busy'); setWaiting('Opening your bank’s page…'); return;
   case 'pending': setStage('busy'); setWaiting('Waiting for your bank to confirm…'); void s.billing.confirmPayment(60_000); return;
   case 'paid': setStage('done'); void s.billing.refresh(); s.notify('Payment received. Pro is active.'); return;
   case 'failed': setErr(r.message); setStage('card'); return;
  }
 };

 const submitCard=(e:FormEvent)=>{
  e.preventDefault();
  if(!user)return;
  setErr(''); setStage('busy'); setWaiting('Checking your card…');
  cardStart(user,plan,currency,card,s.billing.expiresAt)
   .then(({reference,result})=>{setCard(EMPTY);apply(result,reference)})
   .catch(x=>{setErr(errorMessage(x,'Could not start payment')); setStage('card')});
 };

 const submitCode=(type:'pin'|'otp')=>(e:FormEvent)=>{
  e.preventDefault();
  if(!user)return;
  setErr(''); setStage('busy'); setWaiting(type==='pin'?'Checking your PIN…':'Checking your code…');
  cardAuthorize(user,plan,s.billing.expiresAt,ref,type,code)
   .then(r=>apply(r,ref))
   .catch(x=>{setErr(errorMessage(x,'Could not confirm. Try again.')); setStage(type)});
 };

 const field=(k:keyof CardInput,label:string,props:Record<string,string|number>)=>(
  <label className="card-field"><span>{label}</span><input {...props} value={card[k]} onChange={e=>setCard({...card,[k]:e.target.value})}/></label>
 );

 return <Sheet title={`Pay for ${p.name}`} eyebrow="DFox Pro" subtitle={`${price} · ${p.period} access · one-time payment`} onClose={onClose}>
  {!user&&<p className="hint">Sign in with Google to pay.</p>}
  {stage==='card'&&<form className="card-form" onSubmit={submitCard}>
   {field('number','Card number',{inputMode:'numeric',autoComplete:'cc-number',placeholder:'0000 0000 0000 0000',maxLength:23,required:true})}
   <div className="row gap-8">
    {field('expiry_month','Month',{inputMode:'numeric',autoComplete:'cc-exp-month',placeholder:'MM',maxLength:2,required:true})}
    {field('expiry_year','Year',{inputMode:'numeric',autoComplete:'cc-exp-year',placeholder:'YYYY',maxLength:4,required:true})}
    {field('cvv','CVV',{inputMode:'numeric',autoComplete:'cc-csc',placeholder:'123',maxLength:4,required:true})}
   </div>
   {err&&<p className="hint" role="alert">{err}</p>}
   <button type="submit" className="btn primary full" disabled={!user}><Crown size={16}/> Pay {price}</button>
   <p className="hint"><ShieldCheck size={14}/> Your card is sent once over an encrypted connection and is never saved. Pro activates after the server confirms the payment.</p>
  </form>}
  {stage==='pin'&&<form className="card-form" onSubmit={submitCode('pin')}>
   <p>Enter your card PIN to continue.</p>
   <label className="card-field"><span>Card PIN</span><input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} required/></label>
   {err&&<p className="hint" role="alert">{err}</p>}
   <button type="submit" className="btn primary full">Confirm PIN</button>
  </form>}
  {stage==='otp'&&<form className="card-form" onSubmit={submitCode('otp')}>
   <p>Enter the one-time code your bank sent you.</p>
   <label className="card-field"><span>One-time code</span><input inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,''))} required/></label>
   {err&&<p className="hint" role="alert">{err}</p>}
   <button type="submit" className="btn primary full">Confirm code</button>
  </form>}
  {stage==='busy'&&<section className="pro-pending" role="status" aria-live="polite"><b><LoaderCircle size={15} className="processing-spin"/> {waiting}</b></section>}
  {stage==='done'&&<section className="pro-active"><b><Crown size={16}/> Pro is active</b><p>Thanks. Your plan is now unlocked.</p><button type="button" className="btn primary full" onClick={onClose}>Done</button></section>}
 </Sheet>;
}
