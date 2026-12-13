const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === './audio' && parent?.filename?.endsWith('/fxCards.js')) {
    return { retuneForStrength: n => Math.round(Math.max(4, 40 - n * .36)) };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { cardChange, cardRemove } = require('/tmp/dfox-fx-test/fxCards.js');
Module._load = originalLoad;
const state = (enabled=false) => ({enabled, amount:50, mix:100, preset:'Default'});
const track = () => ({
  effects:{pitch:state(),bass:state(),transient:state(),autopan:state(),spring:state()},
  fxBase:{pitch:state(),bass:state(),transient:state(),autopan:state(),spring:state()},
  manualFx:[],fxCards:[]
});
const bassPunch={id:'bass-punch',name:'Bass & Punch',desc:'',kind:'effect',strength:100,levels:{bass:70,transient:65},presets:{bass:'Massive deep',transient:'Punchy attack'}};
const bass={id:'bass',name:'Bass',desc:'',kind:'effect',strength:100,levels:{bass:80},presets:{bass:'Deep bass'}};
let t=track();
let a=cardChange(t,bassPunch).over;
t={...t,...a};
assert.equal(t.effects.bass.enabled,true);
assert.equal(t.effects.transient.enabled,true);
let b=cardChange(t,bass).over;
t={...t,...b};
assert.equal(t.fxCards.length,2);
assert.deepEqual(t.fxCards[0].levels,{transient:65});
assert.deepEqual(t.fxCards[1].levels,{bass:80});
assert.equal(t.effects.bass.preset,'Deep bass');
assert.equal(t.effects.transient.preset,'Punchy attack');
const removed=cardRemove(t,bass).over;
assert.equal(removed.effects.bass.enabled,false);
assert.equal(removed.fxBase.bass.enabled,false);
assert.equal(removed.effects.transient.enabled,true);
const tune={id:'tune',name:'Auto Tune',desc:'',kind:'tune',strength:70};
t=track();
t.fxBase.pitch={...state(),enabled:false};
const tuned=cardChange(t,tune).over;
assert.equal(tuned.fxBase.pitch.enabled,true);
const untuned=cardRemove({...t,...tuned},tune).over;
assert.equal(untuned.fxBase.pitch.enabled,false);

const springCard={id:'spring',name:'Spring Reverb',desc:'',kind:'effect',strength:100,mix:24,levels:{spring:55},presets:{spring:'Surf twang'}};
t=track();
const sprung=cardChange(t,springCard).over;
assert.equal(sprung.effects.spring.enabled,true);
assert.equal(sprung.effects.spring.preset,'Surf twang');
assert.equal(sprung.effects.spring.amount,55);
assert.equal(sprung.effects.spring.mix,24);
const springOff=cardRemove({...t,...sprung},springCard).over;
assert.equal(springOff.effects.spring.enabled,false);
assert.equal(springOff.fxBase.spring.enabled,false);


// Strength response: a small movement must produce a clearly audible fraction of full effect.
const strengthCard={id:'strength-test',name:'Strength test',desc:'',kind:'effect',strength:10,mix:100,levels:{spring:80},presets:{spring:'Surf twang'}};
const lowStrength=cardChange(t,strengthCard).over.effects.spring;
const midStrength=cardChange(t,{...strengthCard,strength:50}).over.effects.spring;
const fullStrength=cardChange(t,{...strengthCard,strength:100}).over.effects.spring;
assert(lowStrength.amount>=30,'10% strength should create a clearly audible effect');
assert(lowStrength.mix>=40,'10% strength should create an audible wet mix');
assert(midStrength.amount>lowStrength.amount,'effect intensity must increase with strength');
assert(fullStrength.amount===80 && fullStrength.mix===100,'100% strength must preserve full target intensity');
const zeroStrength=cardChange(t,{...strengthCard,strength:0}).over.effects.spring;
assert.equal(zeroStrength.enabled,false,'zero strength must disable the effect');

console.log('FX card base, spring reverb and shared-effect ownership tests passed');
