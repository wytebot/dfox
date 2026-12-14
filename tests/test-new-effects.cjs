// Smoke test: builds each new effect's node graph on a mock AudioContext and checks wiring, params and pitch maths.
// Run: tsc --ignoreConfig src/audio.ts src/lib.ts src/fxCards.ts --target es2020 --module commonjs --moduleResolution node --lib es2020,dom,dom.iterable --skipLibCheck --outDir /tmp/t ; echo '{"type":"commonjs"}' > /tmp/t/package.json ; sed -i 's/import\.meta\.env/({})/g; s/import\.meta\.url/"file:\/\/\/x"/g' /tmp/t/*.js ; node tests/test-new-effects.cjs
const Module=require('module');const path=require('path');
const orig=Module._resolveFilename;
Module._resolveFilename=function(req,...a){if(req.startsWith('@capacitor/')||req==='meyda')return path.join(__dirname,'stub.cjs');return orig.call(this,req,...a)};
require('fs').writeFileSync(path.join(__dirname,'stub.cjs'),"const mk=()=>new Proxy(function(){},{get:(t,k)=>k==='then'||k==='__esModule'?undefined:mk(),apply:()=>mk()});const base={Capacitor:{isNativePlatform:()=>false,getPlatform:()=>'web',isPluginAvailable:()=>false},App:{addListener:()=>Promise.resolve({remove(){}})}};module.exports=new Proxy(base,{get:(t,k)=>k in t?t[k]:(k==='then'||k==='__esModule'?undefined:mk())});");
global.window=global;global.navigator={userAgent:'node'};
const {connectTrackEffects,defaultEffects,trackRate,voiceSemitones,migrateEffects,autoDenoiseStrength,denoiseBuffer}=require('/tmp/t/audio.js');
const {EFFECT_ORDER,FX_GROUP,EFFECT_NAMES,EFFECT_TAB,EFFECT_TITLE,EFFECT_ART,EFFECT_PRESETS,PRESET_AMOUNT,AMOUNT_LABEL}=require('/tmp/t/lib.js');
let fails=0;const ok=(c,m)=>{if(!c){fails++;console.error('FAIL',m)}else console.log('ok  ',m)};
// ---- mock context ----
class P{constructor(v=0){this.value=v;this.inputs=[]}}
class N{constructor(kind){this.kind=kind;this.outs=[];this.params={}}
 connect(t){if(!t)throw new Error('connect to undefined');this.outs.push(t);return t}}
function mk(kind,params={}){const n=new N(kind);for(const k in params)n[k]=new P(params[k]);return n}
const ctx={sampleRate:48000,
 createGain:()=>mk('gain',{gain:1}),createDelay:()=>mk('delay',{delayTime:0}),
 createBiquadFilter:()=>{const n=mk('biquad',{frequency:350,Q:1,gain:0,detune:0});n.type='lowpass';return n},
 createOscillator:()=>{const n=mk('osc',{frequency:440,detune:0});n.type='sine';n.started=null;n.start=w=>{n.started=w};return n},
 createStereoPanner:()=>mk('panner',{pan:0}),createWaveShaper:()=>{const n=mk('shaper');n.curve=null;return n},
 createConvolver:()=>{const n=mk('conv');n.buffer=null;return n},
 createBufferSource:()=>{const n=mk('bufsrc',{playbackRate:1});n.loop=false;n.start=w=>{n.started=w};return n},
 createDynamicsCompressor:()=>mk('comp',{threshold:-24,knee:30,ratio:12,attack:.003,release:.25}),
 createChannelSplitter:()=>mk('split'),createChannelMerger:()=>mk('merge'),
 createBuffer:(c,l,sr)=>{const ch=Array.from({length:c},()=>new Float32Array(l));return{numberOfChannels:c,length:l,sampleRate:sr,duration:l/sr,getChannelData:i=>ch[i]}}};
