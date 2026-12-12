import { test } from 'node:test';
import assert from 'node:assert/strict';
import { meanLuma, NightDetector, nightFilter } from '../../src/core/luminance.js';

const frame = (v, n = 64) => new Uint8ClampedArray(n * 4).map((_, i) => (i % 4 === 3 ? 255 : v));

test('mean luma of flat frames', () => {
  assert.equal(meanLuma(frame(0)), 0);
  assert.ok(Math.abs(meanLuma(frame(255)) - 1) < 1e-9);
  assert.equal(meanLuma(new Uint8ClampedArray(0)), 0);
});

test('night view turns on in the dark and needs real light to turn off', () => {
  const d = new NightDetector({ smoothing: 1 });
  assert.equal(d.update(0.5), false);
  assert.equal(d.update(0.1), true);
  assert.equal(d.update(0.2), true, 'between thresholds: stays on');
  assert.equal(d.update(0.3), false);
});

test('smoothing ignores a single dark frame', () => {
  const d = new NightDetector({ smoothing: 0.2 });
  d.update(0.5);
  assert.equal(d.update(0.0), false);
});

test('darker scenes get a stronger lift', () => {
  const b = (f) => +f.match(/brightness\(([\d.]+)\)/)[1];
  assert.ok(b(nightFilter(0.02)) > b(nightFilter(0.2)));
});
