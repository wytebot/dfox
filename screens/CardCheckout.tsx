import {useState,type FormEvent,type ChangeEvent} from 'react';
import {LoaderCircle,ShieldCheck,Crown,CreditCard,Lock,KeyRound,Smartphone,CheckCircle2} from 'lucide-react';
import type {Studio} from '../useStudio';
import {errorMessage} from '../lib';
import {PLANS,fmtUsd,fmtNgn,cardStart,cardAuthorize,type PlanId,type PayCurrency,type CardInput,type CardStep} from '../billing';
import {Sheet} from '../components/ui';

type Stage='card'|'pin'|'otp'|'busy'|'done';
const EMPTY:CardInput={number:'',expiry_month:'',expiry_year:'',cvv:''};
const groupCard=(v:string)=>v.replace(/\D/g,'').slice(0,19).replace(/(\d{4})(?=\d)/g,'$1 ');
const digitsOnly=(v:string,max:number)=>v.replace(/\D/g,'').slice(0,max);

/** Secure, responsive card checkout. Payment state and authorization remain server-driven. */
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
  setRef(reference);setCode('');
  switch(r.step){
   case 'pin':setStage('pin');return;
   case 'otp':setStage('otp');return;
   case 'redirect':setStage('busy');setWaiting('Opening your bank’s page…');return;
   case 'pending':setStage('busy');setWaiting('Waiting for your bank to confirm…');void s.billing.confirmPayment(60_000);return;
   case 'paid':setStage('done');void s.billing.refresh();s.notify('Payment received. Pro is active.');return;
   case 'failed':setErr(r.message);setStage('card');return;
  }
 };
 const submitCard=(e:FormEvent)=>{
  e.preventDefault();if(!user)return;
  setErr('');setStage('busy');setWaiting('Checking your card…');
  cardStart(user,plan,currency,card,s.billing.expiresAt)
   .then(({reference,result})=>{setCard(EMPTY);apply(result,reference)})
   .catch(x=>{setErr(errorMessage(x,'Could not start payment'));setStage('card')});
 };
 const submitCode=(type:'pin'|'otp')=>(e:FormEvent)=>{
  e.preventDefault();if(!user)return;
  setErr('');setStage('busy');setWaiting(type==='pin'?'Checking your PIN…':'Checking your code…');
  cardAuthorize(user,plan,s.billing.expiresAt,ref,type,code)
   .then(r=>apply(r,ref))
   .catch(x=>{setErr(errorMessage(x,'Could not confirm. Try again.'));setStage(type)});
 };
 const setField=(k:keyof CardInput)=>(e:ChangeEvent<HTMLInputElement>)=>{
  const v=k==='number'?groupCard(e.target.value):k==='expiry_year'?digitsOnly(e.target.value,4):k==='cvv'?digitsOnly(e.target.value,4):digitsOnly(e.target.value,2);
  setCard({...card,[k]:v});
 };
 const field=(k:keyof CardInput,label:string,icon?:boolean)=>(
  <label className={`cc-field${k==='number'?' cc-span':''}`} key={k}>
   <span className="cc-label">{label}</span>
   <span className="cc-input-wrap"><input value={card[k]} onChange={setField(k)} required {...inputProps(k)}/>{icon&&<CreditCard size={18} className="cc-field-icon" aria-hidden="true"/>}</span>
  </label>
 );
 const inputProps=(k:keyof CardInput)=>{
  switch(k){
   case 'number':return{inputMode:'numeric' as const,autoComplete:'cc-number',placeholder:'0000  0000  0000  0000',maxLength:23,'aria-label':'Card number'};
   case 'expiry_month':return{inputMode:'numeric' as const,autoComplete:'cc-exp-month',placeholder:'MM',maxLength:2,'aria-label':'Expiry month'};
   case 'expiry_year':return{inputMode:'numeric' as const,autoComplete:'cc-exp-year',placeholder:'YYYY',maxLength:4,'aria-label':'Expiry year'};
   case 'cvv':return{inputMode:'numeric' as const,autoComplete:'cc-csc',placeholder:'CVC',maxLength:4,'aria-label':'Security code'};
  }
 };
 const errorBox=()=>err?<p className="cc-error" role="alert">{err}</p>:null;
 const steps=(current:'pin'|'otp')=>{
  const list=[{id:'card',label:'Card'},{id:'pin',label:'PIN'},{id:'otp',label:'Verify'}] as const;
  const at=list.findIndex(x=>x.id===current);
  return <ol className="cc-steps" aria-label="Payment steps">{list.map((x,i)=><li key={x.id} className={i<at?'done':i===at?'current':''}><span>{i<at?'✓':i+1}</span>{x.label}</li>)}</ol>;
 };
 return <Sheet title="Complete your payment" eyebrow="DFox Pro · Secure checkout" onClose={onClose}>
  <div className="cc">
   {!user&&<p className="cc-error" role="alert">Sign in with Google to pay.</p>}
   {stage==='card'&&<>
    <section className="cc-summary">
     <div><span className="cc-kicker">{p.name} plan</span><b>{price}</b><small>{p.period} access <i/> One-time payment</small></div>
     <span className="cc-lock"><Lock size={18}/></span>
    </section>
    <div className="cc-section-title"><span>Payment details</span><span className="cc-card-brands">CARD PAYMENT</span></div>
    <form className="cc-form" onSubmit={submitCard} autoComplete="on">
     {field('number','Card number',true)}
     <div className="cc-grid-2">{field('expiry_month','Expiry month')}{field('expiry_year','Expiry year')}</div>
     <div className="cc-grid-2">{field('cvv','Security code')}<div className="cc-cvv-hint"><ShieldCheck size={15}/><small>3–4 digits on your card</small></div></div>
     {errorBox()}
     <button type="submit" className="btn primary full cc-pay" disabled={!user}><Crown size={17}/> Pay {price}</button>
    </form>
    <footer className="cc-trust"><ShieldCheck size={16}/><span><b>Secure payment</b><small>Your card details are encrypted in transit and are not stored by DFox. Payment is processed securely by Flutterwave.</small></span></footer>
   </>}
   {stage==='pin'&&<form className="cc-form cc-centered" onSubmit={submitCode('pin')}>
    {steps('pin')}<span className="cc-hero-icon"><KeyRound size={22}/></span><h3>Enter your card PIN</h3><p className="cc-sub">Your bank requires your 4-digit card PIN to approve this payment.</p>
    <input className="cc-code" type="password" inputMode="numeric" autoComplete="off" maxLength={4} aria-label="Card PIN" value={code} onChange={e=>setCode(digitsOnly(e.target.value,4))} required/>
    {errorBox()}<button type="submit" className="btn primary full cc-pay" disabled={code.length!==4}>Confirm PIN</button>
   </form>}
   {stage==='otp'&&<form className="cc-form cc-centered" onSubmit={submitCode('otp')}>
    {steps('otp')}<span className="cc-hero-icon"><Smartphone size={22}/></span><h3>Verify your payment</h3><p className="cc-sub">Enter the one-time code sent by your bank to finish this payment.</p>
    <input className="cc-code" inputMode="numeric" autoComplete="one-time-code" maxLength={8} aria-label="One-time code" value={code} onChange={e=>setCode(digitsOnly(e.target.value,8))} required/>
    {errorBox()}<button type="submit" className="btn primary full cc-pay" disabled={code.length<4}>Confirm code</button>
   </form>}
   {stage==='busy'&&<section className="cc-centered cc-busy" role="status" aria-live="polite"><LoaderCircle size={32} className="processing-spin"/><h3>{waiting}</h3><p className="cc-sub">This usually takes a few seconds. Keep this screen open.</p></section>}
   {stage==='done'&&<section className="cc-centered cc-done"><span className="cc-hero-icon cc-ok"><CheckCircle2 size={26}/></span><h3>Payment received</h3><p className="cc-sub">Pro is now active on your account. Thanks for supporting DFox.</p><button type="button" className="btn primary full cc-pay" onClick={onClose}>Done</button></section>}
  </div>
 </Sheet>;
}
