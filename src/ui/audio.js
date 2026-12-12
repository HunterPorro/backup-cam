// Warning sounds. The pattern itself comes from core/cadence.js; this file
// only plays it with WebAudio.
import { cadenceFor } from '../core/cadence.js';

let ctx = null, timer = null, solid = null;
let state = { zone: 'off', closeness: 0, muted: false, enabled: false };

/** Must be called from a tap: iOS only unlocks audio inside a user gesture. */
export function unlockAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* iOS 17+: plays even with the silent switch on */ }
  if (!ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) ctx = new AC(); }
  if (!ctx) return false;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  const o = ctx.createOscillator(), g = ctx.createGain();
  g.gain.value = 0.0001; o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.02);
  return true;
}

export const audioReady = () => !!ctx && ctx.state === 'running';

/** One soft-edged square-wave beep (square cuts through road noise). */
export function beep(ms = 80, hz = 1250, gain = 0.16) {
  if (!ctx) return;
  const t = ctx.currentTime, d = ms / 1000, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = hz;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.setValueAtTime(gain, t + Math.max(0.007, d - 0.012));
  g.gain.linearRampToValueAtTime(0, t + d);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + d + 0.02);
}

function stopSolid() {
  if (!solid) return;
  const { o, g } = solid; solid = null;
  try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.015); o.stop(ctx.currentTime + 0.08); } catch { /* already stopped */ }
}

function tick() {
  clearTimeout(timer);
  const plan = state.enabled && !state.muted ? cadenceFor(state.zone, state.closeness) : { kind: 'silent' };
  if (plan.kind === 'solid' && ctx) {
    if (!solid) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = plan.hz; g.gain.value = 0;
      g.gain.setTargetAtTime(0.14, ctx.currentTime, 0.01);
      o.connect(g).connect(ctx.destination); o.start(); solid = { o, g };
    }
    timer = setTimeout(tick, 100); return;
  }
  stopSolid();
  if (plan.kind === 'pulse') { beep(plan.beepMs, plan.hz); timer = setTimeout(tick, plan.gapMs); return; }
  timer = setTimeout(tick, 120);
}

/** Update what should be playing. Cheap to call every frame. */
export function setWarning(next) {
  const zoneChanged = next.zone !== undefined && next.zone !== state.zone;
  state = { ...state, ...next };
  if (zoneChanged || next.muted !== undefined || next.enabled !== undefined) tick();
}
