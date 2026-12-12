// Night view. The Screen samples a tiny copy of each frame; when the picture is
// dark it brightens it and tells the driver the warnings are less reliable.
// Hysteresis keeps it from flickering at dusk or under a streetlight.

/** Mean luma (Rec. 601) of RGBA pixels, 0→1. Samples every `step`-th pixel. */
export function meanLuma(rgba, step = 4) {
  let sum = 0, n = 0;
  for (let i = 0; i < rgba.length; i += 4 * step) {
    sum += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    n++;
  }
  return n ? sum / n / 255 : 0;
}

export class NightDetector {
  constructor({ enterBelow = 0.16, exitAbove = 0.24, smoothing = 0.2 } = {}) {
    this.enterBelow = enterBelow; this.exitAbove = exitAbove; this.smoothing = smoothing;
    this.level = null; this.night = false;
  }
  /** Feed one luma reading; returns whether night view should be on. */
  update(luma) {
    this.level = this.level == null ? luma : this.level + (luma - this.level) * this.smoothing;
    if (!this.night && this.level < this.enterBelow) this.night = true;
    else if (this.night && this.level > this.exitAbove) this.night = false;
    return this.night;
  }
}

/** CSS filter for the video. Stronger lift the darker it is. */
export function nightFilter(level) {
  const lift = Math.min(1, Math.max(0, (0.24 - (level ?? 0.24)) / 0.2));
  const b = (1.25 + lift * 0.75).toFixed(2), c = (1.08 + lift * 0.12).toFixed(2), s = (0.9 - lift * 0.4).toFixed(2);
  return `brightness(${b}) contrast(${c}) saturate(${s})`;
}