// Test the full-quality render graph, not the intentional low-tier live-preview bypass.
global.OfflineAudioContext=class OfflineAudioContext {};Object.setPrototypeOf(ctx,global.OfflineAudioContext.prototype);
// make .connect(AudioParam) legal: record on param
const origConnect=N.prototype.connect;N.prototype.connect=function(t){if(t instanceof P){t.inputs.push(this);return t}return origConnect.call(this,t)};
// reachability
const reach=(from,to,seen=new Set())=>{if(from===to)return true;if(seen.has(from))return false;seen.add(from);return from.outs.some(o=>reach(o,to,seen))};
const NEW=['bitcrusher','autopan','ringRobot','ringBell','ringTremor','lofitape','vinyl','sweepLow','sweepBand','sweepTide','voiceHigh','voiceBaby','voiceBehind','exciter','transient','autowah','spring','parallel'];
// ---- registries ----
for(const k of NEW){
 ok(EFFECT_ORDER.includes(k)&&FX_GROUP.includes(k),`${k} listed in EFFECT_ORDER and FX_GROUP`);
 ok(EFFECT_NAMES[k]&&EFFECT_TAB[k]&&EFFECT_TITLE[k]&&EFFECT_ART[k]&&AMOUNT_LABEL[k],`${k} has name/tab/title/art/amount label`);
 ok(EFFECT_PRESETS[k].length>=1&&EFFECT_PRESETS[k].every(p=>typeof PRESET_AMOUNT[p]==='number'),`${k} presets all have PRESET_AMOUNT`);
 const d=defaultEffects();ok(d[k]&&d[k].enabled===false&&EFFECT_PRESETS[k].includes(d[k].preset),`${k} default is off with a valid preset`);
}
const names=Object.keys(PRESET_AMOUNT);ok(names.length===new Set(names).size,'preset names unique in PRESET_AMOUNT');
const NEWP=NEW.flatMap(k=>EFFECT_PRESETS[k]),OLDP=Object.entries(EFFECT_PRESETS).filter(([k])=>!NEW.includes(k)).flatMap(([,v])=>v);
ok(NEWP.length===new Set(NEWP).size&&!NEWP.some(p=>OLDP.includes(p)),'new preset names do not collide with any existing preset (PRESET_AMOUNT is keyed by name)');
// ---- graph per effect x preset ----
for(const k of NEW)for(const pr of EFFECT_PRESETS[k])for(const amt of [0,50,100]){
 const fx=defaultEffects();for(const e of Object.keys(fx))fx[e].enabled=false;fx[k]={...fx[k],enabled:true,preset:pr,amount:amt};
 const src=ctx.createGain(),stop=[];let out;
 try{out=connectTrackEffects(ctx,src,fx,0,stop)}catch(e){ok(false,`${k}/${pr}/${amt} threw ${e.message}`);continue}
 const live=reach(src,out);
 if(!live)ok(false,`${k}/${pr}/${amt}: output not reachable from input`);
 if(amt===50&&pr===EFFECT_PRESETS[k][0])ok(live&&stop.length>=0,`${k}/${pr}: graph connects input to output (${stop.length} sources to stop)`);
}
// ---- specifics ----
function build(k,over){const fx=defaultEffects();for(const e of Object.keys(fx))fx[e].enabled=false;fx[k]={...fx[k],enabled:true,...over};const stop=[];const src=ctx.createGain();const out=connectTrackEffects(ctx,src,fx,0,stop);return{src,out,stop}}
{const{stop}=build('autopan',{rateHz:.45});ok(stop.length===1&&stop[0].started===0,'autopan: one LFO, started');}
// ---- auto-pan strength: runs at all, depth floor, shaped LFO (dwells near the sides), hard ping stays square ----
{const withNodes=(over)=>{const made={shapers:[],gains:[]},os=ctx.createWaveShaper,og=ctx.createGain;ctx.createWaveShaper=()=>{const n=os();made.shapers.push(n);return n};ctx.createGain=()=>{const n=og();made.gains.push(n);return n};
  try{const r=build('autopan',{rateHz:.45,...over});made.stop=r.stop}finally{ctx.createWaveShaper=os;ctx.createGain=og}return made};
 const smooth=withNodes({preset:'Smooth sweep',amount:40});
 ok(smooth.stop.length===1,'autopan: renders (not switched off by the light-effects filter)');
 const curve=(smooth.shapers.find(n=>n.curve&&n.curve.length===1025)||{}).curve;ok(!!curve,'autopan: Smooth sweep builds a shaping curve');
 if(curve){let near=0,nearOld=0,total=2000;for(let i=0;i<total;i++){const x=Math.sin(2*Math.PI*i/total),y=curve[Math.round((x+1)/2*1024)];if(Math.abs(y)>.9)near++;if(Math.abs(x)>.9)nearOld++}
  ok(Math.abs(curve[0]+1)<1e-6&&Math.abs(curve[1024]-1)<1e-6&&Math.abs(curve[512])<1e-6,'autopan: shaping curve is odd and reaches -1 / 0 / +1');
  ok(near>nearOld*1.6,`autopan: voice spends ${(near/total*100).toFixed(0)}% of the sweep near the sides (a plain sine: ${(nearOld/total*100).toFixed(0)}%)`)}
 for(const[amt,want]of[[0,.7],[40,.82],[100,1]]){const m=withNodes({preset:'Smooth sweep',amount:amt});ok(m.gains.some(n=>Math.abs(n.gain.value-want)<1e-6),`autopan: amount ${amt} sweeps ${Math.round(want*100)}% of full left/right`)}
 const hard=withNodes({preset:'Hard ping',amount:100});ok(!hard.shapers.some(n=>n.curve&&n.curve.length===1025),'autopan: Hard ping keeps its square edge (no shaping curve)');
 ok(hard.gains.some(n=>Math.abs(n.gain.value-.95)<1e-6),'autopan: Hard ping reaches 95% of full width');}
