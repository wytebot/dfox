/**
 * Round-trip timing for recording. When a beat plays and the mic records at the same time, the
 * phone adds delay on the way out (speaker) and on the way in (mic). The take then lands late,
 * by that amount, against what the singer heard. Calibration measures the total by playing clicks
 * and hearing them back. Pure functions here; storage helpers are guarded for non-browser use.
 */

/**
 * Find the delay between scheduled clicks and where they appear in a capture.
 * @param samples       mono capture
 * @param sr            sample rate of the capture
 * @param captureStart  AudioContext time (seconds) of capture sample 0
 * @param clickTimes    AudioContext times (seconds) the clicks were played
 */
export function estimateRoundTrip(samples: Float32Array, sr: number, captureStart: number, clickTimes: number[], searchSec = 0.45): { delaySec: number; spreadSec: number; hits: number } {
  const delays: number[] = [];
  let sum = 0, n = 0;
  for (let i = 0; i < samples.length; i += 8) { sum += Math.abs(samples[i]); n++; }
  const floor = n ? sum / n : 0;
  for (const t of clickTimes) {
    const i0 = Math.round((t - captureStart) * sr);
    const a = Math.max(0, i0 - Math.round(0.05 * sr));
    const b = Math.min(samples.length, i0 + Math.round(searchSec * sr));
    if (b - a < 8) continue;
    let peak = 0, pi = a;
    for (let i = a; i < b; i++) { const v = Math.abs(samples[i]); if (v > peak) { peak = v; pi = i; } }
    if (peak < Math.max(0.02, floor * 8)) continue;
    let on = a;
    for (let i = a; i <= pi; i++) { if (Math.abs(samples[i]) >= 0.5 * peak) { on = i; break; } }
    delays.push(on / sr + captureStart - t);
  }
  if (delays.length < 3) throw new Error('Calibration heard too few clicks. Turn the volume up and keep the phone near its speaker.');
  delays.sort((x, y) => x - y);
  const delaySec = delays[Math.floor(delays.length / 2)];
  if (delaySec < 0 || delaySec > 0.6) throw new Error('Timing measurement out of range. Try again in a quieter room.');
  return { delaySec, spreadSec: delays[delays.length - 1] - delays[0], hits: delays.length };
}

export const ROUND_TRIP_KEY = 'dfox.roundTrip.v1';

/** Stored per device (matched by user agent). Returns seconds, or undefined if not calibrated here. */
export function loadRoundTrip(): number | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(ROUND_TRIP_KEY) || 'null');
    if (v && v.ua === navigator.userAgent && Number.isFinite(v.ms) && v.ms >= 0 && v.ms <= 600) return v.ms / 1000;
  } catch { /* storage unavailable */ }
  return undefined;
}

export function saveRoundTrip(seconds: number) {
  try { localStorage.setItem(ROUND_TRIP_KEY, JSON.stringify({ ms: seconds * 1000, ua: navigator.userAgent, when: Date.now() })); } catch { /* storage unavailable */ }
}
