// Bay 14: the landing page's one illustration. A car reverses into a parking
// space while the readout counts the distance down, the same way the Screen
// phone does: clear, then close with faster beeps, then STOP.
// It only runs while the home view is showing and the drawing is on screen.

import { $ } from './dom.js';

const PX_PER_M = 125;        // drawing units per metre
const KERB = 506;            // top edge of the wheel stop
const REAR_LOCAL = 290;      // the car's rear bumper, in its own coordinates
const STOP_AT = 468;         // where the rear bumper stops (0.3 m)
const START = -40;           // rear bumper when the loop starts, off the top
const T_IN = 7000, T_HOLD = 2600, T_OUT = 1500, T_GAP = 500;
const CYCLE = T_IN + T_HOLD + T_OUT + T_GAP;

const easeOut = (t) => 1 - Math.pow(1 - t, 2.4);
const easeIn = (t) => t * t * t;

const zoneFor = (m) => (m <= 0.6 ? 'stop' : m <= 1.5 ? 'close' : 'clear');
const WORD = { clear: 'Clear', close: 'Close', stop: 'STOP', off: 'Ready' };

let fig, car, fan, word, dist, raf = 0, t0 = 0, lastBeep = 0;
let homeShowing = true, onScreen = false;

function place(rear, zone, metres) {
  const dy = rear - REAR_LOCAL;
  car.setAttribute('transform', `translate(0 ${dy.toFixed(1)})`);
  fan.setAttribute('transform', `translate(0 ${dy.toFixed(1)})`);
  if (fig.dataset.zone !== zone) { fig.dataset.zone = zone; word.textContent = WORD[zone]; }
  dist.textContent = zone === 'off' ? '–' : metres.toFixed(1);
}

function ping() { fig.classList.remove('ping'); void fig.getBoundingClientRect(); fig.classList.add('ping'); }

function frame(now) {
  raf = requestAnimationFrame(frame);
  if (!t0) t0 = now;
  const t = (now - t0) % CYCLE;
  let rear, zone;
  if (t < T_IN) rear = START + (STOP_AT - START) * easeOut(t / T_IN);
  else if (t < T_IN + T_HOLD) rear = STOP_AT;
  else if (t < T_IN + T_HOLD + T_OUT) { rear = STOP_AT - (STOP_AT - START) * easeIn((t - T_IN - T_HOLD) / T_OUT); zone = 'off'; }
  else { rear = START; zone = 'off'; }
  const metres = Math.max(0, (KERB - rear) / PX_PER_M);
  zone = zone || zoneFor(metres);
  place(rear, zone, metres);

  // beeps, drawn: slow while clear, quicker as it closes, solid at STOP
  const gap = zone === 'clear' ? 950 : zone === 'close' ? 220 + (metres - 0.6) / 0.9 * 330 : 0;
  if (gap && now - lastBeep > gap) { lastBeep = now; ping(); }
}

function sync() {
  const run = homeShowing && onScreen && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (run && !raf) { t0 = 0; raf = requestAnimationFrame(frame); }
  else if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
}

export function initBay() {
  fig = $('#bay');
  if (!fig) return;
  car = $('#bay-car'); fan = $('#bay-fan'); word = $('#bay-word'); dist = $('#bay-dist');
  // a still frame for reduced motion, and until the drawing scrolls into view
  place(STOP_AT - 0.55 * PX_PER_M, 'close', (KERB - STOP_AT) / PX_PER_M + 0.55);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(fig);
  }
  document.addEventListener('viewchange', (e) => { homeShowing = e.detail === 'v-home'; sync(); });
  window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', sync);
}