// ---- Telephone cards on the FX page ----
{const {TELEPHONE_CARDS,cardChange,cardRemove}=require('/tmp/t/fxCards.js');
 ok(TELEPHONE_CARDS.length>=3&&TELEPHONE_CARDS.some(c=>!c.pro),'telephone: cards exist and at least one is free');
 ok(TELEPHONE_CARDS.every(c=>c.kind==='effect'&&c.id==='eq'&&c.presets.eq==='Telephone'&&c.levels.eq>0&&c.levels.eq<=100),'telephone: every card uses the EQ Telephone preset');
 const t={effects:defaultEffects(),fxCards:[{id:'eq',name:'Clarity EQ',kind:'effect',strength:100,levels:{eq:50},presets:{eq:'Vocal clarity'}}]};
 const c=TELEPHONE_CARDS[0],r=cardChange(t,c);
 ok(r.over.effects.eq.enabled&&r.over.effects.eq.preset==='Telephone'&&r.over.effects.eq.amount===45,'telephone: tapping the card switches the EQ to Telephone at the card level');
 ok(r.over.fxCards.length===1&&r.over.fxCards[0].name==='Telephone','telephone: replaces the other EQ card');
 ok(r.over.manualFx.includes('eq'),'telephone: EQ is marked as set by hand (Auto Balance will not overwrite it)');
 ok(cardChange(t,{...c,strength:50}).over.effects.eq.amount===22.5,'telephone: strength slider scales how far the band closes');
 const off=cardRemove({...t,...r.over},c);ok(off.over.effects.eq.enabled===false&&off.over.fxCards.length===0,'telephone: Remove switches it off');
 // audio graph: 2 high-pass + 2 low-pass + 1 mid peak, band edges follow the level
 for(const[lvl,hp,lp]of[[25,425,4500],[45,525,3940],[100,800,2400]]){
  const f=defaultEffects();for(const e of Object.keys(f))f[e].enabled=false;f.eq={...f.eq,enabled:true,preset:'Telephone',amount:lvl,mix:100};
  const made=[],ob=ctx.createBiquadFilter;ctx.createBiquadFilter=()=>{const n=ob();made.push(n);return n};connectTrackEffects(ctx,ctx.createGain(),f,0,[]);ctx.createBiquadFilter=ob;
  const hps=made.filter(n=>n.type==='highpass'),lps=made.filter(n=>n.type==='lowpass'),pk=made.filter(n=>n.type==='peaking');
  ok(hps.length===2&&lps.length===2&&pk.length===1,`telephone @${lvl}: 2 high-pass + 2 low-pass + 1 mid peak`);
  ok(Math.abs(hps[0].frequency.value-hp)<1&&Math.abs(lps[0].frequency.value-lp)<1,`telephone @${lvl}: band ${hps[0].frequency.value.toFixed(0)} Hz to ${lps[0].frequency.value.toFixed(0)} Hz`)}}
{const{stop}=build('lofitape',{});ok(stop.length===3&&stop.every(s=>s.started===0),'lofitape: wow + flutter LFOs + hiss all started and stoppable');ok(stop.some(s=>s.loop===true&&s.buffer&&s.buffer.length===96000),'lofitape: hiss bed loops (2 s)');}
{const{stop,src,out}=build('vinyl',{});ok(stop.length===1&&stop[0].loop&&stop[0].buffer.length===192000,'vinyl: crackle bed loops (4 s)');const d=stop[0].buffer.getChannelData(0);let pk=0,nz=0;for(let i=0;i<d.length;i++){pk=Math.max(pk,Math.abs(d[i]));if(Math.abs(d[i])>.1)nz++}ok(pk<=1.0&&pk>.1&&nz>100,`vinyl: crackle has pops (peak ${pk.toFixed(2)}, ${nz} loud samples) and never exceeds 1.0`);ok(src.outs.length>=1&&reach(src,out),'vinyl: dry path untouched');}
{const{stop}=build('lofitape',{});const h=stop.find(s=>s.loop).buffer.getChannelData(0);let pk=0;for(const v of h)pk=Math.max(pk,Math.abs(v));ok(pk<=1,'hiss bed within [-1,1]')}
{const fx=defaultEffects();for(const e of Object.keys(fx))fx[e].enabled=false;fx.bitcrusher={...fx.bitcrusher,enabled:true,preset:'Crunch',amount:100};const sh=[];const orig=ctx.createWaveShaper;ctx.createWaveShaper=()=>{const n=orig();sh.push(n);return n};connectTrackEffects(ctx,ctx.createGain(),fx,0,[]);ctx.createWaveShaper=orig;
 const c=sh[0].curve,lv=new Set(Array.from(c).map(v=>v.toFixed(5)));ok(lv.size<=33&&lv.size>=3,`bitcrusher: Crunch@100 quantises to ${lv.size} levels (2 bits)`);ok(Math.abs(c[0]+1)<1e-6&&Math.abs(c[c.length-1]-1)<1e-6,'bitcrusher: curve reaches ±1 (no level drop)');}
{const{stop}=build('sweepLow',{});ok(stop.length===1,'filtersweep: one LFO');}
{const{stop}=build('ringRobot',{});ok(stop.length===1&&stop[0].frequency.value>=40&&stop[0].frequency.value<=150,`ringmod: Robot voice carrier ${stop[0].frequency.value.toFixed(0)} Hz`);}
// ---- wet-path audit: at mix 100 the dry branch is muted, so signal must reach the output THROUGH the effect ----
// (the plain reachability check above passes via the dry branch and cannot see a filter that is never connected to its output gain,
//  which silences the whole track at mix 100 - this is how autowah shipped without a F -> make-up gain link)
{const live=(from,to,seen=new Set())=>{if(from===to)return true;if(seen.has(from))return false;seen.add(from);
  return from.outs.some(o=>!(o.kind==='gain'&&o.gain.value===0&&o.gain.inputs.length===0)&&live(o,to,seen))};
 let audited=0;
 for(const k of Object.keys(defaultEffects())){if(k==='pitch')continue;
  for(const pr of (EFFECT_PRESETS[k]||[defaultEffects()[k].preset])){
   const fx=defaultEffects();for(const e of Object.keys(fx))fx[e].enabled=false;fx[k]={...fx[k],enabled:true,preset:pr,mix:100};
   const src=ctx.createGain();let out;try{out=connectTrackEffects(ctx,src,fx,0,[])}catch(e){ok(false,`wet path ${k}/${pr} threw ${e.message}`);continue}
   audited++;if(!live(src,out))ok(false,`wet path ${k}/${pr}: no signal reaches the output at mix 100 (dry muted) - track would go silent`);
  }}
 ok(audited>60,`wet-path audit covered ${audited} effect/preset combinations`);}
