// Guide lines, AI outlines and the calibration handles, drawn on one canvas
// over the video. All geometry comes from core/corridor.js.

import { S, prefs, savePrefs } from '../state.js';
import { $ } from './dom.js';
import { BANDS, guidePath, corridorAt, yAtFraction, sanitizeCalibration, DEFAULT_CALIBRATION } from '../core/corridor.js';

const COLORS = { stop: '#ff4433', close: '#f5b700', go: '#2bc46f' };
let canvas, ctx, video, dpr = 1;
let calibrating = false, drag = null;

export function initOverlay(videoEl) {
  canvas = $('#overlay'); ctx = canvas.getContext('2d'); video = videoEl;
  addEventListener('resize', resize);
  video.addEventListener('loadedmetadata', resize);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  resize();
  requestAnimationFrame(frame);
}

export function resize() {
  if (!canvas) return;
  dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(canvas.clientWidth * dpr);
  canvas.height = Math.round(canvas.clientHeight * dpr);
  fit = getComputedStyle(video).objectFit || 'contain';
}

/** Where the picture actually sits inside the element: letterboxed
    (contain) in landscape, cropped to fill (cover) in portrait. */
let fit = 'contain';
function videoRect() {
  const W = canvas.width, H = canvas.height, vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const s = (fit === 'cover' ? Math.max : Math.min)(W / vw, H / vh), w = vw * s, h = vh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

function stroke(points, color, width, r) {
  ctx.beginPath();
  points.forEach(([x, y], i) => { const X = r.x + x * r.w, Y = r.y + y * r.h; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = width + 3 * dpr; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

/** A line that thins with distance, like paint on the ground seen in perspective. */
function strokeTapered(points, color, w0, w1, r) {
  ctx.lineCap = 'round';
  const n = points.length - 1;
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? color : 'rgba(0,0,0,.45)';
    for (let i = 0; i < n; i++) {
      const [x0, y0] = points[i], [x1, y1] = points[i + 1];
      const w = w0 + (w1 - w0) * ((i + 0.5) / n);
      ctx.lineWidth = pass ? w : w + 3 * dpr;
      ctx.beginPath(); ctx.moveTo(r.x + x0 * r.w, r.y + y0 * r.h); ctx.lineTo(r.x + x1 * r.w, r.y + y1 * r.h); ctx.stroke();
    }
  }
}

function drawGuides(r, cal) {
  const base = Math.max(3.5 * dpr, r.w / 200);
  const widthAt = (t) => base * (1.3 - 0.6 * t); // near lines are thicker than far ones
  const gap = 0.018;                             // a small break where one colour hands over to the next
  const bands = [[0, BANDS.stop, COLORS.stop, 'stop'], [BANDS.stop, BANDS.close, COLORS.close, 'close'], [BANDS.close, 1, COLORS.go, 'clear']];

  // light the band the driver is currently in, very softly
  const active = bands.find((b) => b[3] === S.zone);
  if (active && S.zone !== 'clear') {
    const [t0, t1, col] = active;
    const left = guidePath(0, t0, t1, cal), right = guidePath(1, t1, t0, cal);
    const g = ctx.createLinearGradient(0, r.y + yAtFraction(t0, cal) * r.h, 0, r.y + yAtFraction(t1, cal) * r.h);
    g.addColorStop(0, col + (S.zone === 'stop' ? '44' : '2a')); g.addColorStop(1, col + '00');
    ctx.beginPath();
    [...left, ...right].forEach(([x, y], i) => { const X = r.x + x * r.w, Y = r.y + y * r.h; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  }

  for (const [t0, t1, col, zone] of bands) {
    const a = t0 ? t0 + gap / 2 : t0, b = t1 < 1 ? t1 - gap / 2 : t1;
    for (const side of [0, 1]) strokeTapered(guidePath(side, a, b, cal), col, widthAt(a), widthAt(b), r);
    // distance marks: the red line runs right across, like the bumper; the others are short ticks
    const y = yAtFraction(t1, cal), [L, R] = corridorAt(y, cal), w = widthAt(t1) * 0.9;
    if (zone === 'stop') {
      const pts = []; for (let i = 0; i <= 16; i++) { const u = i / 16; pts.push([L + (R - L) * u, y + Math.sin(u * Math.PI) * 0.014]); }
      strokeTapered(pts, col, w, w, r);
    } else {
      const tick = (R - L) * 0.14;
      strokeTapered([[L, y], [L + tick, y + 0.002]], col, w, w, r);
      strokeTapered([[R, y], [R - tick, y + 0.002]], col, w, w, r);
    }
  }
}

function drawObjects(r) {
  if (!S.ai.objects.length) return;
  const lw = Math.max(2 * dpr, r.w / 320);
  ctx.font = `600 ${Math.round(13 * dpr)}px Barlow, system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  for (const o of S.ai.objects) {
    let [x, y, w, h] = o.box; if (prefs.mirror) x = 1 - x - w;
    // keep the brackets on the picture when an object runs off its edge
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    w = Math.min(1, x + w) - x0; h = Math.min(1, y + h) - y0; x = x0; y = y0;
    if (w <= 0 || h <= 0) continue;
    const X = r.x + x * r.w, Y = r.y + y * r.h, Wd = w * r.w, Ht = h * r.h;
    const col = o.zone === 'stop' ? COLORS.stop : o.zone === 'close' ? COLORS.close : o.inPath ? COLORS.go : 'rgba(255,255,255,.55)';
    // corner brackets instead of a full box: reads as "detected", stays out of the way
    const c = Math.min(Wd, Ht) * 0.22;
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
    for (const [cx, cy, dx, dy] of [[X, Y, 1, 1], [X + Wd, Y, -1, 1], [X, Y + Ht, 1, -1], [X + Wd, Y + Ht, -1, -1]]) {
      ctx.moveTo(cx, cy + dy * c); ctx.lineTo(cx, cy); ctx.lineTo(cx + dx * c, cy);
    }
    ctx.stroke();
    const label = o.cls, pad = 6 * dpr, tw = ctx.measureText(label).width + pad * 2, th = 20 * dpr;
    const ly = Math.max(r.y + th / 2, Y - th / 2 - 4 * dpr);
    ctx.fillStyle = 'rgba(10,12,14,.72)';
    ctx.beginPath(); ctx.roundRect(X, ly - th / 2, tw, th, th / 2); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(label, X + pad, ly);
  }
}

/* ---------- calibration ---------- */
function handles(cal, r) {
  const yN = 1, yF = cal.horizon;
  const [nl, nr] = corridorAt(yN, cal), [fl, fr] = corridorAt(yF, cal);
  const at = (x, y) => [r.x + x * r.w, r.y + Math.min(y, 0.985) * r.h];
  return [
    { id: 'nearL', p: at(nl, yN) }, { id: 'nearR', p: at(nr, yN) },
    { id: 'farL', p: at(fl, yF) }, { id: 'farR', p: at(fr, yF) },
  ];
}

function drawHandles(r) {
  for (const h of handles(prefs.calibration, r)) {
    const [x, y] = h.p, active = drag?.id === h.id;
    ctx.beginPath(); ctx.arc(x, y, (active ? 18 : 14) * dpr, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245,183,0,.25)'; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, 8 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = '#f5b700'; ctx.fill(); ctx.lineWidth = 2 * dpr; ctx.strokeStyle = '#1c2023'; ctx.stroke();
  }
}

const toCanvas = (e) => { const b = canvas.getBoundingClientRect(); return [(e.clientX - b.left) * dpr, (e.clientY - b.top) * dpr]; };

function onDown(e) {
  if (!calibrating) return;
  const [x, y] = toCanvas(e), r = videoRect();
  let best = null, bestD = 44 * dpr;
  for (const h of handles(prefs.calibration, r)) { const d = Math.hypot(h.p[0] - x, h.p[1] - y); if (d < bestD) { best = h; bestD = d; } }
  if (!best) return;
  drag = { id: best.id }; canvas.setPointerCapture(e.pointerId); e.preventDefault();
}

function onMove(e) {
  if (!drag) return;
  const [cx, cy] = toCanvas(e), r = videoRect();
  const x = (cx - r.x) / r.w, y = (cy - r.y) / r.h;
  const c = { ...prefs.calibration };
  const nearL = c.center - c.nearHalf, nearR = c.center + c.nearHalf;
  if (drag.id === 'nearL' || drag.id === 'nearR') {
    // moving one bumper corner keeps the other where it is
    const l = drag.id === 'nearL' ? Math.min(x, nearR - 0.2) : nearL;
    const rr = drag.id === 'nearR' ? Math.max(x, nearL + 0.2) : nearR;
    c.center = (l + rr) / 2; c.nearHalf = (rr - l) / 2;
  } else {
    c.farHalf = Math.abs(x - c.center);
    c.horizon = y;
  }
  prefs.calibration = sanitizeCalibration(c);
}

function onUp() { if (drag) { drag = null; savePrefs(); } }

export function setCalibrating(on) { calibrating = on; drag = null; }
export function resetCalibration() { prefs.calibration = { ...DEFAULT_CALIBRATION }; savePrefs(); }

/* ---------- frame ---------- */
function frame() {
  requestAnimationFrame(frame);
  if (!canvas || (S.role !== 'screen' && S.role !== 'demo')) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!S.connected) return;
  const r = videoRect();
  if (prefs.guides || calibrating) drawGuides(r, prefs.calibration);
  if (prefs.boxes && !calibrating) drawObjects(r);
  if (calibrating) drawHandles(r);
}
