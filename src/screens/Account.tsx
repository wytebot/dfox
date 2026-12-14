import {useMemo,useRef,useState} from 'react';
import {AudioWaveform,Chrome,Crown,ShieldCheck,ArrowLeft,Download,Share2,Layers,Pencil,Music2,LoaderCircle} from 'lucide-react';
import type {Studio} from '../useStudio';
import {errorMessage} from '../lib';
import {PLANS,fmtUsd,fmtNgn,remainingLabel,type PlanId,type PayCurrency} from '../billing';
import {Sheet} from '../components/ui';

/** Pending-payment notice: shown after a checkout was opened and until the server confirms it. */
function PendingPayment({s}:{s:Studio}){
 const b=s.billing;
 if(!b.pending)return null;
 return <section className="pro-pending" role="status" aria-live="polite"><b><LoaderCircle size={15} className={b.checking?'processing-spin':''}/> {b.checking?'Confirming your payment…':'Waiting for payment confirmation'}</b>
  <p>Pro unlocks as soon as the server verifies your payment. This can take a minute. If you already paid, you can leave this screen.</p>
  <div className="row gap-8"><button type="button" className="btn subtle sm" disabled={b.checking} onClick={()=>void b.confirmPayment(60_000)}>Check now</button><button type="button" className="btn ghost sm" disabled={b.checking} onClick={b.dismissPending}>I didn't pay</button></div></section>;
}