// ---- defaults: nothing is on until the user picks it ----
{const d=defaultEffects();const on=Object.entries(d).filter(([,e])=>e.enabled).map(([k])=>k);
 ok(on.length===0,'defaults: every effect is off'+(on.length?` (still on: ${on.join(', ')})`:''));
 const src=ctx.createGain();ok(connectTrackEffects(ctx,src,d,0,[])===src,'defaults: signal path is untouched (no effect nodes are inserted)');
 // "picking" an effect writes the same state addEffect() does ({...defaultEffects()[key], enabled:true}); it must change the graph
 for(const k of Object.keys(d)){if(k==='pitch')continue;const fx=defaultEffects();fx[k]={...fx[k],enabled:true};const s2=ctx.createGain();const o2=connectTrackEffects(ctx,s2,fx,0,[]);
  ok(o2!==s2&&reach(s2,o2),`picking ${k} puts it in the chain`)}}
// ---- pitch maths ----
ok(Math.abs(voiceSemitones('Super high',0)-5)<1e-9&&Math.abs(voiceSemitones('Super high',100)-19)<1e-9,'voiceSemitones: Super high spans +5..+19 st');
ok(Math.abs(voiceSemitones('Baby voice',100)-10)<1e-9&&voiceSemitones('Behind you',100)===0,'voiceSemitones: Baby +3..+10, Behind you 0');
ok(voiceSemitones('Super high',NaN)===5,'voiceSemitones: NaN amount is safe');
{const e=defaultEffects();const base=trackRate({pitchSemitones:0,effects:e});e.voiceHigh={...e.voiceHigh,enabled:true,amount:100};const r=trackRate({pitchSemitones:0,effects:e});ok(base===1&&Math.abs(r-Math.pow(2,19/12))<1e-9,`trackRate: Super high@100 = x${r.toFixed(3)}`);
 e.voiceHigh.enabled=false;e.voiceBehind={...e.voiceBehind,enabled:true,amount:100};ok(trackRate({pitchSemitones:0,effects:e})===1,'trackRate: Behind you leaves speed alone');
 e.voiceBehind.enabled=false;e.voiceHigh.enabled=true;e.voiceHigh.amount=0;e.voiceBaby={...e.voiceBaby,enabled:true,amount:0};ok(Math.abs(trackRate({pitchSemitones:0,effects:e})-Math.pow(2,8/12))<1e-9,'trackRate: Super high and Baby voice run together and add up (+5 +3 st)');
 const legacy=defaultEffects();delete legacy.voiceHigh;delete legacy.voiceBaby;delete legacy.voiceBehind;ok(trackRate({pitchSemitones:0,effects:legacy})===1,'trackRate: old clip effects without voice keys still work');}
