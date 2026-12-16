const Module=require('module'),path=require('path'),orig=Module._resolveFilename;
Module._resolveFilename=function(req,...a){if(req.startsWith('@capacitor/')||req==='meyda')return path.join(__dirname,'stub.cjs');return orig.call(this,req,...a)};
global.window=global;global.navigator={userAgent:'node'};
const {scheduleClipFade}=require('/tmp/dfox-fade-test/audio.js');
let fails=0;const ok=(v,m)=>{if(!v){fails++;console.error('FAIL',m)}else console.log('ok  ',m)};
class Param{constructor(){this.events=[]}setValueAtTime(v,t){this.events.push(['set',v,t])}linearRampToValueAtTime(v,t){this.events.push(['ramp',v,t])}}
const gain=()=>({gain:new Param()});const clip={id:'fade-test',buffer:{duration:4,length:192000,sampleRate:48000},fadeInMs:1000,fadeOutMs:500};
{const n=gain();scheduleClipFade(n,clip,2,6,1);ok(n.gain.events.some(e=>e[0]==='set'&&e[1]===0&&e[2]===2),'fade-in starts at clip timeline start');ok(n.gain.events.some(e=>e[0]==='ramp'&&e[1]===1&&e[2]===3),'fade-in reaches unity at configured duration');ok(n.gain.events.some(e=>e[0]==='set'&&e[1]===1&&e[2]===5.5),'fade-out holds unity until configured tail');ok(n.gain.events.some(e=>e[0]==='ramp'&&e[1]===0&&e[2]===6),'fade-out reaches silence at clip end')}
{const n=gain();scheduleClipFade(n,clip,10,14,2,0.5);ok(n.gain.events.some(e=>e[0]==='set'&&e[1]===.5&&e[2]===10),'seeked playback resumes at correct fade-in envelope value');ok(n.gain.events.some(e=>e[0]==='ramp'&&e[1]===0&&e[2]===11.5),'playback-rate changes scale fade timing correctly')}
{const n=gain();scheduleClipFade(n,clip,20,20.2,1,3.8);ok(n.gain.events.some(e=>e[0]==='set'&&Math.abs(e[1]-.4)<1e-9),'seeked playback resumes at the correct fade-out envelope value')}
{const n=gain();scheduleClipFade(n,{...clip,fadeInMs:0,fadeOutMs:0},0,4,1);ok(n.gain.events.length===0,'zero-length fades leave the signal unchanged')}
console.log(fails?`${fails} failed`:'all fade tests passed');process.exit(fails?1:0);
