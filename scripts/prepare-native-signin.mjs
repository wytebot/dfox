// Prepares native Google sign-in for the Android build.
//   node scripts/prepare-native-signin.mjs            report problems, never fails
//   node scripts/prepare-native-signin.mjs --strict   exit 1 when sign-in cannot work (use before building the APK)
//
// Expects the Firebase Android config at the project ROOT as google.json (or google-services.json: both names work).
// Firebase Console > Project settings > Your apps > com.dfox.studio > Download google-services.json, then save it here as google.json.
// When android/app exists the file is copied there as google-services.json, the name Google's Gradle plugin requires.
import {existsSync,readFileSync,copyFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const strict=process.argv.includes('--strict');
const PACKAGE='com.dfox.studio';
const names=['google.json','google-services.json'];
const found=names.map(n=>join(root,n)).find(existsSync);
const problems=[],notes=[];
const fail=m=>problems.push(m);
if(!found){
 fail(`No google.json at the project root. Download the Android config for ${PACKAGE} from Firebase Console (Project settings > Your apps) and save it as ${join(root,'google.json')}.`);
}else{
 let cfg;
 try{cfg=JSON.parse(readFileSync(found,'utf8'))}catch(e){fail(`${found} is not valid JSON: ${e.message}`)}
 if(cfg){
  const clients=Array.isArray(cfg.client)?cfg.client:[];
  const mine=clients.find(c=>c.client_info?.android_client_info?.package_name===PACKAGE);
  if(!mine)fail(`The file has no Android app for ${PACKAGE} (found: ${clients.map(c=>c.client_info?.android_client_info?.package_name).filter(Boolean).join(', ')||'none'}). Add the app in Firebase and download the config again.`);
  const oauth=(mine?.oauth_client||[]);
  if(mine&&!oauth.some(o=>o.client_type===3))fail('No web OAuth client (client_type 3) in the file. Enable Google under Authentication > Sign-in method, then download the config again; native sign-in needs it to get an ID token.');
  if(mine&&!oauth.some(o=>o.client_type===1&&o.android_info?.certificate_hash))fail('No Android OAuth client with a SHA-1 fingerprint. Add the debug, upload and Play App Signing SHA-1 and SHA-256 fingerprints in Firebase, then download the config again.');
  if(mine&&cfg.project_info?.project_id)notes.push(`Firebase project: ${cfg.project_info.project_id}`);
  if(mine)notes.push(`Registered SHA-1 fingerprints: ${oauth.filter(o=>o.client_type===1).map(o=>o.android_info?.certificate_hash).filter(Boolean).length}`);
 }
 if(!problems.length){
  const dest=join(root,'android/app');
  if(existsSync(dest)){copyFileSync(found,join(dest,'google-services.json'));notes.push('Copied to android/app/google-services.json')}
  else notes.push('android/ not created yet: run `npx cap add android`, then run this script again (or let the build copy it).');
 }
}
console.log(found?`Found ${found.replace(root+'/','')}`:'google.json not found');
for(const n of notes)console.log(' ·',n);
for(const p of problems)console.log(' ✗',p);
if(!problems.length)console.log('Native Google sign-in config looks ready. Run `npx cap sync android` next.');
process.exit(strict&&problems.length?1:0);
