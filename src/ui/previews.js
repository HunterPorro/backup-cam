// Landing page previews: the real app, running its simulated drive inside
// scaled iframes. They only run while the home view is showing and the frame
// is actually on screen, so they cost nothing once you pick a role.

import { $$ } from './dom.js';

const frames = $$('.frame[data-w]');
const visible = new Set();
let homeShowing = true;
// with less motion the preview stays a still; "Watch it full screen" still plays it
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function fit(frame) {
  const w = Number(frame.dataset.w), h = Number(frame.dataset.h);
  const iframe = frame.querySelector('iframe');
  iframe.style.width = w + 'px';
  iframe.style.height = h + 'px';
  iframe.style.transform = `scale(${frame.clientWidth / w})`;
}

function sync() {
  for (const frame of frames) {
    const iframe = frame.querySelector('iframe');
    const want = !calm.matches && homeShowing && visible.has(frame) && frame.offsetParent !== null;
    const running = iframe.hasAttribute('src');
    if (want && !running) {
      iframe.addEventListener('load', () => frame.classList.add('loaded'), { once: true });
      iframe.src = iframe.dataset.src;
    } else if (!want && running) {
      // unloading the page stops its animation loop and video stream
      iframe.src = 'about:blank';
      iframe.removeAttribute('src');
      frame.classList.remove('loaded');
    }
  }
}

export function initPreviews() {
  if (!frames.length || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (e.isIntersecting) visible.add(e.target);
      else visible.delete(e.target);
    }
    sync();
  }, { rootMargin: '120px' });
  const ro = new ResizeObserver((entries) => { for (const e of entries) fit(e.target); sync(); });
  for (const f of frames) { io.observe(f); ro.observe(f); fit(f); }
  document.addEventListener('viewchange', (e) => { homeShowing = e.detail === 'v-home'; sync(); });
}
