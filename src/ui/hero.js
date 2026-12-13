// The landing page's opening: a pinned stage that maps scroll position to a
// 0..1 progress, and hands that to the garage (garage-frames.js), a Blender
// render of the car reversing into its bay. Visitors who have asked for less
// motion get a single still frame instead.
//
// Elements inside the stage with data-show="from to" fade in while progress
// is in that range, so the copy steps along with the car.

import { $, $$ } from './dom.js';
import { params } from '../state.js';

const clamp = (v) => Math.min(1, Math.max(0, v));

export function initHero() {
  const stage = $('#garage');
  if (!stage) return;
  const canvas = $('#stage-canvas');
  const sign = $('.sensor-sign', stage), word = $('.sensor-word', stage), distEl = $('.sensor-dist', stage);
  const stepped = $$('[data-show]', stage).map((el) => {
    const [from, to] = el.dataset.show.split(' ').map(Number);
    return { el, from, to, focusable: !!el.querySelector('button, a, input') };
  });
  handoff();
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const pinned = params.has('stage') ? clamp(Number(params.get('stage'))) : null; // ?stage=0.5 freezes a frame
  const note = (state) => { stage.dataset.state = state; };
  if (still.matches || typeof canvas?.getContext !== 'function') { stage.classList.add('is-still'); note('still'); return; }
  stage.classList.add('is-scrolly');
  note('loading');

  let garage = null, progress = pinned ?? 0, homeShowing = true, onScreen = true;

  // the readout is the same sign the Screen phone shows
  let lastZone = '', lastText = '';
  function readout({ zone, dist }) {
    if (zone !== lastZone) { sign.dataset.zone = zone; word.textContent = { off: 'Ready', clear: 'Clear', close: 'Close', stop: 'STOP' }[zone]; lastZone = zone; }
    // far away a real sensor shows no number, so neither does this one
    const text = zone === 'off' || dist == null || dist > 3 ? '' : `${dist.toFixed(1)} m`;
    if (text !== lastText) { distEl.textContent = text; lastText = text; }
  }

  // the stage's place on the page is measured on resize only, so scrolling
  // reads nothing but scrollY
  let top = 0, run = 0;
  function layout() {
    top = stage.getBoundingClientRect().top + window.scrollY;
    run = stage.offsetHeight - window.innerHeight;
  }
  const measure = () => (pinned != null ? pinned : run > 0 ? clamp((window.scrollY - top) / run) : 0);

  function step() {
    progress = measure();
    for (const s of stepped) {
      const on = progress >= s.from && progress < s.to;
      if (s.el.classList.contains('on') !== on) {
        s.el.classList.toggle('on', on);
        // only blocks with buttons leave the tab order while hidden
        if (s.focusable) s.el.toggleAttribute('inert', !on);
      }
    }
    garage?.setProgress(progress);
  }

  let queued = 0;
  const onScroll = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; step(); }); };
  const sync = () => { if (!garage) return; (homeShowing && onScreen) ? garage.resume() : garage.pause(); };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', () => { layout(); step(); garage?.resize(); });
  layout();
  document.addEventListener('viewchange', (e) => { homeShowing = e.detail === 'v-home'; sync(); if (homeShowing) garage?.resize(); });
  if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); }).observe(stage);
  step();

  stage.classList.add('is-loading');
  let shape = window.innerHeight > window.innerWidth * 1.1 ? 'tall' : 'wide';
  Promise.all([import('./garage-frames.js'), fetch('assets/garage/frames.json').then((r) => r.json())])
    .then(([{ createGarageFrames }, meta]) => {
      if (meta.sets && !meta.sets.includes(shape)) shape = 'wide';
      stage.dataset.shape = shape;
      return createGarageFrames(canvas, { meta, shape, onReadout: readout });
    })
    .then((g) => {
      garage = g;
      garage.setProgress(progress);
      sync();
      requestAnimationFrame(() => stage.classList.replace('is-loading', 'is-live'));
      note('live');
    })
    .catch((err) => {
      console.warn('[bcam] garage frames unavailable:', err);
      note('still');
      stage.classList.remove('is-loading', 'is-scrolly'); stage.classList.add('is-still');
    });
}

// On a computer, a QR code carries this page to the phones. qrcode.js is a
// deferred classic script, so it has run by the time this module does.
function handoff() {
  const box = $('#handoff'), qrEl = $('#handoff-qr');
  if (!box || !window.qrcode || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(location.origin + location.pathname); qr.make();
    qrEl.innerHTML = qr.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
    box.hidden = false;
  } catch { /* no QR, no card */ }
}
