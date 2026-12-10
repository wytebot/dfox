// Auto chains must tune 100% wet (blending an untuned dry copy comb-filters); naturalness comes from strength + retune speed.
const {AUTO_CHAINS}=require('/tmp/t/autoChain.js');let fail=0;
for(const c of AUTO_CHAINS){const ok=c.tuneMix===1&&c.strength>=55&&c.strength<=95&&c.retuneMs>=2&&c.retuneMs<=60;console.log(ok?'PASS':'FAIL',`${c.id}: mix ${c.tuneMix}, strength ${c.strength}%, retune ${c.retuneMs} ms`);if(!ok)fail++}
console.log(fail?`${fail} FAILED`:'autochain tune tests passed');process.exit(fail?1:0);
