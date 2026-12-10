// Run after compiling src/autoChain.ts to /tmp/t (src/audio.ts is type-only here, so it is not needed at runtime).
const C = require('/tmp/t/autoChain.js');
let fail = 0;
const check = (n, ok, d) => { console.log((ok ? 'PASS ' : 'FAIL ') + n + (d !== undefined ? ' — ' + d : '')); if (!ok) fail++; };
const eff = (amount = 0, enabled = false) => ({enabled, amount, mix: 100, preset: 'base'});
const base = {};
for (const k of ['highpass','gate','compressor','eq','deesser','saturation','reverb','echo','stereo','bass','pitch','limiter','chorus','flanger','phaser','tremolo']) base[k] = eff(10, true);
const chain = C.chainFor(C.DEFAULT_CHAIN_ID);

check('default chain is Smooth Afrobeats', chain.name === 'Smooth Afrobeats');
check('stages are in the stated order', C.STAGE_ORDER.join(' > ') === 'clean > tune > compress > sweeten > space');
check('every step belongs to a known stage', C.AUTO_CHAINS.every(c => c.steps.every(s => C.STAGE_ORDER.includes(s.stage))));
const hpAmount = chain.steps.find(s => s.key === 'highpass').amount;
check('high-pass is 80 Hz (60 + 0.95 x amount)', Math.abs(60 + hpAmount * 0.95 - 80) < 1, (60 + hpAmount * 0.95).toFixed(1) + ' Hz');

// No manual overrides: every chain step is applied
{
  const out = C.applyChain(base, chain, []);
  const ok = chain.steps.every(s => out[s.key].amount === s.amount + 0 && out[s.key].enabled === (s.amount > 0));
  check('no manual changes: each chain step sets its amount', ok);
}
// Manual override: a hand-set effect keeps its value; the rest still follow the chain
{
  const manualState = {enabled: true, amount: 90, mix: 100, preset: 'mine'};
  const b = {...base, compressor: manualState};
  const out = C.applyChain(b, chain, ['compressor']);
  check('manual compressor is not overwritten', out.compressor === manualState);
  check('other chain steps still apply next to a manual change', out.reverb.amount === 22 && out.eq.amount === 62);
}
// Adjustments shift amounts; they do not exceed 0-100
{
  const out = C.applyChain(base, chain, [], {eq: 40, deesser: -90});
  check('brightness offset shifts EQ up', out.eq.amount === 100, out.eq.amount);
  check('offset is clamped at 0', out.deesser.amount === 0 && out.deesser.enabled === false, out.deesser.amount);
}
// Wet effects get the same blend as the panel slider; dry ones stay at 100
{
  const out = C.applyChain(base, chain, []);
  check('reverb blend follows the slider mapping (22 → 33.5, rounded)', out.reverb.mix === Math.round(22 * 1.25 + 6), out.reverb.mix);
  check('dry effects keep mix 100', out.compressor.mix === 100);
}
// Amount 0 switches an effect off without deleting its state
{
  const rap = C.chainFor('smooth-rap-drill');
  const out = C.applyChain(base, rap, []);
  check('echo at 0 is switched off', out.echo.enabled === false && out.echo.amount === 0);
}
// Untouched effects that are not in the chain are left alone
{
  const out = C.applyChain(base, chain, []);
  check('effects outside the chain are untouched', out.bass === base.bass && out.pitch === base.pitch);
}
// Base is not mutated
{
  const before = JSON.stringify(base);
  C.applyChain(base, chain, ['eq'], {eq: 5});
  check('input state is not mutated', JSON.stringify(base) === before);
}

console.log(fail ? `\n${fail} FAILED` : '\nall auto-chain tests passed');
process.exit(fail ? 1 : 0);
