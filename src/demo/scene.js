// DEMO MODE. A drawn parking-garage scene, as the rear camera would see it,
// with a traffic cone the car backs towards. It's fed through the real Screen
// pipeline (guide lines, zones, beeps, haptics) so the app can be tried with
// one phone. The distance is scripted, not detected, and the UI says so.

const W = 1280, H = 720;
const HORIZON = 0.35;      // fraction of frame height
const FOCAL = 0.42;        // camera height × focal length, in frame heights
const LOOP_S = 15;

/** Ground point (lateral metres X, distance metres d, height metres h) → pixels. */
const project = (X, d, h = 0) => [W / 2 + (X * FOCAL * H) / d, H * (HORIZON + (FOCAL * (1 - h)) / d)];

/** Scripted distance to the cone over one loop: approach, ease in, stop, pull away. */
export function distanceAt(t) {
  const s = t % LOOP_S;
  if (s < 9.5) { const k = s / 9.5; const e = 1 - Math.pow(1 - k, 2.2); return 6.2 - e * 5.75; } // 6.2 m → 0.45 m
  if (s < 12) return 0.45;                                                                      // parked
  const k = (s - 12) / 3; return 0.45 + k * k * 5.75;                                            // pull away
}

/** Simulated proximity score 0→1 for a distance in metres. */
export function scoreAtDistance(d) {
  return Math.min(1, Math.max(0, 1.12 - d * 0.26));
}

