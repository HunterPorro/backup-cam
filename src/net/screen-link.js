// The Screen phone's side of the connection.
//
//   Screen ──data channel──▶ Camera   (ping/pong, zone, torch)
//   Screen ◀──video call──── Camera   (the Camera calls back once the data channel opens)
//
// Signaling goes through the free PeerJS broker, so there is no server of our own.
// Everything here is about staying connected in a moving car: retries with
// backoff, a watchdog for frozen video, and a fresh peer if the broker drops.

import { log, DEBUG } from '../state.js';
import { peerIdFor } from '../core/pairing.js';
import { parseMessage, msg } from '../core/protocol.js';

/** States, in the order a successful connection walks through them. */
export const LINK = Object.freeze({
  BROKER: 'broker',       // reaching the pairing service
  SEARCHING: 'searching', // asking for the camera's code
  NOT_FOUND: 'not-found', // no camera with that code (yet): keep retrying
  OPENING: 'opening',     // camera found, video starting
  LIVE: 'live',
  LOST: 'lost',           // was live, reconnecting
  OFFLINE: 'offline',     // no internet for the broker
});

export class ScreenLink extends EventTarget {
  constructor(code) {
    super();
    this.code = code; this.peer = null; this.conn = null; this.call = null;
    this.timer = null; this.backoff = 0; this.closed = false;
    this.state = null; this.lastPong = 0; this.rttMs = null;
  }

  setState(s, why = '') {
    if (this.state === s) return;
    this.state = s; log('link', s, why);
    this.dispatchEvent(new CustomEvent('state', { detail: s }));
  }

  start() { this.makePeer(); }

  makePeer() {
    if (this.closed) return;
    try { this.peer?.destroy(); } catch { /* replaced */ }
    this.setState(LINK.BROKER);
    const p = (this.peer = new window.Peer({ debug: DEBUG }));
    p.on('open', () => this.connect());
    p.on('call', (call) => this.onCall(call));
    p.on('disconnected', () => {
      if (!p.destroyed && !this.closed) setTimeout(() => { try { p.reconnect(); } catch { this.makePeer(); } }, 1000);
    });
    p.on('error', (err) => {
      log('screen peer error', err.type);
      if (p !== this.peer || this.closed) return;
      if (err.type === 'peer-unavailable') { this.setState(this.state === LINK.LIVE || this.state === LINK.LOST ? LINK.LOST : LINK.NOT_FOUND); this.retry(); }
      else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) { this.setState(LINK.OFFLINE); setTimeout(() => this.makePeer(), 3000); }
    });
  }

  connect() {
    clearTimeout(this.timer);
    if (!this.peer || this.peer.destroyed || this.closed) return;
    if (this.peer.disconnected) { try { this.peer.reconnect(); } catch { /* next retry */ } this.retry(); return; }
    try { this.conn?.close(); } catch { /* old */ }
    try { this.call?.close(); } catch { /* old */ }
    this.call = null;
    if (this.state !== LINK.LOST) this.setState(this.state === LINK.NOT_FOUND ? LINK.NOT_FOUND : LINK.SEARCHING);
    const conn = (this.conn = this.peer.connect(peerIdFor(this.code), { reliable: true }));
    conn.on('open', () => { this.lastPong = performance.now(); if (this.state !== LINK.LIVE) this.setState(LINK.OPENING); });
    conn.on('data', (raw) => {
      const m = parseMessage(raw);
      if (!m) return;
      if (m.t === 'pong') { this.lastPong = performance.now(); this.rttMs = Math.round(performance.now() - m.ts); }
      this.dispatchEvent(new CustomEvent('message', { detail: m }));
    });
    conn.on('close', () => { if (conn === this.conn && !this.closed) { this.setState(LINK.LOST, 'data closed'); this.retry(); } });
    // give up on this attempt if nothing happens
    this.timer = setTimeout(() => { if (this.state !== LINK.LIVE) { log('connect timeout'); this.connect(); } }, 12000);
  }

  retry() {
    clearTimeout(this.timer);
    if (this.closed) return;
    const delay = Math.min(5000, 1000 + 800 * this.backoff++);
    this.timer = setTimeout(() => this.connect(), delay);
  }

  onCall(call) {
    try { if (this.call && this.call !== call) this.call.close(); } catch { /* old */ }
    this.call = call;
    call.answer();
    call.on('stream', (stream) => this.dispatchEvent(new CustomEvent('stream', { detail: stream })));
    const pc = call.peerConnection;
    let dropTimer = null;
    pc.addEventListener('connectionstatechange', () => {
      const s = pc.connectionState; log('screen pc', s);
      if (call !== this.call) return;
      if (s === 'connected') { clearTimeout(dropTimer); clearTimeout(this.timer); this.backoff = 0; this.setState(LINK.LIVE); }
      // 'disconnected' often heals by itself within a second or two (e.g. Wi-Fi handover)
      if (s === 'disconnected') dropTimer = setTimeout(() => { if (pc.connectionState !== 'connected') { this.setState(LINK.LOST, 'ice'); this.connect(); } }, 3000);
      if (s === 'failed' || s === 'closed') { this.setState(LINK.LOST, s); this.retry(); }
    });
  }

  /** Called every second by the Screen: pings the Camera and checks for a stall. */
  heartbeat(lastFrameAt) {
    if (this.conn?.open) { try { this.conn.send(msg.ping(performance.now())); } catch { /* closing */ } }
    if (this.state !== LINK.LIVE) return;
    const now = performance.now();
    if ((lastFrameAt && now - lastFrameAt > 5000) || (this.lastPong && now - this.lastPong > 8000)) {
      this.setState(LINK.LOST, 'watchdog: video stalled'); this.connect();
    }
  }

  send(m) { try { if (this.conn?.open) this.conn.send(m); } catch { /* closing */ } }
  get peerConnection() { return this.call?.peerConnection || null; }

  close() {
    this.closed = true; clearTimeout(this.timer);
    try { this.peer?.destroy(); } catch { /* gone */ }
  }
}
