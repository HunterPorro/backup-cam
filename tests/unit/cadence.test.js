import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cadenceFor, hapticFor, CADENCE } from '../../src/core/cadence.js';

test('silent when clear or off, solid at stop', () => {
  assert.equal(cadenceFor('clear').kind, 'silent');
  assert.equal(cadenceFor('off').kind, 'silent');
  assert.equal(cadenceFor('stop', 0).kind, 'solid');
});

test('beeps get faster and higher as closeness rises', () => {
  let prev = { gapMs: Infinity, hz: 0 };
  for (let k = 0; k <= 1.0001; k += 0.1) {
    const c = cadenceFor('close', k);
    assert.equal(c.kind, 'pulse');
    assert.ok(c.gapMs <= prev.gapMs && c.hz >= prev.hz);
    prev = c;
  }
  assert.equal(cadenceFor('close', 0).gapMs, CADENCE.slowestGapMs);
  assert.equal(cadenceFor('close', 1).gapMs, CADENCE.fastestGapMs);
  assert.equal(cadenceFor('close', 5).gapMs, CADENCE.fastestGapMs, 'clamped');
});

test('haptics only fire when things get more urgent', () => {
  assert.ok(hapticFor('clear', 'close'));
  assert.ok(hapticFor('close', 'stop').length > 1);
  assert.equal(hapticFor('stop', 'close'), null);
  assert.equal(hapticFor('close', 'close'), null);
});
