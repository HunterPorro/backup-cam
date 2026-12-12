// Turning what the two models see into one warning zone.
// Scores are 0→1 "how close does this look". They are estimates from a single
// camera picture, not measurements, and the UI says so.

import { corridorOverlap, depthFraction, DEFAULT_CALIBRATION, BANDS } from './corridor.js';

export const ZONE_RANK = Object.freeze({ off: 0, clear: 1, close: 2, stop: 3 });

/** Objects COCO-SSD knows but that are never an obstacle behind a car. */
export const IGNORED_CLASSES = new Set(['tv', 'laptop', 'cell phone', 'book', 'clock', 'remote', 'keyboard', 'mouse']);

/** Sensitivity 0→100 (50 = default) shifts both thresholds by up to ±0.15. */
export function thresholds(sensitivity = 50) {
  const shift = ((sensitivity - 50) / 50) * 0.15;
  return { close: 0.5 - shift, stop: 0.78 - shift };
}

export function zoneFor(score, th) {
  return score >= th.stop ? 'stop' : score >= th.close ? 'close' : 'clear';
}

/** 0 when just inside CLOSE, 1 at the STOP line. Drives beep speed. */
export function closenessFor(score, th) {
  return Math.min(1, Math.max(0, (score - th.close) / (th.stop - th.close)));
}

/** Default thresholds: what the guide-line bands mean at standard sensitivity. */
const BASE = thresholds(50);

/**
 * Score for where something touches the ground, read off the guide lines, so
 * the colours on screen and the warning agree: crossing into the yellow band
 * scores exactly CLOSE and into the red band exactly STOP (at standard
 * sensitivity). `frac` is 0 at the bumper and 1 at the horizon.
 */
export function positionScore(frac) {
  const f = Math.min(1, Math.max(0, frac));
  if (f >= BANDS.close) return BASE.close * (1 - f) / (1 - BANDS.close);
  if (f >= BANDS.stop) return BASE.close + (BASE.stop - BASE.close) * (BANDS.close - f) / (BANDS.close - BANDS.stop);
  return BASE.stop + (1 - BASE.stop) * (BANDS.stop - f) / BANDS.stop;
}

/**
 * Score detector boxes. `preds` are COCO-SSD results in pixels; frame size
 * converts them to normalised coords.
 * Near things reach lower in the frame and look bigger; things outside the
 * corridor count for a bit over half.
 */
export function scoreObjects(preds, frameW, frameH, { sensitivity = 50, cal = DEFAULT_CALIBRATION } = {}) {
  const th = thresholds(sensitivity);
  const out = [];
  let best = 0;
  for (const p of preds || []) {
    if (IGNORED_CLASSES.has(p.class)) continue;
    const x = p.bbox[0] / frameW, y = p.bbox[1] / frameH, w = p.bbox[2] / frameW, h = p.bbox[3] / frameH;
    const bottom = Math.min(1, y + h);
    const inPath = corridorOverlap(x, w, bottom, cal) > 0.2;
    // where it meets the ground matters most; sheer size catches things the
    // box bottom misreads, like a car filling the frame
    let score = Math.max(positionScore(depthFraction(bottom, cal)), Math.min(1, h * 1.15), Math.min(1, Math.sqrt(w * h) * 1.1));
    if (bottom < cal.horizon) score *= 0.6; // above the guide lines: far away
    if (!inPath) score *= 0.55;
    score = Math.min(1, score);
    out.push({ cls: p.class, confidence: +p.score.toFixed(2), box: [x, y, w, h], inPath, score: +score.toFixed(3), zone: zoneFor(score, th) });
    best = Math.max(best, score);
  }
  out.sort((a, b) => b.score - a.score);
  return { best, objects: out };
}

/**
 * Depth model output → score. `ratio` compares how near the corridor looks
 * against the ground right behind the bumper: ~0.3–0.6 on open ground, →1 when
 * something stands in the path as near as the bumper-area ground.
 */
export function scoreDepth(ratio) {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 0;
  return Math.min(1, Math.max(0, (ratio - 0.35) / 0.65));
}

/**
 * Smooths the zone so it doesn't flicker between frames:
 * escalates instantly (safety first), relaxes only after things have stayed
 * calmer for `holdMs`. The clock is injected so tests can drive time.
 */
export class ZoneFilter {
  constructor({ holdMs = 700, now = () => performance.now() } = {}) {
    this.holdMs = holdMs; this.now = now;
    this.zone = 'off'; this.closeness = 0; this.holdUntil = 0;
  }
  reset() { this.zone = 'off'; this.closeness = 0; this.holdUntil = 0; }
  /** Feed the fused score; returns { zone, closeness, changed }. */
  update(score, th) {
    const t = this.now();
    const z = zoneFor(score, th), k = closenessFor(score, th);
    const prev = this.zone;
    if (ZONE_RANK[z] >= ZONE_RANK[this.zone]) {
      this.zone = z; this.closeness = k; this.holdUntil = t + this.holdMs;
    } else if (t > this.holdUntil) {
      this.zone = z; this.closeness = k; this.holdUntil = t + this.holdMs;
    } else {
      // holding a higher zone: let closeness ease down, never jump
      this.closeness = Math.max(this.closeness * 0.9, k);
    }
    return { zone: this.zone, closeness: this.closeness, changed: prev !== this.zone };
  }
}

/**
 * Pick the more cautious of the two sources. A depth answer about a frame
 * that's more than 1.5 s old is useless while reversing, so it's ignored.
 */
export function fuseScores({ mode = 'both', objectScore = 0, depthScore = 0, depthAgeMs = Infinity, depthSlow = false }) {
  if (mode === 'off') return 0;
  const obj = mode === 'depth' ? 0 : objectScore;
  const dep = mode === 'objects' || depthSlow || depthAgeMs > 1500 ? 0 : depthScore;
  return Math.max(obj, dep);
}
