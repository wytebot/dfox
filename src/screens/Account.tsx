import {useState} from 'react';
import {AudioWaveform,Chrome,Crown,ShieldCheck,ArrowLeft,Download,SlidersHorizontal} from 'lucide-react';
import type {Studio} from '../useStudio';
export function SignIn({s}:{s:Studio}){
 return <main className="account-page welcome-page"><div className="welcome-instrument" aria-hidden="true"/><div className="welcome-glow" aria-hidden="true"/><div className="account-card welcome-card"><div className="brand-mark"><AudioWaveform/></div><span className="eyebrow">DFOX MUSIC STUDIO</span><h1>Your sound.<br/><em>Your studio.</em></h1><p>Record vocals, shape your sound, build harmonies, and finish your mix — all in one creative space.</p><div className="welcome-points"><span><AudioWaveform size={15}/> Studio-grade tools</span><span><ShieldCheck size={15}/> Projects saved on device</span></div><button className="btn primary lg full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={18}/>{s.authBusy?'Connecting…':'Continue with Google'}</button><small>Google is the only supported sign-in provider.</small></div><span className="welcome-foot">MAKE SOMETHING YOU LOVE</span></main>;
}
export function Preview({s}:{s:Studio}){
 return <main className="page preview-page"><header className="topbar"><button className="btn subtle sm" onClick={()=>s.setScreen('studio')}><ArrowLeft size={16}/> Back to studio</button><b className="bar-title">Final preview</b><span/></header>
 <section className="page-title col"><span className="eyebrow">REVIEW YOUR MIX</span><h1>{s.project?.name||'Untitled mix'}</h1><p>Listen to the rendered mix before saving it to your device.</p></section>
 {s.previewUrl&&<div className="preview-art"><AudioWaveform size={54}/><b>{s.project?.name||'DFox mix'}</b><audio controls preload="metadata" src={s.previewUrl}/></div>}
 {s.premiumUsage.length>0&&<section className="premium-usage"><b><Crown size={17}/> Pro processing used</b><p>Listen to this preview, but export requires Pro.</p>{s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>)}</section>}
 <div className="preview-actions"><button className="btn subtle lg" onClick={()=>s.setScreen('studio')}><SlidersHorizontal size={17}/> Edit in studio</button><button className="btn primary lg" onClick={s.exportMix}><Download size={17}/> Save WAV</button></div>
 {s.premiumUsage.length>0&&!s.isPro&&<button className="btn glass full" onClick={()=>s.setScreen('pro')}><Crown size={16}/> Unlock Pro to export</button>}
 </main>;
}
export function Pro({s}:{s:Studio}){
 const [busy,setBusy]=useState(false);
 const plans=[{name:'Weekly',price:'$1',period:'7 days'},{name:'Monthly',price:'$3',period:'30 days',popular:true},{name:'Yearly',price:'$34',period:'365 days'}];
 const start=async(plan:string)=>{setBusy(true);try{const token=await s.user?.getIdToken();const res=await fetch('/api/billing/checkout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token||''}`},body:JSON.stringify({plan,currency:'NGN'})});const data=await res.json();if(!res.ok||!data.checkoutUrl)throw new Error(data.message||'Billing checkout is not configured on the server.');window.location.assign(data.checkoutUrl)}catch(e:any){s.notify(e?.message||'Could not start checkout')}finally{setBusy(false)}};
 return <main className="page pro-page"><header className="topbar"><button className="btn subtle sm" onClick={()=>s.setScreen('settings')}><ArrowLeft size={16}/> Back</button><b className="bar-title">DFox Pro</b><span/></header>
 <section className="pro-hero"><Crown size={30}/><span className="eyebrow">UNLOCK YOUR FULL SOUND</span><h1>Make every take count.</h1><p>Try premium processing in your mix. Upgrade when you're ready to export it.</p></section>
 <div className="pro-feature-list"><b>Premium features you've used</b>{s.premiumUsage.length?s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>):<p>No premium effects currently active.</p>}</div>
 {!s.user?<section className="pro-feature-list"><b>Sign in to continue to secure payment</b><p>Your projects and recording tools remain available without an account. Google sign-in is only needed for premium billing.</p><button className="btn primary full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={17}/>{s.authBusy?'Connecting…':'Continue with Google'}</button></section>:<div className="billing-grid">{plans.map(p=><article className={`billing-card ${p.popular?'featured':''}`} key={p.name}>{p.popular&&<span className="chip">POPULAR</span>}<b>{p.name}</b><strong>{p.price}</strong><small>one-time payment · {p.period} access</small><button className="btn primary full" disabled={busy} onClick={()=>start(p.name.toLowerCase())}>{busy?'Opening…':'Continue'}</button></article>)}</div>}
 <p className="hint"><ShieldCheck size={14}/> No automatic renewal. Access expires at the end of the purchased period. Server verification is required before Pro is activated.</p></main>;
}
