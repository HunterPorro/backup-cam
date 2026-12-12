// The driving corridor: the path the car's bumper sweeps as it reverses
// straight back, drawn as guide lines. Everything is in normalised video
// coordinates: x 0→1 left→right, y 0→1 top→bottom, and y = 1 is the strip of
// ground right behind the bumper.
//
// Every phone sits at a different height and angle, so the corridor can be
// calibrated: drag the bumper line and the far end until they match the car.

export const DEFAULT_CALIBRATION = Object.freeze({
  center: 0.5,     // x of the corridor's centre line
  nearHalf: 0.36,  // half-width at the bumper (y = 1)
  farHalf: 0.13,   // half-width at the far end
  horizon: 0.42,   // y where the guide lines stop
});

// Where the colour bands change, as a fraction of the way from bumper (0) to
// the far end (1). Red, then yellow, then green.
export const BANDS = Object.freeze({ stop: 0.28, close: 0.59 });

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Keep a stored or dragged calibration inside sane limits. */
export function sanitizeCalibration(c = {}) {
  const d = DEFAULT_CALIBRATION;
  const pick = (k) => (typeof c[k] === 'number' && Number.isFinite(c[k]) ? c[k] : d[k]);
  const nearHalf = clamp(pick('nearHalf'), 0.12, 0.5);
  return {
    center: clamp(pick('center'), 0.25, 0.75),
    nearHalf,
    farHalf: clamp(pick('farHalf'), 0.03, nearHalf - 0.02),
    horizon: clamp(pick('horizon'), 0.15, 0.75),
  };
}

/** 0 at the bumper, 1 at the far end of the guide lines. */
export function depthFraction(y, cal = DEFAULT_CALIBRATION) {
  return clamp((1 - y) / (1 - cal.horizon), 0, 1);
}

/** y for a given depth fraction (inverse of depthFraction). */
export function yAtFraction(t, cal = DEFAULT_CALIBRATION) {
  return 1 - clamp(t, 0, 1) * (1 - cal.horizon);
}

/**
 * Left and right x of the corridor at height y. The lines bow slightly
 * (quadratic ease), which matches how a wide-angle phone lens bends them.
 */
export function corridorAt(y, cal = DEFAULT_CALIBRATION) {
  const t = depthFraction(y, cal);
  const e = t * t * 0.15 + t * 0.85;
  const half = cal.nearHalf + (cal.farHalf - cal.nearHalf) * e;
  return [cal.center - half, cal.center + half];
}

/** How much of a box [x, w] overlaps the corridor at height y, 0→1. */
export function corridorOverlap(x, w, y, cal = DEFAULT_CALIBRATION) {
  const [l, r] = corridorAt(y, cal);
  const inter = Math.max(0, Math.min(x + w, r) - Math.max(x, l));
  return Math.min(1, inter / Math.max(0.01, Math.min(w, r - l)));
}

/** Points along one guide line between two depth fractions, for drawing. */
export function guidePath(side, t0, t1, cal = DEFAULT_CALIBRATION, steps = 14) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const y = yAtFraction(t0 + (t1 - t0) * (i / steps), cal);
    pts.push([corridorAt(y, cal)[side], y]);
  }
  return pts;
}

/** Mirror a calibration for a mirrored display, so dragging feels natural. */
export const mirrorX = (x, mirrored) => (mirrored ? 1 - x : x);
