const p = require('./plugins.js');
const SR = 48000; let fail = 0;
const check = (name, ok, detail) => { console.log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + detail : '')); if (!ok) fail++; };
const close = (a, b, tol) => Math.abs(a - b) <= tol;

// Bypass: amount 0 gives 0 dB everywhere
for (const plug of p.VOCAL_PLUGINS) {
  for (const hz of [100, 280, 1000, 3200, 11000, 16000]) {
    const db = plug.responseDb(0, hz, SR);
    if (!close(db, 0, 1e-9)) { check(`${plug.id} bypass @${hz}`, false, db); }
  }
  check(`${plug.id} bypass is flat`, true);
}

// Mud cut: about -3 dB at 280 Hz at full amount, near 0 well above and below
const mc = p.mudCut.responseDb(1, 280, SR);
check('mudCut centre ≈ -3 dB', close(mc, -3, 0.05), mc.toFixed(3));
check('mudCut leaves 3 kHz nearly untouched', Math.abs(p.mudCut.responseDb(1, 3000, SR)) < 0.3, p.mudCut.responseDb(1, 3000, SR).toFixed(3));
check('mudCut is a cut, never a boost', p.mudCut.responseDb(1, 280, SR) <= 0);

// Presence: about +3 dB at 3.2 kHz, flat at 80 Hz
const pr = p.presence.responseDb(1, 3200, SR);
check('presence centre ≈ +3 dB', close(pr, 3, 0.05), pr.toFixed(3));
check('presence leaves 80 Hz nearly untouched', Math.abs(p.presence.responseDb(1, 80, SR)) < 0.3);

// Air: high shelf, ~+3 dB well above 11 kHz, ~0 dB at 1 kHz
const hi = p.air.responseDb(1, 20000, SR);
check('air shelf reaches ≈ +3 dB at 20 kHz', hi > 2.5 && hi <= 3.05, hi.toFixed(3));
check('air leaves 1 kHz flat', Math.abs(p.air.responseDb(1, 1000, SR)) < 0.2, p.air.responseDb(1, 1000, SR).toFixed(3));

// Scaling: half amount gives roughly half the dB at the centre frequency
const half = p.presence.responseDb(0.5, 3200, SR);
check('amount scales gain linearly in dB (0.5 → ≈ +1.5 dB)', close(half, 1.5, 0.1), half.toFixed(3));

// Stability: all coefficients finite at every amount and sample rate
let finite = true;
for (const plug of p.VOCAL_PLUGINS) for (const a of [0, 0.25, 0.5, 1]) for (const sr of [44100, 48000, 96000])
  for (const hz of [20, 280, 3200, 11000, sr / 2 - 1]) if (!Number.isFinite(plug.responseDb(a, hz, sr))) finite = false;
check('all responses finite across amounts and sample rates', finite);

// Out-of-range amounts are clamped, not exploding
check('amount >1 is clamped to full', close(p.presence.responseDb(5, 3200, SR), p.presence.responseDb(1, 3200, SR), 1e-9));
check('NaN amount is treated as bypass', close(p.presence.responseDb(NaN, 3200, SR), 0, 1e-9));

console.log(fail ? `\n${fail} FAILED` : '\nall plugin math tests passed');
process.exit(fail ? 1 : 0);
