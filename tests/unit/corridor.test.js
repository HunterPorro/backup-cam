import { test } from 'node:test';
import assert from 'node:assert/strict';
import { corridorAt, corridorOverlap, depthFraction, yAtFraction, sanitizeCalibration, DEFAULT_CALIBRATION as D, guidePath } from '../../src/core/corridor.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('corridor is widest at the bumper and narrows to the far end', () => {
  const [l1, r1] = corridorAt(1), [l0, r0] = corridorAt(D.horizon);
  close(l1, D.center - D.nearHalf); close(r1, D.center + D.nearHalf);
  close(l0, D.center - D.farHalf); close(r0, D.center + D.farHalf);
  let prev = Infinity;
  for (let y = 1; y >= D.horizon; y -= 0.05) { const [l, r] = corridorAt(y); assert.ok(r - l <= prev + 1e-12); prev = r - l; }
});

test('depthFraction and yAtFraction are inverses inside the corridor', () => {
  for (const t of [0, 0.2, 0.5, 0.9, 1]) close(depthFraction(yAtFraction(t)), t);
  assert.equal(depthFraction(0), 1); // above horizon clamps
  assert.equal(depthFraction(1.2), 0);
});

test('overlap: a box dead-centre is fully in, a box off to the side is out', () => {
  assert.equal(corridorOverlap(0.45, 0.1, 0.9), 1);
  assert.equal(corridorOverlap(0.92, 0.06, 0.9), 0);
});

test('calibration is clamped to sane limits and falls back to defaults', () => {
  assert.deepEqual(sanitizeCalibration({}), { ...D });
  const c = sanitizeCalibration({ center: 2, nearHalf: 0.01, farHalf: 0.9, horizon: NaN });
  assert.equal(c.center, 0.75); assert.equal(c.nearHalf, 0.12); assert.ok(c.farHalf < c.nearHalf); assert.equal(c.horizon, D.horizon);
});

test('guidePath walks from bumper towards the far end on the requested side', () => {
  const pts = guidePath(0, 0, 1);
  assert.equal(pts.length, 15);
  close(pts[0][1], 1); close(pts.at(-1)[1], D.horizon);
  assert.ok(pts.every(([x]) => x < D.center));
});
