// CAMERA ROLE: the phone on the back of the car.
// It opens the rear camera, registers its pairing code with the PeerJS broker,
// and streams to whichever Screen phone connects (one at a time).

import { S, log, DEBUG, params } from './state.js';
import { $, show, toast } from './ui/dom.js';
import { keepAwake } from './ui/wake-lock.js';
import { newCode, isValidCode, peerIdFor, joinUrl, formatCode } from './core/pairing.js';
import { parseMessage, msg } from './core/protocol.js';
import { createDemoScene } from './demo/scene.js';

const CODE_KEY = 'bcam-code';
let peer = null, stream = null, retry = 0, leaving = false;
const viewers = new Map(); // peerId → { conn, call }
let batteryInfo = null;

/* ---------- UI ---------- */
function setStep(step) {
  const order = ['camera', 'paired', 'live'];
  const at = order.indexOf(step);
  for (const li of document.querySelectorAll('#cam-steps li')) {
    const i = order.indexOf(li.dataset.step);
    li.classList.toggle('done', i < at || (step === 'live' && i === at));
    li.classList.toggle('now', i === at && step !== 'live');
  }
}
const status = (text) => { $('#cam-status').textContent = text; };

function renderCode() {
  const el = $('#pair-code');
  el.textContent = formatCode(S.code);
  const plate = $('#pair-plate');
  plate.classList.remove('revealed'); void plate.offsetWidth; plate.classList.add('revealed');
  try {
    const qr = window.qrcode(0, 'M');
    qr.addData(joinUrl(location.href, S.code)); qr.make();
    $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { log('qr failed', e.message); $('#qr').textContent = ''; }
}

function refreshStatus() {
  const live = [...viewers.values()].some((v) => v.call?.peerConnection?.connectionState === 'connected');
  S.connected = live;
  $('#v-camera').classList.toggle('is-live', live);
  $('#cam-live').hidden = !live;
  if (live) { setStep('live'); return; }
  if (viewers.size) { setStep('paired'); status('Screen found. Starting the video…'); }
  else { setStep('camera'); status(S.peerOpen ? 'Ready. Enter this code on the other phone.' : 'Reaching the pairing service…'); }
}

/* ---------- start / stop ---------- */
export async function startCamera() {
  S.role = 'camera'; leaving = false;
  show('v-camera'); keepAwake(true); setStep('camera');
  $('#v-camera').classList.remove('is-failed', 'is-preview'); $('#cam-stop-label').textContent = 'Stop';
  status('Starting the camera');
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
    });
  } catch (e) {
    log('getUserMedia failed', e.name);
    status(e.name === 'NotAllowedError'
      ? 'Camera access is off. Allow it in your browser settings, then reload.'
      : 'This device has no camera the browser can use. Try a phone with a rear camera.');
    // nothing to pair without a picture: drop the code and QR, leave a way back
    $('#v-camera').classList.add('is-failed'); $('#cam-stop-label').textContent = 'Go back';
    keepAwake(false);
    return;
  }
  const track = stream.getVideoTracks()[0];
  try { track.contentHint = 'motion'; } catch { /* older Safari */ }
  track.addEventListener('ended', () => { status('The camera stopped. Reload the page to start it again.'); refreshStatus(); });
  $('#local-video').srcObject = stream;

  const saved = localStorage.getItem(CODE_KEY);
  S.code = isValidCode(saved) ? saved : newCode();
  localStorage.setItem(CODE_KEY, S.code);
  renderCode();
  watchBattery();
  register();
}

/**
 * Preview of the Camera screen fed by the simulated garage, for the landing
 * page. Nothing is registered with the broker, so the code can't be joined.
 */
export function startCameraPreview() {
  S.role = 'camera-preview'; leaving = true;
  show('v-camera'); setStep('camera');
  $('#v-camera').classList.add('is-preview');
  const scene = createDemoScene();
  stream = scene.stream || null;
  if (stream) $('#local-video').srcObject = stream;
  S.code = newCode();
  renderCode();
  // inside the landing page it should look exactly like the real thing; opened directly, say what it is
  status(params.has('embed') ? 'Ready. Enter this code on the other phone.' : 'Preview with a simulated camera. This code is only for show.');
}

export function stopCamera() {
  leaving = true;
  for (const v of viewers.values()) { try { v.call?.close(); v.conn.close(); } catch { /* closing anyway */ } }
  viewers.clear();
  try { peer?.destroy(); } catch { /* already gone */ }
  stream?.getTracks().forEach((t) => t.stop());
  stream = null; S.connected = false; S.peerOpen = false;
  keepAwake(false);
}

