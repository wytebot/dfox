// Run: npm run test:automation   (compiles src/automation.ts to /tmp/t first)
const assert=require('assert');
const {valueAt,normalizePoints,normalizeAutomation,scheduleLane,hasAutomation}=require('/tmp/t/automation.js');
// interpolation + hold at both ends
const pts=[{t:1,v:0},{t:3,v:1}];
assert.strictEqual(valueAt(pts,0,.5),0);assert.strictEqual(valueAt(pts,2,.5),.5);assert.strictEqual(valueAt(pts,9,.5),1);assert.strictEqual(valueAt([],2,.7),.7);
// normalize: sort, clamp to range, drop junk, merge duplicates
const n=normalizePoints('volume',[{t:2,v:5},{t:1,v:-1},{t:'x',v:1},null,{t:2.0004,v:.4}]);
assert.deepStrictEqual(n,[{t:1,v:0},{t:2,v:.4}]);
assert.deepStrictEqual(normalizePoints('pan',[{t:0,v:-3}]),[{t:0,v:-1}]);
assert.strictEqual(normalizeAutomation({volume:[],pan:'bad'}),undefined);
assert.strictEqual(hasAutomation({automation:{pan:[{t:0,v:0}]}}),true);assert.strictEqual(hasAutomation({}),false);
// scheduling on a recording mock AudioParam: start at t=2 s of a lane that ramps 0->1 over 1..3 s, heard at ctx time 10
const ev=[];const p={cancelAndHoldAtTime:t=>ev.push(['hold',t]),cancelScheduledValues:t=>ev.push(['cancel',t]),setValueAtTime:(v,t)=>ev.push(['set',v,t]),linearRampToValueAtTime:(v,t)=>ev.push(['ramp',v,t])};
scheduleLane(p,[{t:1,v:0},{t:3,v:1},{t:5,v:.5}],v=>v*2,2,10,sec=>10+(sec-2));
assert.deepStrictEqual(ev,[['hold',10],['set',1,10],['ramp',2,11],['ramp',1,13]]);
console.log('automation tests passed');
