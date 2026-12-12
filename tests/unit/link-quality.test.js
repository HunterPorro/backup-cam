import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkHealth, classifyRoute, lossBetween, estimateLagMs, routeLabel } from '../../src/core/link-quality.js';

test('a fast local link is four bars', () => {
  assert.deepEqual(linkHealth({ lagMs: 90, fps: 30, lossPct: 0, route: 'local' }), { bars: 4, label: 'Excellent', tone: 'good' });
});

test('lag, dropped frames and loss each cost bars, never below one', () => {
  assert.equal(linkHealth({ lagMs: 300, fps: 30 }).bars, 2);
  assert.equal(linkHealth({ lagMs: 90, fps: 12 }).bars, 3);
  assert.equal(linkHealth({ lagMs: 600, fps: 5, lossPct: 20 }).bars, 1);
});

test('a relayed link tops out at three bars', () => {
  assert.equal(linkHealth({ lagMs: 60, fps: 30, route: 'relay' }).bars, 3);
});

test('no data yet reads as waiting', () => {
  assert.equal(linkHealth({}).bars, 0);
});

test('route classification from ICE candidate types', () => {
  assert.equal(classifyRoute('host', 'host'), 'local');
  assert.equal(classifyRoute('srflx', 'host'), 'p2p');
  assert.equal(classifyRoute('relay', 'host'), 'relay');
  assert.equal(routeLabel('local'), 'Direct over Wi-Fi');
});

test('packet loss between snapshots', () => {
  assert.equal(lossBetween({ packetsLost: 0, packetsReceived: 0 }, { packetsLost: 5, packetsReceived: 95 }), 5);
  assert.equal(lossBetween(null, {}), 0);
  assert.equal(estimateLagMs(100, 40), 125);
});
