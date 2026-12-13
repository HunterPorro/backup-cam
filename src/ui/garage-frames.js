// The landing page's garage: a Blender render of the car reversing into bay 14
// (tools/render_garage.py), played back as you scroll. Frames are WebP stills,
// one per step of scroll progress; between two frames the next one is faded
// in, so slow scrolling still moves smoothly.
//
// Loading is coarse-to-fine: every 16th frame first, then every 8th, and so
// on, so a fast scroller sees the car move from the start and the gaps fill in.

const SETS = {
  wide: { dir: 'assets/garage/wide/', w: 1440, h: 810 },
  tall: { dir: 'assets/garage/tall/', w: 720, h: 1280 },
};

function loadOrder(count) {
  const order = [];
  const seen = new Set();
  for (let stride = 16; stride >= 1; stride >>= 1) {
    for (let i = 0; i < count; i += stride) if (!seen.has(i)) { seen.add(i); order.push(i); }
  }
  if (!seen.has(count - 1)) order.splice(1, 0, count - 1);
  return order;
}

export async function createGarageFrames(canvas, { meta, shape, onReadout }) {
  const set = SETS[shape];
  const count = meta.count;
  const frames = new Array(count).fill(null);
  const ctx = canvas.getContext('2d', { alpha: false });
  let progress = 0, shown = -1, running = true;

  const url = (i) => `${set.dir}${String(i).padStart(3, '0')}.webp`;
  const decode = (i) => new Promise((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => { frames[i] = img; resolve(true); });
    img.onerror = () => resolve(false);
    img.src = url(i);
  });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; shown = -1; }
  }

  // cover-fit, anchored so the car stays on screen: right of centre on wide
  // screens, lower half on tall ones
  function draw(img, alpha) {
    const cw = canvas.width, ch = canvas.height;
    const s = Math.max(cw / set.w, ch / set.h);
    const dw = set.w * s, dh = set.h * s;
    const ax = shape === 'wide' ? 0.7 : 0.5, ay = shape === 'wide' ? 0.5 : 0.62;
    ctx.globalAlpha = alpha;
    ctx.drawImage(img, (cw - dw) * ax, (ch - dh) * ay, dw, dh);
  }

  function nearestLoaded(i, dir) {
    for (let j = i; j >= 0 && j < count; j += dir) if (frames[j]) return j;
    return -1;
  }

  function render() {
    const pos = progress * (count - 1);
    const i = Math.floor(pos), f = pos - i;
    const a = frames[i] ? i : nearestLoaded(i, -1) >= 0 ? nearestLoaded(i, -1) : nearestLoaded(i, 1);
    if (a < 0) return;
    const b = Math.min(count - 1, i + 1);
    const key = a + (frames[b] && b !== a ? f : 0);
    if (key === shown) return;
    shown = key;
    draw(frames[a], 1);
    if (frames[b] && b !== a && f > 0.01) draw(frames[b], f);
    ctx.globalAlpha = 1;
  }

  // the parking sensor reads the distance the render was made with
  function readout() {
    if (!onReadout) return;
    const pos = progress * (count - 1);
    const i = Math.floor(pos), f = pos - i;
    const g0 = meta.gaps[i], g1 = meta.gaps[Math.min(count - 1, i + 1)];
    const dist = g0 == null || g1 == null ? null : g0 + (g1 - g0) * f;
    const zone = progress < 0.1 || dist == null ? 'off' : dist > 1.6 ? 'clear' : dist > 0.55 ? 'close' : 'stop';
    onReadout({ zone, dist });
  }

  let raf = 0;
  const frame = () => { raf = 0; if (running) render(); };
  const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };

  resize();
  const order = loadOrder(count);
  await decode(order[0]);
  if (!frames[order[0]]) throw new Error('first frame did not load');
  (async () => {
    // a few at a time keeps the first coarse pass quick on slow connections
    const queue = order.slice(1);
    const worker = async () => { while (queue.length) { await decode(queue.shift()); shown = -1; schedule(); } };
    await Promise.all([worker(), worker(), worker()]);
  })();

  return {
    setProgress(t) { progress = t; readout(); schedule(); },
    resize() { resize(); schedule(); },
    pause() { running = false; },
    resume() { running = true; shown = -1; schedule(); },
  };
}