/** Shown when a free user tries to export or share a mix that uses Pro features: what was used, and every plan with its price. */
export function PaywallCard({s}:{s:Studio}){
 const [busy,setBusy]=useState<PlanId|null>(null);
 const [cur,setCur]=useState<PayCurrency>('USD');
 const rate=s.billing.rate;
 const go=async(plan:PlanId)=>{setBusy(plan);try{await s.billing.checkout(plan,cur)}catch(e){s.notify(errorMessage(e,'Could not start checkout'))}finally{setBusy(null)}};
 return <Sheet title="Unlock Pro to export" eyebrow="DFox Pro" subtitle="Everything stays free to try while you create. Exporting or sharing a mix that uses Pro features needs Pro." onClose={()=>s.setPaywall(false)}>
  <PendingPayment s={s}/>
  <section className="pro-feature-list paywall-used"><b><Crown size={16}/> Pro features in this mix</b>
   {s.premiumUsage.length?s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>):<p>No Pro features are active.</p>}
  </section>
  <section className="paywall-plans"><b>Choose a plan</b>
   <div className="row gap-8" role="group" aria-label="Pay in"><button type="button" className={`btn sm ${cur==='USD'?'primary':'subtle'}`} aria-pressed={cur==='USD'} onClick={()=>setCur('USD')}>Pay in $ (USD)</button><button type="button" className={`btn sm ${cur==='NGN'?'primary':'subtle'}`} aria-pressed={cur==='NGN'} onClick={()=>setCur('NGN')}>Pay in ₦ (NGN)</button></div>
   {PLANS.map(p=><div className={`paywall-plan ${p.popular?'featured':''}`} key={p.id}>
    <span><strong>{p.name}{p.popular&&<em className="chip">POPULAR</em>}</strong><small>{p.period} access · one-time payment</small></span>
    <span className="paywall-price"><strong>{fmtUsd(p.usd)}</strong><small>≈ {fmtNgn(p.usd,rate)}</small></span>
    {s.user&&<button type="button" className="btn primary sm" disabled={busy!==null} onClick={()=>void go(p.id)}>{busy===p.id?'Opening…':'Choose'}</button>}
   </div>)}
   {!s.user&&<button type="button" className="btn primary full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={17}/>{s.authBusy?'Connecting…':'Sign in with Google to pay'}</button>}
  </section>
  <p className="hint"><ShieldCheck size={14}/> No automatic renewal. Pay by card in dollars or naira on Flutterwave's secure page (PIN or OTP if your bank asks). Naira amounts are approximate (₦{rate.toLocaleString('en-NG')} per $1). Pro activates after the server verifies your payment.</p>
  <button type="button" className="btn subtle full" onClick={()=>s.setPaywall(false)}>Keep editing</button>
 </Sheet>;
}
export function SignIn({s}:{s:Studio}){
 return <main className="account-page welcome-page"><div className="welcome-instrument" aria-hidden="true"/><div className="welcome-glow" aria-hidden="true"/><div className="account-card welcome-card"><div className="brand-mark"><AudioWaveform/></div><span className="eyebrow">DFOX MUSIC STUDIO</span><h1>Your sound.<br/><em>Your studio.</em></h1><p>Record vocals, shape your sound, build harmonies, and finish your mix — all in one creative space.</p><div className="welcome-points"><span><AudioWaveform size={15}/> Studio-grade tools</span><span><ShieldCheck size={15}/> Projects saved on device</span></div><button className="btn primary lg full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={18}/>{s.authBusy?'Connecting…':'Continue with Google'}</button><small>Google is the only supported sign-in provider.</small></div><span className="welcome-foot">MAKE SOMETHING YOU LOVE</span></main>;
}
export function Preview({s}:{s:Studio}){
 const coverInput=useRef<HTMLInputElement>(null);
 const active=s.masteringProfiles.find(p=>p.id===s.masteringProfile);
 const waveformBars=useMemo(()=>{
  const buffer=s.previewBuffer;if(!buffer)return[];
  const data=buffer.getChannelData(0),count=56,bars:number[]=[];
  for(let b=0;b<count;b++){const start=Math.floor(b*data.length/count),end=Math.max(start+1,Math.floor((b+1)*data.length/count));let peak=0;for(let i=start;i<end;i++)peak=Math.max(peak,Math.abs(data[i]));bars.push(Math.max(4,Math.min(100,peak*125)))}
  return bars;
 },[s.previewBuffer]);
 return <main className="page preview-page review-page">
  <header className="topbar"><button className="btn subtle sm" onClick={()=>s.setScreen('studio')}><ArrowLeft size={16}/> Back</button><b className="bar-title">Review</b><button className="icon-btn" aria-label="Share mix" onClick={()=>{void s.shareMix()}} disabled={!s.canShareFiles}><Share2 size={18}/></button></header>
  <section className="review-cover">
   <div className="review-art" style={s.project?.coverArt?{backgroundImage:`url(${s.project.coverArt})`,backgroundSize:'cover',backgroundPosition:'center'}:undefined}>{!s.project?.coverArt&&<><div className="review-art-glow"/><Music2 size={46}/><span>DFOX MASTER</span></>}</div>
   <input ref={coverInput} type="file" accept="image/*" hidden onChange={e=>{const input=e.currentTarget;const file=e.target.files?.[0];if(!file)return;if(file.size>3*1024*1024){s.notify('Choose cover art under 3 MB');return}const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string')s.updateProject(p=>({...p,coverArt:reader.result as string}))};reader.readAsDataURL(file);input.value=''}}/>
   <button type="button" className="review-cover-edit" aria-label="Edit cover artwork" onClick={()=>coverInput.current?.click()}><Pencil size={15}/></button>
   <label className="review-name-label">Track title<input maxLength={128} value={s.project?.name||''} onChange={e=>s.updateProject(p=>({...p,name:e.target.value.slice(0,128)}))} placeholder="Name your track"/><small>{(s.project?.name||'').length}/128</small></label>
  </section>
  <section className="mastering-card">
   <div className="mastering-card-head"><div><span className="eyebrow">MASTERING</span><b>{active?.id||'Studio Master'}</b><small>{active?.description||'Select a mastering profile'}</small></div><span className="mastering-lufs">{active?.targetLufs??-10.5} LUFS</span></div>
   <div className="mastering-profile-list">{s.masteringProfiles.map(profile=><button type="button" key={profile.id} className={s.masteringProfile===profile.id?'selected':''} aria-pressed={s.masteringProfile===profile.id} disabled={s.previewBusy} onClick={()=>void s.selectMasteringProfile(profile.id)}><b>{profile.id}{profile.pro&&<em className="pro-tag"> PRO</em>}</b><small>{profile.targetLufs} LUFS</small></button>)}</div>
   <small className="mastering-footnote">Changing a profile re-renders the mix so you can audition its actual sound.</small>
  </section>
  {s.previewUrl&&<section className="review-player">
   <div className="review-waveform" aria-hidden="true">{waveformBars.map((height,i)=><i key={i} style={{height:`${height}%`}}/>)}</div>
   <audio controls preload="metadata" src={s.previewUrl}/>
  </section>}
  <section className="premium-usage export-format"><b>Export format</b><p>{s.exportFormat==='wav'?'WAV is lossless. 32-bit float preserves headroom; 24-bit is a high-quality delivery format.':'MP3 and M4A are compact formats for sharing and streaming.'}</p><div className="tuning-selects"><label htmlFor="dfox-export-format">Format</label><select id="dfox-export-format" value={s.exportFormat} onChange={event=>s.setExportFormat(event.target.value as 'wav'|'mp3'|'m4a')}><option value="wav">WAV · lossless</option><option value="mp3">MP3 · works everywhere</option><option value="m4a" disabled={!s.m4aOk}>M4A (AAC){s.m4aOk?' · smaller, better quality':' · not supported here'}</option></select>{s.exportFormat==='wav'?<><label htmlFor="dfox-export-depth">Bit depth</label><select id="dfox-export-depth" value={s.exportBitDepth} onChange={event=>s.setExportBitDepth(Number(event.target.value) as 16|24|32)}><option value={16}>16-bit PCM · smaller file</option><option value={24}>24-bit PCM · recommended</option><option value={32}>32-bit float · editing master</option></select></>:<><label htmlFor="dfox-export-kbps">Bitrate</label><select id="dfox-export-kbps" value={s.exportKbps} onChange={event=>s.setExportKbps(Number(event.target.value) as 128|192|256|320)}><option value={128}>128 kbps · small</option><option value={192}>192 kbps · good</option><option value={256}>256 kbps · recommended</option><option value={320}>320 kbps · maximum</option></select></>}<label htmlFor="dfox-export-rate">Sample rate</label><select id="dfox-export-rate" value={s.exportSampleRate} onChange={event=>s.setExportSampleRate(Number(event.target.value) as 44100|48000)}><option value={48000}>48 kHz · video &amp; streaming</option><option value={44100}>44.1 kHz · CD standard</option></select></div>
  </section>
  {s.premiumUsage.length>0&&<section className="premium-usage"><b><Crown size={17}/> Pro processing used</b><p>Listen to this review, but saving requires Pro.</p>{s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>)}</section>}
  <div className="preview-actions"><button className="btn subtle lg" disabled={s.exportBusy||s.previewBusy} onClick={s.exportMix}><Download size={17}/> {s.exportBusy?'Working…':'Download'}</button><button className="btn primary lg" disabled={s.exportBusy||s.previewBusy} onClick={s.saveMix}><Music2 size={17}/> {s.exportBusy?'Working…':'Save'}</button></div>
  <button className="btn glass full" onClick={()=>s.setScreen('studio')}><ArrowLeft size={17}/> Back to Studio</button>
  <button className="btn glass full" disabled={s.stemBusy} onClick={()=>{void s.exportStems()}}><Layers size={16}/> {s.stemBusy?'Rendering stems…':'Export stems (ZIP)'}</button>
  {s.premiumUsage.length>0&&!s.isPro&&<button className="btn glass full" onClick={()=>s.setPaywall(true)}><Crown size={16}/> Unlock Pro to export</button>}
  {s.previewBusy&&<div className="processing-overlay" role="status" aria-live="polite"><div className="processing-card"><LoaderCircle className="processing-spin" size={32}/><b>Please wait...</b><span>Processing audio... {s.renderProgress}%</span><div className="processing-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.renderProgress}><i style={{width:`${s.renderProgress}%`,animation:'none'}}/></div><small>Rendering your mastering profile</small><button type="button" className="btn subtle" onClick={s.cancelRender}>Cancel</button></div></div>}
 </main>;
}
export function Pro({s}:{s:Studio}){
 const [busy,setBusy]=useState(false);
 const [cur,setCur]=useState<PayCurrency>('USD');
 const rate=s.billing.rate;
 const start=async(plan:PlanId)=>{setBusy(true);try{await s.billing.checkout(plan,cur)}catch(e){s.notify(errorMessage(e,'Could not start checkout'))}finally{setBusy(false)}};
 return <main className="page pro-page"><header className="topbar"><button className="btn subtle sm" onClick={()=>s.setScreen('settings')}><ArrowLeft size={16}/> Back</button><b className="bar-title">DFox Pro</b><span/></header>
 <section className="pro-hero"><Crown size={30}/><span className="eyebrow">UNLOCK YOUR FULL SOUND</span><h1>Make every take count.</h1><p>Try premium processing in your mix. Upgrade when you're ready to export it.</p></section>
 <section className="pro-includes"><b>What Pro includes</b><ul>
  <li>Unlimited beats and voice layers (free: 1 beat + 1 voice)</li>
  <li>Auto Clean on the Effects page, plus Denoise Voice and Auto Key Corrector in the clip menu</li>
  <li>4 extra premium effects in every FX category</li>
  <li>Free to try everything · Pro is needed to export or share a mix that uses it</li></ul></section>
 <div className="pro-feature-list"><b>Premium features you've used</b>{s.premiumUsage.length?s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>):<p>No premium effects currently active.</p>}</div>
 <PendingPayment s={s}/>{!s.user?<section className="pro-feature-list"><b>Sign in to continue to secure payment</b><p>Your projects and recording tools remain available without an account. Google sign-in is only needed for premium billing.</p><button className="btn primary full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={17}/>{s.authBusy?'Connecting…':'Continue with Google'}</button></section>:<>{s.isPro&&<section className="pro-active"><b><Crown size={16}/> Pro is active</b><p>{PLANS.find(p=>p.id===s.billing.plan)?.name} plan · {remainingLabel(s.billing.msLeft)} · ends {new Date(s.billing.expiresAt).toLocaleString()}</p><small>Pro locks automatically when this period ends. Buy again to extend it.</small></section>}<div className="row gap-8" role="group" aria-label="Pay in"><button type="button" className={`btn sm ${cur==='USD'?'primary':'subtle'}`} aria-pressed={cur==='USD'} onClick={()=>setCur('USD')}>Pay in $ (USD)</button><button type="button" className={`btn sm ${cur==='NGN'?'primary':'subtle'}`} aria-pressed={cur==='NGN'} onClick={()=>setCur('NGN')}>Pay in ₦ (NGN)</button></div><div className="billing-grid">{PLANS.map(p=><article className={`billing-card ${p.popular?'featured':''}`} key={p.id}>{p.popular&&<span className="chip">POPULAR</span>}<b>{p.name}</b><strong>{fmtUsd(p.usd)}</strong><em className="ngn">≈ {fmtNgn(p.usd,rate)}</em><small>one-time payment · {p.period} access</small><button className="btn primary full" disabled={busy} onClick={()=>start(p.id)}>{busy?'Opening…':s.isPro?'Extend':'Continue'}</button></article>)}</div></>}
 <p className="hint"><ShieldCheck size={14}/> No automatic renewal. Access locks automatically when the purchased period ends. Pay by card in dollars or naira on Flutterwave's secure page (PIN or OTP if your bank asks). Naira amounts are approximate (₦{rate.toLocaleString('en-NG')} per $1). Pro is activated only after the server verifies your payment.</p></main>;
}
