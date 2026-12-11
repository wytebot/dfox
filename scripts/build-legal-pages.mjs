// Generates public web copies of the legal pages (Play Console needs public URLs for the privacy policy and account deletion).
//   node scripts/build-legal-pages.mjs        -> public/legal/index.html, privacy.html, terms.html, ...
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const {config:c,docs}=JSON.parse(readFileSync(join(root,'src/legal/legal.json'),'utf8'));
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fill=t=>esc(t.replace(/\{(\w+)\}/g,(m,k)=>c[k]??m));
const file=d=>({privacy:'privacy',terms:'terms',subscriptions:'subscriptions',deletion:'delete-account',permissions:'permissions',content:'copyright',licenses:'licenses'})[d.id]||d.id;
const css=`:root{color-scheme:light dark;--bg:#fff;--fg:#1b1d22;--mut:#555b66;--line:#e2e5ea;--acc:#2468ea}@media(prefers-color-scheme:dark){:root{--bg:#0b0d12;--fg:#eceff4;--mut:#a3aab8;--line:#262b36;--acc:#7fb0ff}}*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}main{max-width:760px;margin:0 auto;padding:24px 16px 64px}h1{font-size:28px;line-height:1.2;margin:8px 0}h2{font-size:18px;margin:28px 0 6px}p,li{color:var(--mut)}.lead{color:var(--fg);font-size:18px}a{color:var(--acc)}nav{display:flex;flex-wrap:wrap;gap:6px 16px;padding:12px 0;border-bottom:1px solid var(--line);font-size:14px}ul{padding-left:22px}footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);font-size:13px;color:var(--mut)}`;
const nav=cur=>`<nav aria-label="Legal pages">${docs.map(d=>`<a href="${file(d)}.html"${d.id===cur?' aria-current="page"':''}>${esc(d.title)}</a>`).join('')}</nav>`;
const page=(title,body,cur)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · ${esc(c.app)}</title><meta name="robots" content="index,follow"><style>${css}</style></head><body><main>${nav(cur)}${body}<footer>${esc(c.app)} · ${fill('{developer}')} · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a></footer></main></body></html>`;
mkdirSync(join(root,'public/legal'),{recursive:true});
for(const d of docs){
 const body=`<h1>${esc(d.title)}</h1><p><small>Last updated ${esc(c.updatedLabel)}</small></p><p class="lead">${fill(d.summary)}</p>`+d.sections.map(s=>`<h2>${esc(s.h)}</h2>${s.p.map(t=>`<p>${fill(t)}</p>`).join('')}${s.ul?`<ul>${s.ul.map(t=>`<li>${fill(t)}</li>`).join('')}</ul>`:''}`).join('');
 writeFileSync(join(root,`public/legal/${file(d)}.html`),page(d.title,body,d.id));
}
writeFileSync(join(root,'public/legal/index.html'),page('Legal',`<h1>${esc(c.app)} legal pages</h1><ul>${docs.map(d=>`<li><a href="${file(d)}.html">${esc(d.title)}</a>: ${fill(d.summary)}</li>`).join('')}</ul>`,''));
// Standalone copies of the two pages every store listing links to: public/privacy.html and public/terms.html.
// One self-contained file each (inline CSS, no scripts, no other assets), so they can be hosted or uploaded on their own.
const standalone=id=>{
 const d=docs.find(x=>x.id===id),other=docs.find(x=>x.id===(id==='terms'?'privacy':'terms'));
 const nav2=`<nav aria-label="Legal pages"><a href="/">${esc(c.app)}</a><a href="privacy.html"${id==='privacy'?' aria-current="page"':''}>${esc(docs.find(x=>x.id==='privacy').title)}</a><a href="terms.html"${id==='terms'?' aria-current="page"':''}>${esc(docs.find(x=>x.id==='terms').title)}</a></nav>`;
 const body=`<h1>${esc(d.title)}</h1><p><small>Last updated ${esc(c.updatedLabel)}</small></p><p class="lead">${fill(d.summary)}</p>`+d.sections.map(s=>`<h2>${esc(s.h)}</h2>${s.p.map(t=>`<p>${fill(t)}</p>`).join('')}${s.ul?`<ul>${s.ul.map(t=>`<li>${fill(t)}</li>`).join('')}</ul>`:''}`).join('');
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(d.title)} · ${esc(c.app)}</title><meta name="description" content="${esc(fill(d.summary))}"><meta name="robots" content="index,follow"><style>${css}</style></head><body><main>${nav2}${body}<footer>${esc(c.app)} · ${fill('{developer}')} · <a href="mailto:${esc(c.email)}">${esc(c.email)}</a> · Also read: <a href="${other.id}.html">${esc(other.title)}</a></footer></main></body></html>`;
 writeFileSync(join(root,`public/${id}.html`),html);
};
standalone('privacy');standalone('terms');
console.log(`wrote ${docs.length+1} pages to public/legal plus standalone public/privacy.html and public/terms.html`);
