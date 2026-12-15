// Beat-synced delay + delay tails. Run: npm run test:sync
const Module=require('module');const path=require('path');
const orig=Module._resolveFilename;
Module._resolveFilename=function(req,...a){if(req.startsWith('@capacitor/')||req==='meyda')return path.join(__dirname,'stub.cjs');return orig.call(this,req,...a)};
global.window=global;global.navigator={userAgent:'node'};
let bpm='100';global.localStorage={getItem:()=>bpm,setItem(){}};
const {syncDelayMs,currentBpm,reverbTail,defaultEffects}=require('/tmp/t/audio.js');
const {cardChange}=require('/tmp/t/fxCards.js');
let fails=0;const ok=(c,m)=>{if(!c){fails++;console.error('FAIL',m)}else console.log('ok  ',m)};
const near=(a,b,e=.6)=>Math.abs(a-b)<=e;
// 1. tempo maths
ok(syncDelayMs(120,'1/4')===500,'120 bpm 1/4 = 500 ms');
ok(syncDelayMs(120,'1/8')===250,'120 bpm 1/8 = 250 ms');
ok(syncDelayMs(120,'1/8d')===375,'120 bpm dotted 1/8 = 375 ms');
ok(syncDelayMs(120,'1/16')===125,'120 bpm 1/16 = 125 ms');
ok(near(syncDelayMs(120,'1/8t'),166.7),'120 bpm triplet 1/8 = 166.7 ms');
ok(syncDelayMs(60,'1/4')===1000,'60 bpm 1/4 = 1000 ms');
ok(syncDelayMs(40,'1/4')===750,'40 bpm 1/4 (1500 ms) is halved to fit the 1.4 s delay line');
ok(syncDelayMs(240,'1/16')===62.5,'240 bpm 1/16 = 62.5 ms');
ok(syncDelayMs(0,'1/4')===500&&syncDelayMs(NaN,'1/4')===500,'bad tempo falls back to 120');
ok(syncDelayMs(120,'nope')===250,'unknown division falls back to 1/8');
for(const b of [40,75,90,100,128,140,175,240])for(const d of ['1/4','1/8','1/8d','1/16','1/8t']){const ms=syncDelayMs(b,d);if(!(ms>=20&&ms<=1400)){ok(false,`bpm ${b} ${d} out of range: ${ms}`)}}
ok(true,'every tempo/division stays inside 20..1400 ms');
// 2. tempo read from Studio setting
ok(currentBpm()===100,'currentBpm reads the Studio tempo');
bpm='9999';ok(currentBpm()===240,'tempo clamps to 240');bpm='';ok(currentBpm()===120,'no tempo saved = 120');bpm='100';
// 3. card applies the synced time
const st=(e=false)=>({enabled:e,amount:50,mix:100,preset:'Default'});
const track={effects:{echo:st(),pitch:st()},fxBase:{echo:st(),pitch:st()},manualFx:[],fxCards:[]};
const card={id:'delay',name:'Beat Sync 1/8',desc:'',kind:'effect',strength:100,mix:22,sync:'1/8',feedback:30,levels:{echo:45},presets:{echo:'8th note bounce'}};
let o=cardChange(track,card).over;
ok(o.effects.echo.enabled&&o.effects.echo.sync==='1/8','sync card enables echo and stores the division');
ok(o.effects.echo.timeMs===300,'100 bpm 1/8 = 300 ms');
const fixed={...card,name:'8th Note',sync:undefined,timeMs:240};
o=cardChange({...track,...o},fixed).over;
ok(o.effects.echo.sync===undefined&&o.effects.echo.timeMs===240,'a fixed-time delay card clears the sync');
// 4. delay repeats are counted in the tail (no chopped repeats)
const fx=(e)=>({...defaultEffects(),echo:{enabled:true,amount:50,mix:30,preset:'8th note bounce',...e}});
const mk=(effects)=>({id:'t',kind:'vocal',buffer:{length:2},effects,volume:1,pan:0,muted:false,solo:false,offsetMs:0});
ok(reverbTail([mk(defaultEffects())])===0,'no reverb or echo = no tail');
const tHi=reverbTail([mk(fx({timeMs:600,feedback:70}))]),tLo=reverbTail([mk(fx({timeMs:240,feedback:20}))]);
ok(tHi>tLo&&tHi>3,`long, high-feedback delay has a long tail (${tHi.toFixed(2)} s > ${tLo.toFixed(2)} s)`);
ok(reverbTail([mk(fx({timeMs:1400,feedback:78}))])<=8,'tail is capped at 8 s');
ok(reverbTail([{...mk(defaultEffects()),sendEcho:30}])>=1.6,'echo send counts toward the tail');
console.log(fails?`${fails} FAILED`:'all passed');process.exit(fails?1:0);
