// The landing page's opening: a pinned stage that maps scroll position to a
// 0..1 progress, and hands that to the 3D garage (garage3d.js). The 3D code
// and its assets only load when the browser can draw them and the visitor
// hasn't asked for less motion; otherwise the stage stays a still photo.
//
// Elements inside the stage with data-show="from to" fade in while progress
// is in that range, so the copy steps along with the car.

import { $, $$ } from './dom.js';
import { params } from '../state.js';

const clamp = (v) => Math.min(1, Math.max(0, v));

function canDraw3d() {
  if (typeof WebGL2RenderingContext === 'undefined') return false;
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

export function initHero() {
  const stage = $('#garage');
  if (!stage) return;
  const canvas = $('#stage-canvas');
  const sign = $('.sensor-sign', stage), word = $('.sensor-word', stage), distEl = $('.sensor-dist', stage);
  const stepped = $$('[data-show]', stage).map((el) => {
    const [from, to] = el.dataset.show.split(' ').map(Number);
    return { el, from, to };
  });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pinned = params.has('stage') ? clamp(Number(params.get('stage'))) : null; // ?stage=0.5 freezes a frame
  const plain = still.matches || !canDraw3d();
  const note = (state) => { stage.dataset.state = state; if (params.has('debug3d')) stage.setAttribute('aria-description', state); };
  if (plain) { stage.classList.add('is-still'); note(still.matches ? 'still: reduced motion' : 'still: no WebGL 2'); return; }
  note('loading');

  let garage = null, progress = pinned ?? 0, homeShowing = true, onScreen = true;

  // the readout is the same sign the Screen phone shows
  let lastZone = '', lastText = '';
  function readout({ zone, dist }) {
    if (zone !== lastZone) { sign.dataset.zone = zone; word.textContent = { off: 'Ready', clear: 'Clear', close: 'Close', stop: 'STOP' }[zone]; lastZone = zone; }
    const text = zone === 'off' || dist == null || dist > 3 ? '–' : `${dist.toFixed(1)} m`;
    if (text !== lastText) { distEl.textContent = text; lastText = text; }
  }

  function measure() {
    if (pinned != null) return pinned;
    const r = stage.getBoundingClientRect();
    const run = stage.offsetHeight - window.innerHeight;
    return run > 0 ? clamp(-r.top / run) : 0;
  }

  function step() {
    progress = measure();
    stage.style.setProperty('--p', progress.toFixed(4));
    for (const s of stepped) {
      const on = progress >= s.from && progress < s.to;
      if (s.el.classList.contains('on') !== on) { s.el.classList.toggle('on', on); s.el.toggleAttribute('inert', !on); }
    }
    garage?.setProgress(progress);
  }

  const sync = () => { if (!garage) return; (homeShowing && onScreen) ? garage.resume() : garage.pause(); };
  window.addEventListener('scroll', step, { passive: true });
  window.addEventListener('resize', () => { step(); garage?.resize(); });
  document.addEventListener('viewchange', (e) => { homeShowing = e.detail === 'v-home'; sync(); if (homeShowing) garage?.resize(); });
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(stage);
  step();

  stage.classList.add('is-loading');
  import('./garage3d.js')
    .then(({ createGarage }) => createGarage(canvas, {
      env: params.get('env') || 'warehouse',
      small: Math.min(window.innerWidth, window.innerHeight) < 600,
      onReadout: readout,
    }))
    .then((g) => {
      garage = g;
      garage.setProgress(progress, { instant: true });
      sync();
      requestAnimationFrame(() => stage.classList.replace('is-loading', 'is-live'));
      note('live');
    })
    .catch((err) => {
      console.warn('[bcam] 3D garage unavailable:', err);
      note('still: ' + (err?.message || err));
      stage.classList.remove('is-loading'); stage.classList.add('is-still');
    });
}
