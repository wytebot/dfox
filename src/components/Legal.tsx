import {useEffect,useId,useState} from 'react';
import {ChevronDown,FileText,HelpCircle,ShieldCheck,Trash2} from 'lucide-react';
import type {Studio} from '../useStudio';
import {Sheet} from './ui';
import {LEGAL_INDEX,type LegalId} from '../legal/legalIndex';

/** Collapsible "Legal & policies" group, used in the side menu and in Settings. */
export function LegalMenu({s,onNavigate,variant='menu'}:{s:Studio;onNavigate?:()=>void;variant?:'menu'|'list'}){
 const [open,setOpen]=useState(false),id=useId();
 return <div className={`legal-group ${variant} ${open?'open':''}`}>
  <button type="button" className={variant==='menu'?'menu-item':'legal-toggle-row'} aria-expanded={open} aria-controls={id} onClick={()=>setOpen(v=>!v)}>
   <ShieldCheck size={19}/><span>FAQs &amp; policies</span><ChevronDown size={16} className="legal-chevron"/>
  </button>
  <div id={id} className="legal-collapse" role="region" aria-label="FAQs and policies" hidden={!open}>
   <ul className="legal-items">
    {LEGAL_INDEX.map(d=><li key={d.id}><button type="button" className="legal-item" onClick={()=>{onNavigate?.();s.showLegal(d.id)}}>
     {d.id==='deletion'?<Trash2 size={15}/>:d.id==='faq'?<HelpCircle size={15}/>:<FileText size={15}/>}<span><b>{d.title}</b><small>{d.summary}</small></span></button></li>)}
   </ul>
  </div>
 </div>;
}

type Section={h:string;p:string[];ul?:string[]};
type Doc={id:LegalId;title:string;summary:string;sections:Section[]};
type Data={config:Record<string,string>;docs:Doc[]};

const fill=(t:string,c:Record<string,string>)=>t.replace(/\{(\w+)\}/g,(m,k)=>c[k]??m);

/** Full-text reader for one legal page. The text is a separate chunk, fetched only when a page is opened. */
export default function LegalReader({s}:{s:Studio}){
 const id=s.legalDoc as LegalId|null;
 const [data,setData]=useState<Data|null>(null),[failed,setFailed]=useState(false);
 useEffect(()=>{let live=true;import('../legal/legal.json').then(m=>{if(live)setData((m.default||m) as unknown as Data)}).catch(()=>{if(live)setFailed(true)});return()=>{live=false}},[]);
 if(!id)return null;
 const doc=data?.docs.find(d=>d.id===id),c=data?.config||{};
 const meta=LEGAL_INDEX.find(d=>d.id===id);
 return <Sheet title={meta?.title||'Legal'} eyebrow={id==='faq'?'Help':'Legal'} subtitle={data&&id!=='faq'?`Last updated ${c.updatedLabel}`:undefined} onClose={s.closeLegal}>
  <article className="legal-doc">
   {failed&&<p className="hint">Could not load this page. Check your connection and try again.</p>}
   {!data&&!failed&&<p className="hint" role="status">Loading…</p>}
   {doc&&<>
    <p className="legal-lead">{fill(doc.summary,c)}</p>
    {id==='faq'?<div className="faq-list">{doc.sections.map(sec=><details key={sec.h} className="faq-item"><summary><span>{sec.h}</span><ChevronDown size={16} className="faq-chevron"/></summary>
      {sec.p.map((t,i)=><p key={i}>{fill(t,c)}</p>)}</details>)}</div>
    :doc.sections.map(sec=><section key={sec.h}><h3>{sec.h}</h3>
     {sec.p.map((t,i)=><p key={i}>{fill(t,c)}</p>)}
     {sec.ul&&<ul>{sec.ul.map((t,i)=><li key={i}>{fill(t,c)}</li>)}</ul>}
    </section>)}
    {id==='deletion'&&<div className="legal-actions">
     <button type="button" className="btn glass full" onClick={()=>{s.closeLegal();s.deleteLocalData()}}><Trash2 size={16}/> Delete data on this device</button>
     <button type="button" className="btn danger full" onClick={()=>{s.closeLegal();s.deleteAccountAndData()}}><Trash2 size={16}/> Delete my account and data</button>
    </div>}
    <nav className="legal-more" aria-label="Other pages"><b>More</b>
     <div>{LEGAL_INDEX.filter(d=>d.id!==id).map(d=><button type="button" key={d.id} onClick={()=>s.showLegal(d.id)}>{d.title}</button>)}</div></nav>
   </>}
  </article>
 </Sheet>;
}
