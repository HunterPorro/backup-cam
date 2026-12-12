// Messages on the data channel between the two phones.
// Everything is validated on receipt: the channel is peer-to-peer, but the
// other end could be an older build, so unknown shapes are dropped, not trusted.

export const PROTOCOL_VERSION = 2;

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const bool = (v) => typeof v === 'boolean';
const ZONES = new Set(['off', 'clear', 'close', 'stop']);

const schema = {
  // camera → screen
  hello: (m) => num(m.v, 1, 99) && num(m.w, 1, 8192) && num(m.h, 1, 8192) && bool(m.torch),
  status: (m) => (m.battery === null || num(m.battery, 0, 1)) && (m.charging === null || bool(m.charging)) && bool(m.torchOn),
  pong: (m) => num(m.ts, 0, Number.MAX_SAFE_INTEGER),
  // screen → camera
  ping: (m) => num(m.ts, 0, Number.MAX_SAFE_INTEGER),
  zone: (m) => ZONES.has(m.zone),
  torch: (m) => bool(m.on),
};

/** Returns the message if it's well-formed, otherwise null. */
export function parseMessage(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.t !== 'string') return null;
  const check = schema[raw.t];
  return check && check(raw) ? raw : null;
}

export const msg = {
  hello: (w, h, torch) => ({ t: 'hello', v: PROTOCOL_VERSION, w, h, torch: !!torch }),
  status: (battery, charging, torchOn) => ({ t: 'status', battery, charging, torchOn: !!torchOn }),
  ping: (ts) => ({ t: 'ping', ts }),
  pong: (ts) => ({ t: 'pong', ts }),
  zone: (zone) => ({ t: 'zone', zone }),
  torch: (on) => ({ t: 'torch', on: !!on }),
};
