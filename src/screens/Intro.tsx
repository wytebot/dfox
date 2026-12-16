import {useEffect,useState,type CSSProperties} from 'react';
import {AudioWaveform,Mic,SlidersHorizontal,Download,ArrowRight} from 'lucide-react';

const KEY='dfox.welcomed.v1';
const seen=()=>{try{return localStorage.getItem(KEY)==='1'}catch{return false}};
const mark=()=>{try{localStorage.setItem(KEY,'1')}catch{/* private mode: shown again next visit */}};

const STEPS=[
 {icon:<Mic size={22}/>,title:'Record',text:'Capture vocals and ideas straight into a multitrack session.'},
 {icon:<SlidersHorizontal size={22}/>,title:'Shape',text:'Tune, add effects, stack harmonies and balance every layer.'},
 {icon:<Download size={22}/>,title:'Finish',text:'Master and export a polished mix to your device.'},
];
const BARS=Array.from({length:41},(_,i)=>{const x=(i-20)/20;return{h:14+Math.round(86*Math.exp(-x*x*2.2)*(0.55+0.45*Math.abs(Math.sin(i*1.7)))),d:(i%13)*0.09}});

/** Full-screen first-visit welcome. Dismissal is remembered, so it never shows again. */
export default function Intro(){
 const [open,setOpen]=useState(()=>!seen());
 const [leaving,setLeaving]=useState(false);
 const [step,setStep]=useState(0);
 useEffect(()=>{if(!open)return;const id=window.setInterval(()=>setStep(n=>(n+1)%STEPS.length),2800);return()=>window.clearInterval(id)},[open]);
 if(!open)return null;
 const finish=()=>{mark();setLeaving(true);window.setTimeout(()=>setOpen(false),520)};
 return <div className={`intro ${leaving?'leaving':''}`} role="dialog" aria-modal="true" aria-label="Welcome to Onion">
  <div className="intro-aurora" aria-hidden="true"><i/><i/><i/></div>
  <button type="button" className="intro-skip" onClick={finish}>Skip</button>
  <div className="intro-center">
   <div className="intro-logo"><AudioWaveform size={30}/></div>
   <span className="intro-eyebrow">WELCOME TO</span>
   <h1 className="intro-title">Onion <em>Music Studio</em></h1>
   <div className="intro-wave" aria-hidden="true">{BARS.map((b,i)=><span key={i} style={{'--h':`${b.h}%`,'--d':`${b.d}s`} as CSSProperties}/>)}</div>
   <p className="intro-tag">Record. Shape. Release.</p>
   <div className="intro-steps">
    {STEPS.map((st,i)=><div key={st.title} className={`intro-step ${i===step?'on':''}`} onClick={()=>setStep(i)}><div className="intro-ico">{st.icon}</div><b>{st.title}</b><small>{st.text}</small></div>)}
   </div>
   <div className="intro-dots" aria-hidden="true">{STEPS.map((_,i)=><i key={i} className={i===step?'on':''}/>)}</div>
   <button type="button" className="btn primary lg intro-cta" onClick={finish}>Get started <ArrowRight size={18}/></button>
  </div>
 </div>;
}
