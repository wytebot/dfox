// Fails the strict build while legal placeholders remain or the in-app index and the text disagree.
import {readFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const {config:c,docs}=JSON.parse(readFileSync(join(root,'src/legal/legal.json'),'utf8'));
const idx=readFileSync(join(root,'src/legal/legalIndex.ts'),'utf8');
let bad=0;const fail=m=>{console.error('legal check:',m);bad++};
for(const k of ['developer','email','website','law'])if(!c[k]||/REPLACE_/.test(c[k]))fail(`fill in "${k}" in src/legal/legal.json (currently "${c[k]}")`);
if(c.email&&!/REPLACE_/.test(c.email)&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email))fail('email does not look valid');
for(const d of docs){
 if(!idx.includes(`id:'${d.id}',title:'${d.title}'`))fail(`legalIndex.ts is out of sync for "${d.id}" / "${d.title}"`);
 const text=JSON.stringify(d);for(const m of text.matchAll(/\{(\w+)\}/g))if(!(m[1] in c))fail(`unknown placeholder {${m[1]}} in ${d.id}`);
}
if(bad)process.exit(1);console.log('legal check ok');
