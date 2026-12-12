import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANDS, yAtFraction } from '../../src/core/corridor.js';
import { thresholds, zoneFor, scoreObjects, positionScore, scoreDepth, ZoneFilter, fuseScores, closenessFor } from '../../src/core/proximity.js';

const W = 1280, H = 720;
const box = (cls, x, y, w, h) => ({ class: cls, score: 0.9, bbox: [x * W, y * H, w * W, h * H] });

test('sensitivity moves both thresholds the same way', () => {
  const lo = thresholds(0), mid = thresholds(50), hi = thresholds(100);
  assert.ok(hi.close < mid.close && mid.close < lo.close);
  assert.ok(hi.stop < mid.stop && mid.stop < lo.stop);
  assert.ok(mid.close < mid.stop);
});

test('a person right behind the bumper is STOP; the same person far away is CLEAR', () => {
  const near = scoreObjects([box('person', 0.4, 0.3, 0.2, 0.7)], W, H);
  const far = scoreObjects([box('person', 0.47, 0.3, 0.06, 0.15)], W, H);
  assert.equal(near.objects[0].zone, 'stop');
  assert.equal(far.objects[0].zone, 'clear');
});

test('the guide-line colours and the warning agree at standard sensitivity', () => {
  const th = thresholds(50);
  assert.equal(positionScore(1), 0);
  assert.equal(positionScore(0), 1);
  assert.ok(Math.abs(positionScore(BANDS.close) - th.close) < 1e-9);
  assert.ok(Math.abs(positionScore(BANDS.stop) - th.stop) < 1e-9);
  // a small object standing in the yellow band, then in the red band
  const y = (f) => yAtFraction(f);
  assert.equal(scoreObjects([box('dog', 0.47, y(0.45) - 0.06, 0.06, 0.06)], W, H).objects[0].zone, 'close');
  assert.equal(scoreObjects([box('dog', 0.47, y(0.15) - 0.06, 0.06, 0.06)], W, H).objects[0].zone, 'stop');
  assert.equal(scoreObjects([box('dog', 0.47, y(0.75) - 0.06, 0.06, 0.06)], W, H).objects[0].zone, 'clear');
});

test('position score only rises toward the bumper', () => {
  let prev = -1;
  for (let f = 1; f >= 0; f -= 0.01) { const s = positionScore(f); assert.ok(s >= prev - 1e-12); prev = s; }
});

test('things outside the corridor are discounted', () => {
  const inPath = scoreObjects([box('car', 0.4, 0.45, 0.2, 0.35)], W, H).best;
  const aside = scoreObjects([box('car', 0.0, 0.45, 0.1, 0.35)], W, H).best;
  assert.ok(aside < inPath);
});

test('ignored classes never raise a warning', () => {
  const r = scoreObjects([box('laptop', 0.3, 0.2, 0.4, 0.8)], W, H);
  assert.equal(r.objects.length, 0); assert.equal(r.best, 0);
});

test('objects are sorted nearest first', () => {
  const r = scoreObjects([box('person', 0.47, 0.3, 0.06, 0.15), box('car', 0.3, 0.3, 0.4, 0.7)], W, H);
  assert.equal(r.objects[0].cls, 'car');
});

test('depth score maps the ratio onto 0→1 and survives junk', () => {
  assert.equal(scoreDepth(0.2), 0); assert.equal(scoreDepth(1.5), 1); assert.equal(scoreDepth(NaN), 0); assert.equal(scoreDepth(undefined), 0);
  assert.ok(scoreDepth(0.7) > scoreDepth(0.5));
});

test('fusion takes the more cautious source and ignores stale depth', () => {
  assert.equal(fuseScores({ objectScore: 0.3, depthScore: 0.8, depthAgeMs: 200 }), 0.8);
  assert.equal(fuseScores({ objectScore: 0.3, depthScore: 0.8, depthAgeMs: 4000 }), 0.3);
  assert.equal(fuseScores({ objectScore: 0.3, depthScore: 0.8, depthAgeMs: 200, depthSlow: true }), 0.3);
  assert.equal(fuseScores({ mode: 'objects', objectScore: 0.3, depthScore: 0.9, depthAgeMs: 0 }), 0.3);
  assert.equal(fuseScores({ mode: 'depth', objectScore: 0.9, depthScore: 0.2, depthAgeMs: 0 }), 0.2);
  assert.equal(fuseScores({ mode: 'off', objectScore: 1, depthScore: 1, depthAgeMs: 0 }), 0);
});

test('zone filter escalates instantly but waits before relaxing', () => {
  let t = 0; const f = new ZoneFilter({ holdMs: 700, now: () => t }); const th = thresholds(50);
  assert.equal(f.update(0.2, th).zone, 'clear');
  const up = f.update(0.9, th); assert.equal(up.zone, 'stop'); assert.ok(up.changed);
  t = 300; assert.equal(f.update(0.2, th).zone, 'stop', 'still holding');
  t = 800; const down = f.update(0.2, th); assert.equal(down.zone, 'clear'); assert.ok(down.changed);
});

test('closeness runs 0 at the CLOSE line to 1 at the STOP line', () => {
  const th = thresholds(50);
  assert.equal(closenessFor(th.close, th), 0); assert.equal(closenessFor(th.stop, th), 1); assert.equal(closenessFor(0, th), 0);
  assert.equal(zoneFor(th.close - 0.01, th), 'clear');
});
