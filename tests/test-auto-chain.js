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
  check('other chain steps still apply next to a manual change', out.reverb.amount === 22 && out.eq.amount === 50);
}
// Adjustments shift amounts; they do not exceed 0-100
{
  const out = C.applyChain(base, chain, [], {eq: 40, deesser: -90});
  check('offset shifts EQ amount (50 + 40)', out.eq.amount === 90, out.eq.amount);
  check('offset is clamped at 0', out.deesser.amount === 0 && out.deesser.enabled === false, out.deesser.amount);
}
// Auto-mix vocal settings
{
  const out = C.applyChain(base, chain, []);
  const d = out.deesser, b = out.eq.bands;
  check('de-esser: 7500 Hz, -26 dB threshold, 4 dB reduction', d.freqHz === 7500 && d.thresholdDb === -26 && d.reductionDb === 4);
  check('EQ is parametric with 160/240/500/5k/8k/15k bands', out.eq.preset === 'Parametric' && b.map(x => x.freq).join() === '160,240,500,5000,8000,15000');
  check('500 Hz and 240 Hz are cuts, 5 kHz and 15 kHz are lifts', b[2].gain < 0 && b[1].gain < 0 && b[3].gain > 0 && b[5].gain > 0);
  check('every chain uses the two-stage Vocal leveler compressor', C.AUTO_CHAINS.every(c => { const st = c.steps.find(x => x.key === 'compressor'); return st && st.preset === 'Vocal leveler' && st.amount >= 70 }));
  check('every chain has a leveler amount', C.AUTO_CHAINS.every(c => c.levelAmount >= 70 && c.levelAmount <= 100));
  check('every chain adds vocal gain', C.AUTO_CHAINS.every(c => c.vocalGainDb === 3));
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
