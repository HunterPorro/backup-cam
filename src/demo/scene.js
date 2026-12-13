// DEMO MODE. A simulated rear camera: Blender renders of the view from the back
// of the car as it reverses across a parking garage towards a parked car
// (tools/render_rearcam.py). It's fed through the real Screen pipeline (guide
// lines, zones, beeps, haptics) so the app can be tried with one phone. The
// distance is scripted, not detected, and the UI says so.
//
// Each rendered frame was made at a known distance, with the parked car's
// outline measured in it; the scene shows the frame for the scripted distance
// and hands that outline to the Screen as if the AI had found it.

const W = 960, H = 540;
const LOOP_S = 15;
const BASE = new URL('../../assets/demo/', import.meta.url);

/** Scripted distance to the parked car over one loop: approach, ease in, stop, pull away. */
export function distanceAt(t) {
  const s = t % LOOP_S;
  if (s < 9.5) { const k = s / 9.5; const e = 1 - Math.pow(1 - k, 2.2); return 6.2 - e * 5.75; } // 6.2 m → 0.45 m
  if (s < 12) return 0.45;                                                                      // parked
  const k = (s - 12) / 3; return 0.45 + k * k * 5.75;                                            // pull away
}

export function createDemoScene() {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false });
  const t0 = performance.now();
  let raf = 0, current = { d: 6, box: null }, meta = null;
  const frames = [];

  // sensor noise, so it reads as a small camera rather than a clean render
  const grain = document.createElement('canvas'); grain.width = 256; grain.height = 256;
  { const g = grain.getContext('2d'), id = g.createImageData(256, 256);
    for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 16; }
    g.putImageData(id, 0, 0); }
  const grainFill = ctx.createPattern(grain, 'repeat');

  fetch(new URL('rear.json', BASE)).then((r) => r.json()).then((m) => {
    meta = m;
    m.forEach((_, i) => {
      const img = new Image();
      img.crossOrigin = 'anonymous'; // keeps the canvas streamable if a CDN serves the frames
      img.onload = () => { frames[i] = img; };
      img.src = new URL(`rear/${String(i).padStart(3, '0')}.webp`, BASE).href;
    });
  }).catch((err) => console.warn('[bcam] demo frames unavailable:', err));

  // frames run from far to near; find the pair either side of distance d
  function locate(d) {
    const n = meta.length;
    if (d >= meta[0].d) return [0, 0, 0];
    if (d <= meta[n - 1].d) return [n - 1, n - 1, 0];
    let i = 0;
    while (i < n - 2 && meta[i + 1].d > d) i++;
    return [i, i + 1, (meta[i].d - d) / (meta[i].d - meta[i + 1].d)];
  }

  function nearest(i) {
    for (let k = 0; k < meta.length; k++) {
      if (frames[i - k]) return i - k;
      if (frames[i + k]) return i + k;
    }
    return -1;
  }

  function render() {
    raf = requestAnimationFrame(render);
    const t = (performance.now() - t0) / 1000;
    const d = distanceAt(t);
    ctx.fillStyle = '#0d0f11'; ctx.fillRect(0, 0, W, H);
    let box = null;
    if (meta) {
      const [a, b, f] = locate(d);
      const shown = frames[a] ? a : nearest(a);
      if (shown >= 0) {
        const ba = meta[a].box, bb = meta[b].box;
        if (shown === a && b !== a && frames[b] && f > 0.01 && ba && bb) {
          // Between two renders, zoom each one toward the other about the
          // parked car before blending, so the car grows smoothly instead of
          // showing as two cars at once.
          const s = bb[2] / ba[2];
          const ca = [(ba[0] + ba[2] / 2) * W, (ba[1] + ba[3] / 2) * H], cb = [(bb[0] + bb[2] / 2) * W, (bb[1] + bb[3] / 2) * H];
          const cf = [ca[0] + (cb[0] - ca[0]) * f, ca[1] + (cb[1] - ca[1]) * f];
          const ka = s ** f, kb = s ** (f - 1);
          ctx.setTransform(ka, 0, 0, ka, cf[0] - ka * ca[0], cf[1] - ka * ca[1]);
          ctx.drawImage(frames[a], 0, 0, W, H);
          ctx.globalAlpha = f;
          ctx.setTransform(kb, 0, 0, kb, cf[0] - kb * cb[0], cf[1] - kb * cb[1]);
          ctx.drawImage(frames[b], 0, 0, W, H);
          ctx.globalAlpha = 1; ctx.setTransform(1, 0, 0, 1, 0, 0);
        } else {
          ctx.drawImage(frames[shown], 0, 0, W, H);
        }
        if (ba && bb) box = { x: ba[0] + (bb[0] - ba[0]) * f, y: ba[1] + (bb[1] - ba[1]) * f, w: ba[2] + (bb[2] - ba[2]) * f, h: ba[3] + (bb[3] - ba[3]) * f };
      }
    }
    // bumper edge at the very bottom, like a real backup camera shows
    const bg = ctx.createLinearGradient(0, H - 40, 0, H);
    bg.addColorStop(0, 'rgba(10,11,12,0)'); bg.addColorStop(1, 'rgba(10,11,12,.92)');
    ctx.fillStyle = bg; ctx.fillRect(0, H - 40, W, 40);
    // lens fall-off and grain
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H * 1.02);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.5)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.fillStyle = grainFill;
    ctx.translate((t * 977) % 256, (t * 613) % 256); ctx.fillRect(-256, -256, W + 512, H + 512);
    ctx.restore();
    current = { d, box };
  }
  render();

  return {
    stream: canvas.captureStream ? canvas.captureStream(30) : null,
    canvas,
    reading: () => current,
    stop() { cancelAnimationFrame(raf); },
  };
}