// ---- split effects are independent: each one has its own slider and can be on together ----
{const fx=defaultEffects();for(const e of Object.keys(fx))fx[e].enabled=false;fx.voiceHigh.enabled=true;fx.voiceBehind.enabled=true;fx.voiceBehind.amount=80;fx.sweepLow.enabled=true;fx.sweepBand.enabled=true;fx.ringRobot.enabled=true;fx.ringBell.enabled=true;
 const stop=[];const s2=ctx.createGain();const o2=connectTrackEffects(ctx,s2,fx,0,stop);ok(o2!==s2&&reach(s2,o2),'several split effects on at once build one chain');
 ok(stop.length===4,`two sweeps + two ring mods = 4 oscillators (${stop.length})`);}
// ---- old projects: one shared slot with a preset moves to the matching separate effect ----
{const m=migrateEffects({voice:{enabled:true,amount:70,mix:100,preset:'Baby voice'},ringmod:{enabled:true,amount:40,mix:70,preset:'Metallic bell'},filtersweep:{enabled:false,amount:50,mix:100,preset:'Slow tide'},reverb:{enabled:true,amount:30,mix:14,preset:'Medium room'}});
 ok(!('voice' in m)&&!('ringmod' in m)&&!('filtersweep' in m),'migrate: old keys removed');
 ok(m.voiceBaby.enabled&&m.voiceBaby.amount===70&&m.voiceBaby.preset==='Baby voice','migrate: Baby voice kept with its amount');
 ok(m.ringBell.enabled&&m.ringBell.amount===40&&m.sweepTide&&!m.sweepTide.enabled,'migrate: ring mod and sweep go to their own effects');
 const legacyBehind=migrateEffects({voiceBehind:{enabled:true,amount:60,mix:100,preset:'Behind you'}});ok(legacyBehind.voiceBehind.preset==='Distant voice','migrate: old Behind you voice effect gets the unique preset label');
 ok(m.reverb.enabled&&m.reverb.amount===30,'migrate: other effects untouched');
 ok(Object.keys(migrateEffects(undefined)).length===0&&Object.keys(migrateEffects({voice:null})).length===0,'migrate: empty or bad input is safe');}