/* ---------- broker registration ---------- */
function register() {
  if (leaving) return;
  try { peer?.destroy(); } catch { /* replaced below */ }
  status('Reaching the pairing service…');
  const p = (peer = new window.Peer(peerIdFor(S.code), { debug: DEBUG }));
  p.on('open', () => { retry = 0; S.peerOpen = true; log('camera registered', S.code); refreshStatus(); });
  p.on('connection', onViewer);
  p.on('disconnected', () => {
    S.peerOpen = false; log('camera lost the broker');
    // The broker only matters for pairing; a live video link survives this.
    if (!p.destroyed && !leaving) setTimeout(() => { try { p.reconnect(); } catch { register(); } }, 1000);
  });
  p.on('error', (err) => {
    log('camera peer error', err.type);
    if (p !== peer || leaving) return;
    if (err.type === 'unavailable-id') {
      // After a reload the broker can hold the old session's id for a few seconds.
      if (++retry > 4) { S.code = newCode(); localStorage.setItem(CODE_KEY, S.code); renderCode(); retry = 0; toast('That code was busy, so here is a new one.'); }
      status('Reserving the code…');
      setTimeout(register, 2500);
    } else if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(err.type)) {
      status('No internet for pairing. Retrying…');
      setTimeout(register, Math.min(8000, 1500 * ++retry));
    }
  });
}

function onViewer(conn) {
  log('screen connecting', conn.peer);
  // One viewer at a time: a new Screen replaces the old one.
  for (const [id, v] of viewers) { try { v.call?.close(); v.conn.close(); } catch { /* gone */ } viewers.delete(id); }
  const entry = { conn, call: null };
  viewers.set(conn.peer, entry);
  refreshStatus();

  conn.on('open', () => {
    const call = peer.call(conn.peer, stream);
    entry.call = call;
    const pc = call.peerConnection;
    tuneSender(pc);
    pc.addEventListener('connectionstatechange', () => { log('camera pc', pc.connectionState); refreshStatus(); });
    const s = stream.getVideoTracks()[0].getSettings();
    conn.send(msg.hello(s.width || 1280, s.height || 720, torchSupported()));
    sendStatus();
  });
  conn.on('data', (raw) => {
    const m = parseMessage(raw);
    if (!m) return;
    if (m.t === 'ping') conn.send(msg.pong(m.ts));
    if (m.t === 'zone') {
      const d = $('#dim');
      d.className = 'dim z-' + m.zone;
      $('#dim-text').textContent = m.zone === 'stop' ? 'Streaming. Screen says stop.' : 'Streaming. Tap to wake.';
    }
    if (m.t === 'torch') setTorch(m.on);
  });
  conn.on('close', () => {
    if (viewers.get(conn.peer) === entry) { try { entry.call?.close(); } catch { /* gone */ } viewers.delete(conn.peer); }
    refreshStatus();
  });
  conn.on('error', (e) => log('data channel error', e?.type || e));
}

/** Favour smooth, low-latency frames over sharpness: reversing is about motion. */
function tuneSender(pc) {
  const apply = async () => {
    for (const s of pc.getSenders()) {
      if (s.track?.kind !== 'video') continue;
      try {
        const p = s.getParameters();
        if (!p.encodings?.length) p.encodings = [{}];
        p.encodings[0].maxBitrate = 2_500_000;
        p.encodings[0].maxFramerate = 30;
        p.degradationPreference = 'maintain-framerate';
        await s.setParameters(p);
      } catch (e) { log('setParameters', e.name); }
    }
  };
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') apply(); });
}

/* ---------- torch + battery (only where the phone supports them) ---------- */
function torchSupported() {
  const t = stream?.getVideoTracks()[0];
  try { return !!t?.getCapabilities?.().torch; } catch { return false; }
}
let torchOn = false;
async function setTorch(on) {
  if (!torchSupported()) return;
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !!on }] }); torchOn = !!on; }
  catch (e) { log('torch failed', e.name); }
  sendStatus();
}

async function watchBattery() {
  if (!navigator.getBattery) return;
  try {
    batteryInfo = await navigator.getBattery();
    for (const ev of ['levelchange', 'chargingchange']) batteryInfo.addEventListener(ev, sendStatus);
  } catch { batteryInfo = null; }
}

function sendStatus() {
  const m = msg.status(batteryInfo ? batteryInfo.level : null, batteryInfo ? batteryInfo.charging : null, torchOn);
  for (const v of viewers.values()) { try { if (v.conn.open) v.conn.send(m); } catch { /* channel closing */ } }
  const low = batteryInfo && !batteryInfo.charging && batteryInfo.level < 0.2;
  $('#cam-live-sub').textContent = low
    ? `Battery at ${Math.round(batteryInfo.level * 100)}%. Plug this phone in if you can.`
    : 'Keep this page open. You can dim the display to save battery.';
}

/* ---------- controls ---------- */
$('#cam-dim').addEventListener('click', () => { $('#dim').hidden = false; });
$('#dim').addEventListener('click', () => { $('#dim').hidden = true; });
$('#cam-newcode').addEventListener('click', () => {
  S.code = newCode(); localStorage.setItem(CODE_KEY, S.code); renderCode();
  for (const v of viewers.values()) { try { v.call?.close(); v.conn.close(); } catch { /* gone */ } }
  viewers.clear(); register(); refreshStatus();
});
export function onCameraStop(fn) { $('#cam-stop').addEventListener('click', () => { stopCamera(); fn(); }); }
