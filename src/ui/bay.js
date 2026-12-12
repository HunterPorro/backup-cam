// Bay 14: the landing page's one illustration. A car reverses into a parking
// space while the readout counts the distance down, the way the Screen phone
// does: clear, then close with quicker beeps, then STOP.
// The motion itself is baked into CSS keyframes (styles/bay-keyframes.css,
// made by tools/gen_bay.py), so it runs on the compositor. This only starts
// it while the home view is showing and the drawing is on screen.

import { $ } from './dom.js';

export function initBay() {
  const fig = $('#bay');
  if (!fig) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let homeShowing = true, onScreen = false;
  const sync = () => fig.classList.toggle('run', homeShowing && onScreen && !still.matches);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(fig);
  }
  document.addEventListener('viewchange', (e) => { homeShowing = e.detail === 'v-home'; sync(); });
  still.addEventListener?.('change', sync);
}
