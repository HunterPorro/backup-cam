// Beep pattern for a zone, the way car parking sensors do it:
// silent when clear, beeps that speed up and rise in pitch through CLOSE,
// one solid tone at STOP. Returns a plan the audio layer just plays.

export const CADENCE = Object.freeze({
  slowestGapMs: 680,  // just inside CLOSE
  fastestGapMs: 140,  // right before STOP
  beepMs: 70,
  lowHz: 1050,
  highHz: 1450,
  stopHz: 1500,
});

const ease = (k) => 1 - (1 - k) * (1 - k); // ease-out: speeds up early, feels urgent

export function cadenceFor(zone, closeness = 0, c = CADENCE) {
  const k = Math.min(1, Math.max(0, closeness));
  if (zone === 'stop') return { kind: 'solid', hz: c.stopHz };
  if (zone === 'close') {
    const e = ease(k);
    return {
      kind: 'pulse',
      gapMs: Math.round(c.slowestGapMs - (c.slowestGapMs - c.fastestGapMs) * e),
      beepMs: c.beepMs,
      hz: Math.round(c.lowHz + (c.highHz - c.lowHz) * k),
    };
  }
  return { kind: 'silent' };
}

/** Vibration pattern (Android) when the zone gets more urgent. */
export function hapticFor(prevZone, zone) {
  const rank = { off: 0, clear: 1, close: 2, stop: 3 };
  if (rank[zone] <= rank[prevZone]) return null;
  if (zone === 'stop') return [90, 60, 90, 60, 160];
  if (zone === 'close') return [40];
  return null;
}
