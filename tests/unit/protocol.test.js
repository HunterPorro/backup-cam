import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMessage, msg, PROTOCOL_VERSION } from '../../src/core/protocol.js';

test('every message the app builds passes validation', () => {
  for (const m of [msg.hello(1280, 720, true), msg.status(0.62, false, false), msg.status(null, null, true), msg.ping(12.5), msg.pong(12.5), msg.zone('stop'), msg.torch(true)]) {
    assert.deepEqual(parseMessage(m), m);
  }
  assert.equal(msg.hello(1, 1, 0).v, PROTOCOL_VERSION);
});

test('malformed or unknown messages are dropped', () => {
  for (const bad of [null, 'hi', 42, {}, { t: 'nope' }, { t: 'zone', zone: 'panic' }, { t: 'ping', ts: 'x' },
    { t: 'status', battery: 7, charging: false, torchOn: false }, { t: 'hello', v: 2, w: -1, h: 720, torch: false },
    { t: 'torch', on: 'yes' }]) {
    assert.equal(parseMessage(bad), null, JSON.stringify(bad));
  }
});
