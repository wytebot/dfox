import {useEffect,useMemo,useRef,useState} from 'react';
import type {MouseEvent as ReactMouseEvent} from 'react';
import {AudioWaveform,Chrome,Crown,ShieldCheck,ArrowLeft,Download,Share2,Layers,Pencil,Music2,LoaderCircle,Save,Trash2,Play,Pause} from 'lucide-react';
import type {Studio} from '../useStudio';
import {errorMessage} from '../lib';
import {PLANS,fmtUsd,fmtNgn,remainingLabel,type PlanId} from '../billing';
export function SignIn({s}:{s:Studio}){
 return <main className="account-page welcome-page"><div className="welcome-instrument" aria-hidden="true"/><div className="welcome-glow" aria-hidden="true"/><div className="account-card welcome-card"><div className="brand-mark"><AudioWaveform/></div><span className="eyebrow">DFOX MUSIC STUDIO</span><h1>Your sound.<br/><em>Your studio.</em></h1><p>Record vocals, shape your sound, build harmonies, and finish your mix — all in one creative space.</p><div className="welcome-points"><span><AudioWaveform size={15}/> Studio-grade tools</span><span><ShieldCheck size={15}/> Projects saved on device</span></div><button className="btn primary lg full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={18}/>{s.authBusy?'Connecting…':'Continue with Google'}</button><small>Google is the only supported sign-in provider.</small></div><span className="welcome-foot">MAKE SOMETHING YOU LOVE</span></main>;
}
export function Preview({s}:{s:Studio}){
 const coverInput=useRef<HTMLInputElement>(null);
 const audioRef=useRef<HTMLAudioElement>(null);
 const [playing,setPlaying]=useState(false);
 const [time,setTime]=useState(0);
 const [dur,setDur]=useState(0);
 const active=s.masteringProfiles.find(p=>p.id===s.masteringProfile);
 const waveformBars=useMemo(()=>{
  const buffer=s.previewBuffer;if(!buffer)return[];
  const data=buffer.getChannelData(0),count=56,bars:number[]=[];
  for(let b=0;b<count;b++){const start=Math.floor(b*data.length/count),end=Math.max(start+1,Math.floor((b+1)*data.length/count));let peak=0;for(let i=start;i<end;i++)peak=Math.max(peak,Math.abs(data[i]));bars.push(Math.max(4,Math.min(100,peak*125)))}
  return bars;
 },[s.previewBuffer]);
 // a new render (mastering profile change) replaces the audio: start from the top
 useEffect(()=>{setPlaying(false);setTime(0)},[s.previewUrl]);
 const fmt=(t:number)=>{const n=Math.max(0,Math.floor(t));return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`};
 const toggle=()=>{const a=audioRef.current;if(!a)return;if(a.paused)void a.play().catch(()=>s.notify('Could not play this preview'));else a.pause()};
 const seek=(e:ReactMouseEvent<HTMLDivElement>)=>{const a=audioRef.current;if(!a||!dur)return;const r=e.currentTarget.getBoundingClientRect();a.currentTime=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width))*dur};
 const progress=dur?time/dur:0;
 const busy=s.exportBusy||s.previewBusy;
 return <main className="page preview-page review-page">
  <header className="topbar"><span/><b className="bar-title">Review</b><span/></header>
  <section className="review-cover">
   <div className="review-art" style={s.project?.coverArt?{backgroundImage:`url(${s.project.coverArt})`,backgroundSize:'cover',backgroundPosition:'center'}:undefined}>{!s.project?.coverArt&&<><div className="review-art-glow"/><Music2 size={46}/><span>DFOX MASTER</span></>}</div>
   <input ref={coverInput} type="file" accept="image/*" hidden onChange={e=>{const input=e.currentTarget;const file=e.target.files?.[0];if(!file)return;if(file.size>3*1024*1024){s.notify('Choose cover art under 3 MB');return}const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string')s.updateProject(p=>({...p,coverArt:reader.result as string}))};reader.readAsDataURL(file);input.value=''}}/>
   <button type="button" className="review-cover-edit" aria-label="Edit cover artwork" onClick={()=>coverInput.current?.click()}><Pencil size={15}/></button>
   <label className="review-name-label">Track title<input maxLength={128} value={s.project?.name||''} onChange={e=>s.updateProject(p=>({...p,name:e.target.value.slice(0,128)}))} placeholder="Name your track"/><small>{(s.project?.name||'').length}/128</small></label>
  </section>
  {s.previewUrl&&<section className="review-player play-card">
   <button type="button" className="play-card-btn" aria-label={playing?'Pause':'Play'} title={playing?'Pause':'Play'} onClick={toggle}>{playing?<Pause size={26}/>:<Play size={26}/>}</button>
   <div className="play-card-main">
    <div className="review-waveform" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(time)} onClick={seek}>{waveformBars.map((height,i)=><i key={i} className={i/waveformBars.length<progress?'on':''} style={{height:`${height}%`}}/>)}</div>
    <div className="play-card-time"><span>{fmt(time)}</span><span>{fmt(dur)}</span></div>
   </div>
   <audio ref={audioRef} preload="auto" src={s.previewUrl} onError={()=>s.notify("This preview could not be loaded. Go back to the studio and export again.")} onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>{setPlaying(false);setTime(0)}} onTimeUpdate={e=>setTime(e.currentTarget.currentTime)} onLoadedMetadata={e=>setDur(e.currentTarget.duration||0)} onDurationChange={e=>{const d=e.currentTarget.duration;if(Number.isFinite(d))setDur(d)}}/>
  </section>}
  <div className="review-icons" role="toolbar" aria-label="Track actions">
   <button type="button" className="review-icon primary" aria-label="Download" title="Download" disabled={busy||!s.previewBuffer} onClick={()=>void s.exportMix()}>{s.exportBusy?<LoaderCircle className="processing-spin" size={22}/>:<Download size={22}/>}</button>
   <button type="button" className="review-icon" aria-label="Save project" title="Save project" disabled={!s.project} onClick={()=>{void s.saveCurrentProject().then(ok=>{if(ok)s.setScreen('library')})}}><Save size={22}/></button>
   <button type="button" className="review-icon" aria-label="Share" title="Share" disabled={busy||!s.canShareFiles||!s.previewBlob} onClick={()=>{void s.shareMix()}}><Share2 size={22}/></button>
   <button type="button" className="review-icon" aria-label="Back to studio" title="Back to studio" onClick={()=>s.setScreen('studio')}><ArrowLeft size={22}/></button>
   <button type="button" className="review-icon danger" aria-label="Delete project" title="Delete project" disabled={!s.project} onClick={()=>{if(s.project)s.deleteProject(s.project)}}><Trash2 size={22}/></button>
  </div>
  <details className="review-options">
   <summary>Mastering &amp; format</summary>
  <section className="mastering-card">
   <div className="mastering-card-head"><div><span className="eyebrow">MASTERING</span><b>{active?.id||'Studio Master'}</b><small>{active?.description||'Select a mastering profile'}</small></div><span className="mastering-lufs">{active?.targetLufs??-10.5} LUFS</span></div>
   <div className="mastering-profile-list">{s.masteringProfiles.map(profile=><button type="button" key={profile.id} className={s.masteringProfile===profile.id?'selected':''} aria-pressed={s.masteringProfile===profile.id} disabled={s.previewBusy} onClick={()=>void s.selectMasteringProfile(profile.id)}><b>{profile.id}</b><small>{profile.targetLufs} LUFS</small></button>)}</div>
   <small className="mastering-footnote">Changing a profile re-renders the mix so you can audition its actual sound.</small>
  </section>
  <section className="premium-usage export-format"><b>Export format</b><p>{s.exportFormat==='wav'?'WAV is lossless. 32-bit float preserves headroom; 24-bit is a high-quality delivery format.':'MP3 and M4A are compact formats for sharing and streaming.'}</p><div className="tuning-selects"><label htmlFor="dfox-export-format">Format</label><select id="dfox-export-format" value={s.exportFormat} onChange={event=>s.setExportFormat(event.target.value as 'wav'|'mp3'|'m4a')}><option value="wav">WAV · lossless</option><option value="mp3">MP3 · works everywhere</option><option value="m4a" disabled={!s.m4aOk}>M4A (AAC){s.m4aOk?' · smaller, better quality':' · not supported here'}</option></select>{s.exportFormat==='wav'?<><label htmlFor="dfox-export-depth">Bit depth</label><select id="dfox-export-depth" value={s.exportBitDepth} onChange={event=>s.setExportBitDepth(Number(event.target.value) as 16|24|32)}><option value={16}>16-bit PCM · smaller file</option><option value={24}>24-bit PCM · recommended</option><option value={32}>32-bit float · editing master</option></select></>:<><label htmlFor="dfox-export-kbps">Bitrate</label><select id="dfox-export-kbps" value={s.exportKbps} onChange={event=>s.setExportKbps(Number(event.target.value) as 128|192|256|320)}><option value={128}>128 kbps · small</option><option value={192}>192 kbps · good</option><option value={256}>256 kbps · recommended</option><option value={320}>320 kbps · maximum</option></select></>}<label htmlFor="dfox-export-rate">Sample rate</label><select id="dfox-export-rate" value={s.exportSampleRate} onChange={event=>s.setExportSampleRate(Number(event.target.value) as 44100|48000)}><option value={48000}>48 kHz · video &amp; streaming</option><option value={44100}>44.1 kHz · CD standard</option></select></div>
  </section>
  <button className="btn glass full" disabled={s.stemBusy} onClick={()=>{void s.exportStems()}}><Layers size={16}/> {s.stemBusy?'Rendering stems…':'Export stems (ZIP)'}</button>
  </details>
  {s.premiumUsage.length>0&&<section className="premium-usage"><b><Crown size={17}/> Pro processing used</b><p>Listen to this review, but export requires Pro.</p>{s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>)}</section>}
  {s.premiumUsage.length>0&&!s.isPro&&<button className="btn glass full" onClick={()=>s.setScreen('pro')}><Crown size={16}/> Unlock Pro to export</button>}
 </main>;
}

export function Pro({s}:{s:Studio}){
 const [busy,setBusy]=useState(false);
 const rate=s.billing.rate;
 const start=async(plan:PlanId)=>{setBusy(true);try{const token=await s.user?.getIdToken();const res=await fetch('/api/billing/checkout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token||''}`},body:JSON.stringify({plan,currency:'NGN'})});const data=await res.json();if(!res.ok||!data.checkoutUrl)throw new Error(data.message||'Billing checkout is not configured on the server.');window.location.assign(data.checkoutUrl)}catch(e){s.notify(errorMessage(e,'Could not start checkout'))}finally{setBusy(false)}};
 return <main className="page pro-page"><header className="topbar"><button className="btn subtle sm" onClick={()=>s.setScreen('settings')}><ArrowLeft size={16}/> Back</button><b className="bar-title">DFox Pro</b><span/></header>
 <section className="pro-hero"><Crown size={30}/><span className="eyebrow">UNLOCK YOUR FULL SOUND</span><h1>Make every take count.</h1><p>Try premium processing in your mix. Upgrade when you're ready to export it.</p></section>
 <div className="pro-feature-list"><b>Premium features you've used</b>{s.premiumUsage.length?s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>):<p>No premium effects currently active.</p>}</div>
 {!s.user?<section className="pro-feature-list"><b>Sign in to continue to secure payment</b><p>Your projects and recording tools remain available without an account. Google sign-in is only needed for premium billing.</p><button className="btn primary full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={17}/>{s.authBusy?'Connecting…':'Continue with Google'}</button></section>:<>{s.isPro&&<section className="pro-active"><b><Crown size={16}/> Pro is active</b><p>{PLANS.find(p=>p.id===s.billing.plan)?.name} plan · {remainingLabel(s.billing.msLeft)} · ends {new Date(s.billing.expiresAt).toLocaleString()}</p><small>Pro locks automatically when this period ends. Buy again to extend it.</small></section>}<div className="billing-grid">{PLANS.map(p=><article className={`billing-card ${p.popular?'featured':''}`} key={p.id}>{p.popular&&<span className="chip">POPULAR</span>}<b>{p.name}</b><strong>{fmtUsd(p.usd)}</strong><em className="ngn">≈ {fmtNgn(p.usd,rate)}</em><small>one-time payment · {p.period} access</small><button className="btn primary full" disabled={busy} onClick={()=>start(p.id)}>{busy?'Opening…':s.isPro?'Extend':'Continue'}</button></article>)}</div></>}
 <p className="hint"><ShieldCheck size={14}/> No automatic renewal. Access locks automatically when the purchased period ends. Naira amounts are approximate (₦{rate.toLocaleString('en-NG')} per $1) and the final charge is confirmed at checkout. Pro is activated only after the server verifies your payment.</p></main>;
}