export function createDemoScene() {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const t0 = performance.now();
  let raf = 0, current = { d: 6, score: 0, box: null };

  // a little film grain so it reads as a camera, not a vector drawing
  const grain = document.createElement('canvas'); grain.width = 256; grain.height = 256;
  { const g = grain.getContext('2d'), id = g.createImageData(256, 256);
    for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 14; }
    g.putImageData(id, 0, 0); }

  function drawGarage(sway) {
    // ceiling + far wall
    const yFar = project(0, 14)[1];
    let g = ctx.createLinearGradient(0, 0, 0, yFar);
    g.addColorStop(0, '#2b2f31'); g.addColorStop(1, '#5b5f5c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, yFar);
    // fluorescent strips receding
    for (let d = 2.5; d < 14; d += 2.2) {
      const [x1, y1] = project(-0.9, d, 2.4), [x2] = project(0.9, d, 2.4);
      const th = Math.max(1, 26 / d);
      ctx.fillStyle = `rgba(235,240,232,${Math.min(0.95, 2.2 / d)})`;
      ctx.fillRect(x1, y1 - th / 2, x2 - x1, th);
    }
    // level sign on the back wall
    const [sx, sy] = project(1.8, 14, 1.6), s = 300 / 14;
    ctx.fillStyle = '#f5b700'; ctx.fillRect(sx, sy, s * 2.2, s * 1.4);
    ctx.fillStyle = '#1c2023'; ctx.font = `800 ${Math.round(s * 1.1)}px "Barlow Semi Condensed", Barlow, sans-serif`;
    ctx.textBaseline = 'middle'; ctx.fillText('P2', sx + s * 0.35, sy + s * 0.72);

    // floor
    g = ctx.createLinearGradient(0, yFar, 0, H);
    g.addColorStop(0, '#6d716c'); g.addColorStop(0.4, '#8a8d86'); g.addColorStop(1, '#a3a59d');
    ctx.fillStyle = g; ctx.fillRect(0, yFar, W, H - yFar);
    // tyre marks and oil stain for texture
    ctx.fillStyle = 'rgba(40,42,40,.12)';
    ctx.beginPath(); ctx.ellipse(...project(-0.3, 3.2), 70, 14, 0, 0, Math.PI * 2); ctx.fill();

    // painted bay lines (the car is backing into a bay)
    for (const X of [-1.35, 1.35]) {
      // a filled quad rather than a stroke, so the paint gets thinner with distance
      const [ax, ay] = project(X + sway, 0.55), [bx, by] = project(X + sway, 5.2);
      const w = 0.07, [cx, cy] = project(X + sway + w, 0.55), [dx, dy] = project(X + sway + w, 5.2);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(dx, dy); ctx.lineTo(cx, cy); ctx.closePath();
      ctx.fillStyle = 'rgba(242,240,230,.92)'; ctx.fill();
    }
    // end line at the back of the bay
    { const [ax, ay] = project(-1.35 + sway, 5.2), [bx] = project(1.42 + sway, 5.2), [, cy] = project(0, 5.0);
      ctx.fillStyle = 'rgba(242,240,230,.85)'; ctx.fillRect(ax, cy, bx - ax, ay - cy); }

    // concrete pillars either side
    for (const [X, d] of [[-2.6, 3.0], [2.7, 3.4], [-2.6, 8.2], [2.7, 8.6]]) {
      const [x1, yb] = project(X + sway, d), [x2] = project(X + sway + 0.6, d), [, yt] = project(X, d, 3.2);
      const pg = ctx.createLinearGradient(x1, 0, x2, 0);
      pg.addColorStop(0, '#9a9d96'); pg.addColorStop(1, '#787b75');
      ctx.fillStyle = pg; ctx.fillRect(x1, Math.max(0, yt), x2 - x1, yb - Math.max(0, yt));
      // yellow-black hazard band at bumper height
      const [, hb1] = project(X, d, 0.9), [, hb2] = project(X, d, 0.5);
      ctx.save(); ctx.beginPath(); ctx.rect(x1, hb1, x2 - x1, hb2 - hb1); ctx.clip();
      ctx.fillStyle = '#f5b700'; ctx.fillRect(x1, hb1, x2 - x1, hb2 - hb1);
      ctx.fillStyle = '#1c2023'; const sw = (x2 - x1) / 4;
      for (let k = -4; k < 8; k++) { ctx.beginPath(); ctx.moveTo(x1 + k * sw, hb2); ctx.lineTo(x1 + k * sw + sw / 2, hb2); ctx.lineTo(x1 + k * sw + sw / 2 + (hb2 - hb1), hb1); ctx.lineTo(x1 + k * sw + (hb2 - hb1), hb1); ctx.fill(); }
      ctx.restore();
    }
  }

  function drawCone(d, sway) {
    const X = 0.08 + sway, base = 0.36, top = 0.07, h = 0.72;
    const [bl, by] = project(X - base / 2, d), [br] = project(X + base / 2, d);
    const [tl, ty] = project(X - top / 2, d, h), [tr] = project(X + top / 2, d, h);
    // shadow
    ctx.fillStyle = 'rgba(20,20,20,.28)';
    ctx.beginPath(); ctx.ellipse((bl + br) / 2 + (br - bl) * 0.15, by, (br - bl) * 0.75, (br - bl) * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    // square base
    const [ql] = project(X - 0.24, d), [qr] = project(X + 0.24, d), [, qy] = project(X, d, 0.05);
    ctx.fillStyle = '#c2410c'; ctx.fillRect(ql, qy, qr - ql, by - qy);
    // body
    const cg = ctx.createLinearGradient(bl, 0, br, 0);
    cg.addColorStop(0, '#ff7a1a'); cg.addColorStop(0.45, '#ff9a3c'); cg.addColorStop(1, '#d9540b');
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.moveTo(bl, qy); ctx.lineTo(tl, ty); ctx.lineTo(tr, ty); ctx.lineTo(br, qy); ctx.closePath(); ctx.fill();
    // reflective collars
    for (const [a, b] of [[0.42, 0.5], [0.22, 0.3]]) {
      const [l1, y1] = project(X - (base / 2 - (base - top) / 2 * (b / h)), d, b), [r1] = project(X + (base / 2 - (base - top) / 2 * (b / h)), d, b);
      const [l2, y2] = project(X - (base / 2 - (base - top) / 2 * (a / h)), d, a), [r2] = project(X + (base / 2 - (base - top) / 2 * (a / h)), d, a);
      ctx.fillStyle = 'rgba(245,245,240,.92)';
      ctx.beginPath(); ctx.moveTo(l2, y2); ctx.lineTo(l1, y1); ctx.lineTo(r1, y1); ctx.lineTo(r2, y2); ctx.closePath(); ctx.fill();
    }
    return { x: ql / W, y: ty / H, w: (qr - ql) / W, h: (by - ty) / H };
  }

  function render() {
    raf = requestAnimationFrame(render);
    const t = (performance.now() - t0) / 1000;
    const d = distanceAt(t);
    const sway = Math.sin(t * 0.7) * 0.05; // a driver never reverses perfectly straight
    ctx.save();
    drawGarage(sway);
    const box = drawCone(d, sway);
    // bumper edge at the very bottom, like a real backup camera shows
    const bg = ctx.createLinearGradient(0, H - 46, 0, H);
    bg.addColorStop(0, 'rgba(18,20,22,0)'); bg.addColorStop(1, 'rgba(18,20,22,.9)');
    ctx.fillStyle = bg; ctx.fillRect(0, H - 46, W, 46);
    // lens vignette + grain
    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = ctx.createPattern(grain, 'repeat');
    ctx.translate((t * 977) % 256, (t * 613) % 256); ctx.fillRect(-256, -256, W + 512, H + 512);
    ctx.restore();
    current = { d, score: scoreAtDistance(d), box };
  }
  render();

  return {
    stream: canvas.captureStream ? canvas.captureStream(30) : null,
    canvas,
    reading: () => current,
    stop() { cancelAnimationFrame(raf); },
  };
}