// ---- legacy clip effects (saved before these effects existed) must not crash the graph ----
{const legacy=defaultEffects();for(const k of NEW)delete legacy[k];let threw=null;try{connectTrackEffects(ctx,ctx.createGain(),legacy,0,[])}catch(e){threw=e}ok(!threw,'legacy effects object without the new keys builds fine'+(threw?': '+threw.message:''))}
// ---- auto denoise: skip clean takes, 0.28-0.58 otherwise; softer 2048/512 spectral gate keeps the voice ----
{ok(autoDenoiseStrength(-60)===null&&autoDenoiseStrength(-52.1)===null,'denoise: clean takes (< -52 dB) skip denoise completely');
 const sv=[-52,-45,-40,-30,-10].map(autoDenoiseStrength);
 ok(sv.every(v=>v>=.28-1e-9&&v<=.58+1e-9)&&sv[0]<=sv[2]&&sv[2]<=sv[4],'denoise: noisy takes get strength in 0.28-0.58, rising with noise');
 ok(autoDenoiseStrength(NaN)>=.28&&autoDenoiseStrength(NaN)<=.58,'denoise: unknown noise floor falls back inside the safe range');}
const tail=(async()=>{
 const sr=48000,len=sr*2,b=ctx.createBuffer(1,len,sr),x=b.getChannelData(0);let sd=7;const r=()=>((sd=(sd*16807)%2147483647)/2147483647)*2-1;
 for(let i=0;i<len;i++){const on=i>sr*.5&&i<sr*1.5;x[i]=.01*r()+(on?.2*Math.sin(2*Math.PI*220*i/sr)+.08*Math.sin(2*Math.PI*660*i/sr):0)}
 const out=await denoiseBuffer(ctx,b,.42),y=out.getChannelData(0);
 const rms=(a,s0,s1)=>{let e=0;for(let i=s0;i<s1;i++)e+=a[i]*a[i];return Math.sqrt(e/(s1-s0))};
 const v0=rms(x,sr*.7,sr*1.3),v1=rms(y,sr*.7,sr*1.3),n0=rms(x,sr*.05,sr*.4),n1=rms(y,sr*.05,sr*.4);
 ok(v1>=v0*.85&&v1<=v0*1.1,`denoise: sung harmonics preserved (${(20*Math.log10(v1/v0)).toFixed(2)} dB)`);
 ok(n1<n0&&n1>n0*.15,`denoise: background reduced but not gated to silence (${(20*Math.log10(n1/n0)).toFixed(1)} dB, floor keeps it natural)`);
 ok(y.every(Number.isFinite),'denoise: output finite');
})();
// ---- item 5: de-esser / compressor presets / saturation / reverb ----
{const nodesFrom=(from,seen=new Set())=>{if(seen.has(from))return seen;seen.add(from);from.outs.forEach(o=>o instanceof N&&nodesFrom(o,seen));return seen};
 const only=(k,over)=>{const fx=defaultEffects();for(const e of Object.keys(fx))fx[e].enabled=false;fx[k]={...fx[k],enabled:true,...over};const src=ctx.createGain();connectTrackEffects(ctx,src,fx,0,[]);return [...nodesFrom(src)]};
 // compressor presets: shallow thresholds, spec'd ratio/attack/release
 const SPEC={'Pop':[-18,2.5,.018,.16],'Gentle':[-18,2.5,.018,.16],'Vocal':[-20,3.5,.012,.11],'Moderate':[-20,3.5,.012,.11],'Rap':[-22,4.5,.018,.08],'Parallel Compression':[-30,8,.004,.12],'Blasted':[-24,6,.008,.075]};
 for(const [pr,[thr,ratio,att,rel]] of Object.entries(SPEC)){
  const c=only('compressor',{preset:pr,amount:50}).find(n=>n.kind==='comp');
  ok(c&&Math.abs(c.threshold.value-thr)<1e-6&&Math.abs(c.attack.value-att)<1e-9&&Math.abs(c.release.value-rel)<1e-9&&Math.abs(c.ratio.value-ratio)<1e-6,`compressor ${pr}: thr ${thr} dB, att ${att*1000} ms, rel ${rel*1000} ms`);
  const deep=only('compressor',{preset:pr,amount:100}).find(n=>n.kind==='comp');
  ok(deep.threshold.value>=-40,`compressor ${pr} at amount 100 never clamps below -40 dB (${deep.threshold.value.toFixed(1)})`);
 }
 const par=only('compressor',{preset:'Parallel Compression',amount:50}),gains=par.filter(n=>n.kind==='gain'&&n.gain&&n.gain.value>0&&n.gain.value<1).map(n=>n.gain.value);
 ok(par.some(n=>n.kind==='delay'&&Math.abs(n.delayTime.value-.006)<1e-9)&&gains.some(g=>Math.abs(g-.35)<1e-6)&&gains.some(g=>Math.abs(g-.65)<1e-6),'Parallel Compression: 35% wet / 65% dry with a 6 ms aligned dry path');
 ok(only('compressor',{preset:'Blasted',amount:50}).some(n=>n.kind==='shaper'&&n.curve),'Blasted: soft saturation stage after the compressor');
 // de-esser: threshold -18..-12 dB, band-limited, no inverted crossover, aligned delays
 for(const [a,thr] of [[0,-12],[50,-15],[100,-18]]){const d=only('deesser',{amount:a}),c=d.find(n=>n.kind==='comp');ok(c&&Math.abs(c.threshold.value-thr)<1e-6,`de-esser amount ${a}: threshold ${thr} dB`)}
 {const d=only('deesser',{amount:50,preset:'Soft S control'}),bp=d.filter(n=>n.kind==='biquad'&&n.type==='bandpass'),dl=d.filter(n=>n.kind==='delay');
  ok(bp.length===1&&bp[0].frequency.value>=5500&&bp[0].frequency.value<=8500,'de-esser: one sibilance band-pass inside 5.5-8.5 kHz');
  ok(dl.length===2&&dl.every(n=>Math.abs(n.delayTime.value-.006)<1e-9),'de-esser: dry and band both delayed by the compressor look-ahead (phase-aligned)');
  ok(d.filter(n=>n.kind==='biquad'&&(n.type==='lowpass'||n.type==='highpass')).length===0,'de-esser: no Q=0.5 crossover filters');}
 // warm tape: no 7 kHz -3.5 dB shelf; 13 kHz -0.8 dB only; exact unity small-signal gain
 {const d=only('saturation',{preset:'Warm tape',amount:18}),sh=d.filter(n=>n.kind==='biquad'&&n.type==='highshelf');
  ok(sh.length===1&&sh[0].frequency.value===13000&&Math.abs(sh[0].gain.value+.8)<1e-9,'Warm tape: only a -0.8 dB shelf above 13 kHz (the 7 kHz -3.5 dB cut is gone)');
  const w=d.find(n=>n.kind==='shaper'),g=w.outs[0];const x1=.01,i1=Math.round((x1+1)*(w.curve.length-1)/2),i0=Math.round((-x1+1)*(w.curve.length-1)/2),sl=(w.curve[i1]-w.curve[i0])/(2*x1);
  ok(Math.abs(sl*g.gain.value-1)<.03,`Warm tape: small-signal gain through shaper + compensation = ${(sl*g.gain.value).toFixed(3)} (unity)`);
  ok(Math.abs(w.curve[Math.round((.05+1)*(w.curve.length-1)/2)]+w.curve[Math.round((-.05+1)*(w.curve.length-1)/2)])>1e-4,'Warm tape: asymmetric curve (even harmonics)');}
 // reverb: pre-delay / decay per spec, 330 Hz bus high-pass
 const imp=(pr)=>{const c=only('reverb',{preset:pr,amount:50}).find(n=>n.kind==='conv');return c.buffer};
 for(const [pr,pre] of [['Small club',.025],['Medium room',.035],['Large hall',.048],['Cathedral',.055]]){const b=imp(pr),d=b.getChannelData(0),first=d.findIndex(v=>Math.abs(v)>1e-9);ok(first>=Math.floor(pre*48000)-1&&first<Math.floor(pre*48000)+4,`reverb ${pr}: first energy at ${(first/48*1).toFixed(1)} ms (pre-delay ${pre*1000} ms)`)}
 {const hp=only('reverb',{preset:'Small club',amount:50}).filter(n=>n.kind==='biquad'&&n.type==='highpass');ok(hp.length===1&&hp[0].frequency.value===330,'reverb bus high-pass is 330 Hz')}
}
tail.then(()=>{console.log(fails?`\n${fails} FAILED`:'\nall passed');process.exit(fails?1:0)});

