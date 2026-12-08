import {useEffect,useMemo,useRef,useState} from 'react';
import {AudioWaveform,Chrome,Crown,ShieldCheck,ArrowLeft,Download,SlidersHorizontal,Layers,Play,Pause,Rewind,FastForward} from 'lucide-react';
import type {Studio} from '../useStudio';
import {errorMessage,fmtTime} from '../lib';
import {getPeaks} from '../audio';
import {PLANS,fmtUsd,fmtNgn,remainingLabel,type PlanId} from '../billing';
export function SignIn({s}:{s:Studio}){
 return <main className="account-page welcome-page"><div className="welcome-instrument" aria-hidden="true"/><div className="welcome-glow" aria-hidden="true"/><div className="account-card welcome-card"><div className="brand-mark"><AudioWaveform/></div><span className="eyebrow">DFOX MUSIC STUDIO</span><h1>Your sound.<br/><em>Your studio.</em></h1><p>Record vocals, shape your sound, build harmonies, and finish your mix — all in one creative space.</p><div className="welcome-points"><span><AudioWaveform size={15}/> Studio-grade tools</span><span><ShieldCheck size={15}/> Projects saved on device</span></div><button className="btn primary lg full" disabled={s.authBusy} onClick={s.signInGoogle}><Chrome size={18}/>{s.authBusy?'Connecting…':'Continue with Google'}</button><small>Google is the only supported sign-in provider.</small></div><span className="welcome-foot">MAKE SOMETHING YOU LOVE</span></main>;
}
/** Custom player for the rendered mix: play/pause, ±10 s, waveform scrubber. */
function MixPlayer({url,buffer,title}:{url:string;buffer:AudioBuffer|null;title:string}){
 const audio=useRef<HTMLAudioElement>(null);
 const [playing,setPlaying]=useState(false);
 const [time,setTime]=useState(0);
 const [dur,setDur]=useState(buffer?.duration||0);
 useEffect(()=>{setTime(0);setPlaying(false);setDur(buffer?.duration||0)},[url,buffer]);
 useEffect(()=>{
  if(!playing)return;
  let raf=0;const tick=()=>{const el=audio.current;if(el)setTime(el.currentTime);raf=requestAnimationFrame(tick)};
  raf=requestAnimationFrame(tick);return()=>cancelAnimationFrame(raf);
 },[playing]);
 useEffect(()=>()=>{audio.current?.pause()},[]);
 const bars=useMemo(()=>{if(!buffer)return[];const p=Array.from(getPeaks(buffer,60)),m=Math.max(...p,.001);return p.map(v=>Math.max(.06,v/m))},[buffer]);
 const toggle=()=>{const el=audio.current;if(!el)return;if(el.paused)void el.play().catch(()=>setPlaying(false));else el.pause()};
 const seek=(v:number)=>{const el=audio.current;if(!el)return;el.currentTime=v;setTime(v)};
 const skip=(d:number)=>seek(Math.max(0,Math.min(dur||0,(audio.current?.currentTime||0)+d)));
 const pct=dur>0?Math.min(100,time/dur*100):0;
 return <div className="mix-player">
  <audio ref={audio} src={url} preload="auto" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>{setPlaying(false);setTime(0)}} onLoadedMetadata={e=>{const d=e.currentTarget.duration;if(Number.isFinite(d)&&d>0)setDur(d)}}/>
  <div className="mix-art"><AudioWaveform size={34}/></div>
  <b className="mix-title">{title}</b>
  <div className="mix-wave" aria-hidden={bars.length===0}>
   {bars.map((h,i)=><i key={i} className={(i+.5)/bars.length*100<=pct?'on':''} style={{height:`${Math.round(h*100)}%`}}/>)}
   <input type="range" min={0} max={dur||1} step={0.01} value={Math.min(time,dur||1)} aria-label="Seek" onChange={e=>seek(Number(e.target.value))}/>
  </div>
  <div className="mix-times"><span>{fmtTime(time,false)}</span><span>{fmtTime(dur,false)}</span></div>
  <div className="mix-controls">
   <button type="button" className="mix-skip" aria-label="Back 10 seconds" onClick={()=>skip(-10)}><Rewind size={20}/></button>
   <button type="button" className="mix-play" aria-label={playing?'Pause':'Play'} onClick={toggle}>{playing?<Pause size={26}/>:<Play size={26}/>}</button>
   <button type="button" className="mix-skip" aria-label="Forward 10 seconds" onClick={()=>skip(10)}><FastForward size={20}/></button>
  </div>
 </div>;
}
const fmtSize=(b:number)=>b>=1048576?`${(b/1048576).toFixed(1)} MB`:`${Math.max(1,Math.round(b/1024))} KB`;
export function Preview({s}:{s:Studio}){
 const file=s.previewFile,meta=s.previewMeta;
 const stale=!!file&&file.key!==`${s.exportFormat}|${s.exportBitDepth}|${s.exportKbps}|${s.exportSampleRate}`;
 const locked=s.premiumUsage.length>0&&!s.isPro;
 return <main className="page preview-page"><header className="topbar"><button className="btn subtle sm" onClick={()=>s.setScreen('studio')}><ArrowLeft size={16}/> Back to studio</button><b className="bar-title">Preview</b><span/></header>
 <section className="page-title col"><span className="eyebrow">YOUR TRACK IS READY</span><h1>{s.project?.name||'Untitled mix'}</h1><p>Give it a final listen, then download it to your device.</p></section>
 {s.previewUrl&&<MixPlayer url={s.previewUrl} buffer={s.previewBuffer} title={s.project?.name||'DFox mix'}/>}
 {file&&<div className="mix-meta">
  <span>{file.name.split('.').pop()?.toUpperCase()}</span>
  {s.previewBuffer&&<span>{s.previewBuffer.sampleRate/1000} kHz</span>}
  <span>{fmtSize(file.blob.size)}</span>
  {meta?.lufs!=null&&<span>{meta.lufs.toFixed(1)} LUFS</span>}
  {meta?.truePeakDbTP!=null&&<span>{meta.truePeakDbTP.toFixed(1)} dBTP</span>}
 </div>}
 <div className="preview-download">
  {locked
   ?<button className="btn primary lg full" onClick={()=>s.setScreen('pro')}><Crown size={18}/> Unlock Pro to download</button>
   :<button className="btn primary lg full" disabled={s.exportBusy} onClick={()=>{void s.exportMix()}}><Download size={18}/> {s.exportBusy?'Preparing…':stale?`Download ${s.exportFormat.toUpperCase()}`:'Download'}</button>}
  <small>Opens your device share sheet. Choose Save to Files, Drive, or any app.</small>
 </div>
 {s.premiumUsage.length>0&&<section className="premium-usage"><b><Crown size={17}/> Pro processing used</b><p>You can listen to this preview, but downloading requires Pro.</p>{s.premiumUsage.map((x,i)=><div key={i}><span>{x.track}</span><strong>{x.effect}</strong></div>)}</section>}
 <details className="premium-usage export-format"><summary><b>Format &amp; quality</b></summary><p>{s.exportFormat==='wav'?'WAV is lossless. 32-bit float preserves headroom; 24-bit is a high-quality delivery format.':'MP3 and M4A are small files for sharing and streaming. Keep a WAV if you plan to mix or master this again.'}</p><div className="tuning-selects"><label htmlFor="dfox-export-format">Format</label><select id="dfox-export-format" value={s.exportFormat} onChange={event=>s.setExportFormat(event.target.value as 'wav'|'mp3'|'m4a')}><option value="wav">WAV · lossless</option><option value="mp3">MP3 · works everywhere</option><option value="m4a" disabled={!s.m4aOk}>M4A (AAC){s.m4aOk?' · smaller, better quality':' · not supported here'}</option></select>{s.exportFormat==='wav'?<><label htmlFor="dfox-export-depth">Bit depth</label><select id="dfox-export-depth" value={s.exportBitDepth} onChange={event=>s.setExportBitDepth(Number(event.target.value) as 16|24|32)}><option value={16}>16-bit PCM · smaller file</option><option value={24}>24-bit PCM · recommended</option><option value={32}>32-bit float · editing master</option></select></>:<><label htmlFor="dfox-export-kbps">Bitrate</label><select id="dfox-export-kbps" value={s.exportKbps} onChange={event=>s.setExportKbps(Number(event.target.value) as 128|192|256|320)}><option value={128}>128 kbps · small</option><option value={192}>192 kbps · good</option><option value={256}>256 kbps · recommended</option><option value={320}>320 kbps · maximum</option></select></>}<label htmlFor="dfox-export-rate">Sample rate</label><select id="dfox-export-rate" value={s.exportSampleRate} onChange={event=>s.setExportSampleRate(Number(event.target.value) as 44100|48000)}><option value={48000}>48 kHz · video &amp; streaming</option><option value={44100}>44.1 kHz · CD standard</option></select></div><small>Loudness is targeted to -14 LUFS with a -1 dBTP estimated ceiling.</small></details>
 <div className="preview-actions"><button className="btn subtle lg" onClick={()=>s.setScreen('studio')}><SlidersHorizontal size={17}/> Edit in studio</button><button className="btn glass lg" disabled={s.stemBusy} onClick={()=>{void s.exportStems()}}><Layers size={16}/> {s.stemBusy?'Rendering…':'Stems (ZIP)'}</button></div>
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
