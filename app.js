// Backup Cam — phone-to-phone backup camera (static PWA, WebRTC via PeerJS cloud signaling)
const PREFIX = 'hp-backupcam-v1-';
const DEBUG = +(new URLSearchParams(location.search).get('debug') || 1);
const $ = (s) => document.querySelector(s);
const S = (window.bcam = {           // shared state, also read by the automated tests
  role: null, code: null, peerOpen: false, connected: false, frames: 0,
  link: null, rttMs: null, lagMs: null, fps: null,
  ai: { mode: 'both', objReady: false, depthReady: false, depthDevice: null, depthError: null,
        objMs: null, depthMs: null, preds: [], objScore: 0, depthScore: 0, depthRatio: null, depthRuns: 0, objRuns: 0 },
  zone: 'off', closeness: 0, log: [],
});
const log = (...a) => { const m = a.join(' '); S.log.push(`${new Date().toISOString().slice(11, 19)} ${m}`); if (S.log.length > 80) S.log.shift(); console.log('[bcam]', m); };
const prefs = JSON.parse(localStorage.getItem('bcam-prefs') || '{}');
const savePrefs = () => localStorage.setItem('bcam-prefs', JSON.stringify(prefs));

function show(id) { document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === id)); }

/* ---------------- wake lock ---------------- */
let wakeLock = null, wantWake = false;
async function keepAwake(on = true) {
  wantWake = on;
  try {
    if (on && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { log('wakelock', e.name); }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && wantWake && !wakeLock) keepAwake(true);
});

/* ---------------- routing ---------------- */
function route() {
  const h = location.hash;
  const m = h.match(/screen=(\d{6})/);
  if (m) { $('#join-code').value = m[1]; show('v-join'); return; }
  show('v-home');
}
$('#btn-camera').onclick = () => startCamera();
$('#btn-screen').onclick = () => { $('#join-code').value = localStorage.getItem('bcam-last') || ''; show('v-join'); $('#join-code').focus(); };
$('#join-home').onclick = () => { history.replaceState(null, '', location.pathname); show('v-home'); };
$('#join-go').onclick = () => {
  const c = $('#join-code').value.replace(/\D/g, '');
  if (c.length !== 6) { $('#join-code').focus(); return; }
  localStorage.setItem('bcam-last', c);
  startScreen(c);
};
$('#join-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#join-go').click(); });
route();

/* ======================================================================
   CAMERA ROLE
   ====================================================================== */
let camPeer = null, camStream = null, camConns = new Map(), camRetry = 0, camLeaving = false;
const newCode = () => String(Math.floor(100000 + Math.random() * 900000));

async function startCamera() {
  S.role = 'camera'; camLeaving = false;
  show('v-camera'); keepAwake(true);
  const st = $('#cam-status');
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
    });
  } catch (e) {
    st.textContent = 'Camera blocked: ' + e.name + '. Allow camera access in Safari settings and reload.';
    log('gum fail', e.name); return;
  }
  const track = camStream.getVideoTracks()[0];
  try { track.contentHint = 'motion'; } catch {}
  track.onended = () => { st.textContent = 'Camera stopped — reload the page'; st.classList.remove('live'); };
  $('#local-video').srcObject = camStream;
  S.code = localStorage.getItem('bcam-code') || newCode();
  localStorage.setItem('bcam-code', S.code);
  renderPairing();
  registerCamPeer();
}

function renderPairing() {
  $('#pair-code').textContent = S.code;
  const url = location.origin + location.pathname + '#screen=' + S.code;
  try {
    const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
    $('#qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { $('#qr').textContent = url; }
}

function registerCamPeer() {
  if (camLeaving) return;
  if (camPeer) { try { camPeer.destroy(); } catch {} }
  const st = $('#cam-status');
  st.textContent = 'Connecting to pairing service…'; st.classList.remove('live');
  const peer = camPeer = new Peer(PREFIX + S.code, { debug: DEBUG });
  peer.on('open', () => { camRetry = 0; S.peerOpen = true; if (!camConns.size) st.textContent = 'Ready · waiting for Screen phone'; log('cam peer open', S.code); });
  peer.on('connection', conn => onScreenConn(conn));
  peer.on('disconnected', () => {
    S.peerOpen = false; log('cam peer disconnected from broker');
    if (!peer.destroyed && !camLeaving) setTimeout(() => { try { peer.reconnect(); } catch { registerCamPeer(); } }, 1000);
  });
  peer.on('error', err => {
    log('cam peer error', err.type);
    if (peer !== camPeer || camLeaving) return;
    if (err.type === 'unavailable-id') {
      // old session may still hold the id for a few seconds after a reload
      camRetry++;
      if (camRetry > 4) { S.code = newCode(); localStorage.setItem('bcam-code', S.code); renderPairing(); camRetry = 0; }
      st.textContent = 'Reserving code…';
      setTimeout(registerCamPeer, 2500);
    } else if (['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected'].includes(err.type)) {
      st.textContent = 'No internet for pairing · retrying…';
      setTimeout(registerCamPeer, Math.min(8000, 1500 * ++camRetry));
    }
  });
}

function onScreenConn(conn) {
  log('screen connecting', conn.peer);
  // one viewer at a time: drop older ones
  for (const [id, c] of camConns) { try { c.call && c.call.close(); c.conn.close(); } catch {} camConns.delete(id); }
  const entry = { conn, call: null };
  camConns.set(conn.peer, entry);
  conn.on('open', () => {
    const call = camPeer.call(conn.peer, camStream);
    entry.call = call;
    const pc = call.peerConnection;
    tuneSender(pc);
    pc.addEventListener('connectionstatechange', () => {
      log('cam pc', pc.connectionState);
      updateCamStatus();
    });
    conn.send({ t: 'hello', w: camStream.getVideoTracks()[0].getSettings().width, h: camStream.getVideoTracks()[0].getSettings().height });
    updateCamStatus();
  });
  conn.on('data', d => {
    if (d && d.t === 'ping') conn.send({ t: 'pong', ts: d.ts });
    if (d && d.t === 'zone') { const z = d.zone; $('#dim-text').textContent = 'Streaming · ' + z.toUpperCase() + ' · tap to wake'; }
  });
  conn.on('close', () => { if (camConns.get(conn.peer) === entry) { try { entry.call && entry.call.close(); } catch {} camConns.delete(conn.peer); } updateCamStatus(); });
  conn.on('error', () => {});
}

async function tuneSender(pc) {
  // favour smooth, low-latency frames over sharpness
  const apply = async () => {
    for (const s of pc.getSenders()) {
      if (!s.track || s.track.kind !== 'video') continue;
      try {
        const p = s.getParameters();
        if (!p.encodings || !p.encodings.length) p.encodings = [{}];
        p.encodings[0].maxBitrate = 2_500_000;
        p.encodings[0].maxFramerate = 30;
        p.degradationPreference = 'maintain-framerate';
        await s.setParameters(p);
      } catch (e) { log('setParameters', e.name); }
    }
  };
  pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'connected') apply(); });
}

function updateCamStatus() {
  const st = $('#cam-status');
  const live = [...camConns.values()].some(e => e.call && e.call.peerConnection && e.call.peerConnection.connectionState === 'connected');
  S.connected = live;
  st.classList.toggle('live', live);
  st.textContent = live ? '● LIVE · streaming to Screen' : (camConns.size ? 'Screen phone found · connecting video…' : (S.peerOpen ? 'Ready · waiting for Screen phone' : 'Reconnecting…'));
  $('#pair-box').style.opacity = live ? '.35' : '1';
}

$('#cam-dim').onclick = () => $('#dim').classList.remove('hidden');
$('#dim').onclick = () => $('#dim').classList.add('hidden');
$('#cam-newcode').onclick = () => { S.code = newCode(); localStorage.setItem('bcam-code', S.code); renderPairing(); camConns.clear(); registerCamPeer(); };
$('#cam-home').onclick = () => {
  camLeaving = true; try { camPeer && camPeer.destroy(); } catch {}
  camStream && camStream.getTracks().forEach(t => t.stop());
  keepAwake(false); show('v-home');
};

/* ======================================================================
   SCREEN ROLE
   ====================================================================== */
let scrPeer = null, scrConn = null, scrCall = null, scrTimer = null, scrBackoff = 0, scrLeaving = false, lastPong = 0, lastFrameT = 0;
const video = $('#remote-video');

function startScreen(code) {
  S.role = 'screen'; S.code = code; scrLeaving = false;
  history.replaceState(null, '', location.pathname + '#screen=' + code);
  show('v-screen'); keepAwake(true);
  unlockAudio();
  applyPrefs();
  makeScreenPeer();
  startStatsLoop();
  startAI();
  resizeOverlay();
}

// Test mode (?loopback=1): feed this device's own camera into the Screen pipeline
// (AI, guide lines, beeps) without a second phone. Used for automated tests and
// for tuning sensitivity with one phone.
async function startLoopback() {
  S.role = 'screen'; S.code = 'loopback'; scrLeaving = true;
  show('v-screen'); keepAwake(true); unlockAudio(); applyPrefs();
  const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  video.srcObject = s; video.play().catch(() => {});
  S.connected = true; setLink('Test mode · this phone\'s camera', 'warn'); $('#lag-chip').textContent = 'Lag – (no link)';
  startAI(); resizeOverlay();
}
if (new URLSearchParams(location.search).get('loopback')) $('#btn-screen').onclick = startLoopback;

function setLink(text, cls) { const c = $('#link-chip'); c.textContent = text; c.className = 'chip ' + (cls || ''); }

function makeScreenPeer() {
  if (scrLeaving) return;
  if (scrPeer) { try { scrPeer.destroy(); } catch {} }
  setLink('Connecting…', 'warn');
  const peer = scrPeer = new Peer({ debug: DEBUG });
  peer.on('open', () => { S.peerOpen = true; log('screen peer open', peer.id); connectToCamera(); });
  peer.on('call', call => onCall(call));
  peer.on('disconnected', () => { S.peerOpen = false; if (!peer.destroyed && !scrLeaving) setTimeout(() => { try { peer.reconnect(); } catch { makeScreenPeer(); } }, 1000); });
  peer.on('error', err => {
    log('screen peer error', err.type);
    if (peer !== scrPeer || scrLeaving) return;
    if (err.type === 'peer-unavailable') { setLink('Camera phone not found · retrying', 'bad'); scheduleReconnect(); }
    else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) { setLink('No internet for pairing · retrying', 'bad'); setTimeout(makeScreenPeer, 3000); }
  });
}

function connectToCamera() {
  clearTimeout(scrTimer);
  if (!scrPeer || scrPeer.destroyed || scrLeaving) return;
  if (scrPeer.disconnected) { try { scrPeer.reconnect(); } catch {} scheduleReconnect(); return; }
  try { scrConn && scrConn.close(); } catch {}
  try { scrCall && scrCall.close(); } catch {}
  scrCall = null;
  log('connecting to camera', S.code);
  const conn = scrConn = scrPeer.connect(PREFIX + S.code, { reliable: true });
  conn.on('open', () => { lastPong = performance.now(); log('data open'); });
  setTimeout(() => { const pc = conn.peerConnection; if (pc) pc.addEventListener('iceconnectionstatechange', () => log('data ice', pc.iceConnectionState)); }, 0);
  conn.on('data', d => {
    if (!d) return;
    if (d.t === 'pong') { lastPong = performance.now(); S.rttMs = Math.round(performance.now() - d.ts); }
  });
  conn.on('close', () => { if (conn === scrConn) { log('data closed'); S.connected = false; setLink('Link lost · reconnecting', 'bad'); scheduleReconnect(); } });
  // give up on this attempt if nothing happens
  scrTimer = setTimeout(() => { if (!S.connected) { log('connect timeout'); connectToCamera(); } }, 12000);
}

function scheduleReconnect() {
  clearTimeout(scrTimer);
  if (scrLeaving) return;
  const delay = Math.min(5000, 1000 + 800 * scrBackoff++);
  scrTimer = setTimeout(connectToCamera, delay);
}

function onCall(call) {
  log('incoming video call');
  try { scrCall && scrCall !== call && scrCall.close(); } catch {}
  scrCall = call;
  call.answer();
  call.on('stream', stream => {
    video.srcObject = stream;
    video.play().catch(() => {});
  });
  const pc = call.peerConnection;
  let dropTimer = null;
  pc.addEventListener('connectionstatechange', () => {
    const s = pc.connectionState; log('screen pc', s);
    if (call !== scrCall) return;
    if (s === 'connected') { clearTimeout(dropTimer); clearTimeout(scrTimer); scrBackoff = 0; S.connected = true; }
    if (s === 'disconnected') { dropTimer = setTimeout(() => { if (pc.connectionState !== 'connected') { S.connected = false; setLink('Link lost · reconnecting', 'bad'); connectToCamera(); } }, 3000); }
    if (s === 'failed' || s === 'closed') { S.connected = false; setLink('Link lost · reconnecting', 'bad'); scheduleReconnect(); }
  });
}

// frame counter (polling works everywhere, incl. older iOS)
{ let t = -1; setInterval(() => { if (video.srcObject && video.currentTime !== t) { t = video.currentTime; S.frames++; lastFrameT = performance.now(); } }, 50); }
video.addEventListener('loadedmetadata', resizeOverlay);

let statsLoop = null;
function startStatsLoop() {
  clearInterval(statsLoop);
  let lastFrames = 0, lastT = performance.now();
  statsLoop = setInterval(async () => {
    if (scrConn && scrConn.open) { try { scrConn.send({ t: 'ping', ts: performance.now() }); } catch {} }
    if (scrConn && scrConn.open && S.zone) { try { scrConn.send({ t: 'zone', zone: S.zone }); } catch {} }
    // watchdog: video stalled or data link silent
    const now = performance.now();
    if (S.connected && ((lastFrameT && now - lastFrameT > 5000) || (lastPong && now - lastPong > 8000))) {
      log('watchdog: stalled, reconnecting'); S.connected = false; setLink('Video stalled · reconnecting', 'bad'); connectToCamera();
    }
    const pc = scrCall && scrCall.peerConnection;
    if (!pc) return;
    try {
      const stats = await pc.getStats();
      let pair = null, inb = null; const cands = {};
      stats.forEach(r => {
        if (r.type === 'transport' && r.selectedCandidatePairId) pair = stats.get(r.selectedCandidatePairId);
        if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded' && !pair) pair = r;
        if (r.type === 'inbound-rtp' && r.kind === 'video') inb = r;
        if (r.type === 'local-candidate' || r.type === 'remote-candidate') cands[r.id] = r;
      });
      let jb = 0;
      if (inb) {
        S.fps = inb.framesPerSecond != null ? Math.round(inb.framesPerSecond) : Math.round((S.frames - lastFrames) * 1000 / (now - lastT));
        if (inb.jitterBufferEmittedCount) jb = 1000 * inb.jitterBufferDelay / inb.jitterBufferEmittedCount;
      }
      lastFrames = S.frames; lastT = now;
      if (pair) {
        const l = cands[pair.localCandidateId] || stats.get(pair.localCandidateId), r = cands[pair.remoteCandidateId] || stats.get(pair.remoteCandidateId);
        const types = [l && l.candidateType, r && r.candidateType];
        const rtt = pair.currentRoundTripTime != null ? pair.currentRoundTripTime * 1000 : (S.rttMs || 0);
        S.link = types.includes('relay') ? 'relay' : (types.every(t => t === 'host') ? 'local' : 'p2p');
        S.lagMs = Math.round(rtt / 2 + jb + 35); // network one-way + jitter buffer + ~decode/display
        if (S.connected) {
          setLink(S.link === 'local' ? 'Direct · local Wi-Fi' : S.link === 'p2p' ? 'Direct · over internet' : 'Relayed · slower', S.link === 'relay' ? 'warn' : 'good');
        }
        const lc = $('#lag-chip');
        lc.textContent = `Lag ≈ ${S.lagMs} ms · ${S.fps ?? '–'} fps`;
        lc.className = 'chip ' + (S.lagMs < 150 ? 'good' : S.lagMs < 350 ? 'warn' : 'bad');
      }
    } catch (e) { /* ignore */ }
    $('#diag').textContent = `code ${S.code} · ${S.link || '-'} · frames ${S.frames} · obj ${S.ai.objMs ?? '-'}ms · depth ${S.ai.depthMs ?? '-'}ms (${S.ai.depthDevice || S.ai.depthError || 'loading'})`;
  }, 1000);
}

/* ---------------- settings sheet ---------------- */
function applyPrefs() {
  const d = { guides: true, mirror: true, boxes: true, mode: 'both', sens: 50, muted: false };
  for (const k in d) if (prefs[k] === undefined) prefs[k] = d[k];
  $('#opt-guides').checked = prefs.guides; $('#opt-mirror').checked = prefs.mirror; $('#opt-boxes').checked = prefs.boxes;
  $('#opt-mode').value = prefs.mode; $('#opt-sens').value = prefs.sens; $('#sens-val').textContent = prefs.sens + '%';
  video.classList.toggle('mirror', prefs.mirror);
  S.ai.mode = prefs.mode;
  $('#mute').textContent = prefs.muted ? '🔇' : '🔊';
}
$('#gear').onclick = () => $('#sheet').classList.toggle('hidden');
$('#opt-guides').onchange = e => { prefs.guides = e.target.checked; savePrefs(); };
$('#opt-mirror').onchange = e => { prefs.mirror = e.target.checked; savePrefs(); applyPrefs(); };
$('#opt-boxes').onchange = e => { prefs.boxes = e.target.checked; savePrefs(); };
$('#opt-mode').onchange = e => { prefs.mode = e.target.value; savePrefs(); applyPrefs(); startAI(); };
$('#opt-sens').oninput = e => { prefs.sens = +e.target.value; $('#sens-val').textContent = prefs.sens + '%'; savePrefs(); };
$('#mute').onclick = () => { unlockAudio(); prefs.muted = !prefs.muted; savePrefs(); applyPrefs(); };
$('#test-beep').onclick = () => { unlockAudio(); beepOnce(0.15); };
$('#scr-home').onclick = () => {
  scrLeaving = true; clearTimeout(scrTimer); clearInterval(statsLoop);
  try { scrPeer && scrPeer.destroy(); } catch {}
  S.connected = false; video.srcObject = null; keepAwake(false); setZone('off', 0);
  history.replaceState(null, '', location.pathname); show('v-home');
};

/* ======================================================================
   AUDIO — beeps speed up as you get closer, solid tone at STOP
   ====================================================================== */
let actx = null, beepTimer = null;
function unlockAudio() {
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {} // iOS 17+: play even with the silent switch on
  if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) actx = new AC(); }
  if (actx && actx.state !== 'running') actx.resume().catch(() => {});
  // iOS needs a sound started inside the tap to unlock
  if (actx) { const o = actx.createOscillator(), g = actx.createGain(); g.gain.value = 0.0001; o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.02); }
  setTimeout(() => $('#tap-audio').classList.toggle('hidden', !actx || actx.state === 'running' || S.role !== 'screen'), 300);
}
$('#tap-audio').onclick = () => { unlockAudio(); $('#tap-audio').classList.add('hidden'); };
function beepOnce(dur, freq = 1250) {
  if (!actx) return;
  const t = actx.currentTime, o = actx.createOscillator(), g = actx.createGain();
  o.type = 'square'; o.frequency.value = freq;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.008); g.gain.setValueAtTime(0.18, t + dur - 0.01); g.gain.linearRampToValueAtTime(0, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
let solid = null;
function audioTick() {
  clearTimeout(beepTimer);
  const z = S.zone, muted = prefs.muted || S.role !== 'screen';
  if (z === 'stop' && !muted && actx) {
    if (!solid) { const o = actx.createOscillator(), g = actx.createGain(); o.type = 'square'; o.frequency.value = 1250; g.gain.value = 0.15; o.connect(g).connect(actx.destination); o.start(); solid = { o, g }; }
    beepTimer = setTimeout(audioTick, 100); return;
  }
  if (solid) { try { solid.o.stop(); } catch {} solid = null; }
  if (z === 'close' && !muted) {
    // k: 0 just entered CLOSE → 1 nearly STOP
    const gap = 650 - 500 * Math.max(0, Math.min(1, S.closeness));
    beepOnce(0.08);
    beepTimer = setTimeout(audioTick, gap); return;
  }
  beepTimer = setTimeout(audioTick, 120);
}
audioTick();

/* ======================================================================
   OVERLAY — guide lines + detections
   ====================================================================== */
const ov = $('#overlay'), octx = ov.getContext('2d');
function resizeOverlay() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  ov.width = Math.round(ov.clientWidth * dpr); ov.height = Math.round(ov.clientHeight * dpr);
}
addEventListener('resize', resizeOverlay);
function videoRect() {
  // where the video actually sits inside the element (object-fit: contain)
  const W = ov.width, H = ov.height, vw = video.videoWidth || 16, vh = video.videoHeight || 9;
  const s = Math.min(W / vw, H / vh), w = vw * s, h = vh * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}
// corridor (guide-line path) in normalised video coords: bottom y=1 is right behind the bumper
const G = { yTop: 0.42, botL: 0.14, botR: 0.86, topL: 0.37, topR: 0.63, yRed: 0.84, yYel: 0.66 };
function corridorAt(y) { const t = Math.max(0, Math.min(1, (1 - y) / (1 - G.yTop))); const e = t * t * 0.15 + t * 0.85; return [G.botL + (G.topL - G.botL) * e, G.botR + (G.topR - G.botR) * e]; }

function drawOverlay() {
  requestAnimationFrame(drawOverlay);
  if (S.role !== 'screen') return;
  const W = ov.width, H = ov.height; octx.clearRect(0, 0, W, H);
  const r = videoRect(), px = (x, y) => [r.x + x * r.w, r.y + y * r.h];
  const lw = Math.max(3, r.w / 220);
  if (prefs.guides) {
    const seg = (y0, y1, col) => {
      for (const side of [0, 1]) {
        octx.beginPath();
        for (let i = 0; i <= 12; i++) { const y = y0 + (y1 - y0) * i / 12; const p = px(corridorAt(y)[side], y); i ? octx.lineTo(...p) : octx.moveTo(...p); }
        octx.strokeStyle = 'rgba(0,0,0,.55)'; octx.lineWidth = lw + 3; octx.stroke();
        octx.strokeStyle = col; octx.lineWidth = lw; octx.stroke();
      }
      // cross arc at the far end of each band
      const [a, b] = corridorAt(y1), cy = y1, sag = 0.018;
      octx.beginPath(); octx.moveTo(...px(a, cy)); octx.quadraticCurveTo(...px((a + b) / 2, cy + sag), ...px(b, cy));
      octx.strokeStyle = 'rgba(0,0,0,.55)'; octx.lineWidth = lw + 3; octx.stroke(); octx.strokeStyle = col; octx.lineWidth = lw; octx.stroke();
    };
    seg(1.0, G.yRed, '#ff3b30'); seg(G.yRed, G.yYel, '#ffcc00'); seg(G.yYel, G.yTop, '#34c759');
  }
  if (prefs.boxes && S.ai.preds.length) {
    octx.font = `${Math.round(lw * 4.5)}px -apple-system,sans-serif`; octx.textBaseline = 'bottom';
    for (const p of S.ai.preds) {
      let [x, y, w, h] = p.n; if (prefs.mirror) x = 1 - x - w;
      const [X, Y] = px(x, y), Wd = w * r.w, Ht = h * r.h;
      const col = p.zone === 'stop' ? '#ff3b30' : p.zone === 'close' ? '#ffcc00' : p.inPath ? '#34c759' : 'rgba(255,255,255,.6)';
      octx.strokeStyle = col; octx.lineWidth = lw * 0.8; octx.strokeRect(X, Y, Wd, Ht);
      const label = `${p.cls}`; const tw = octx.measureText(label).width + 10;
      octx.fillStyle = 'rgba(0,0,0,.6)'; octx.fillRect(X, Y - lw * 5.5, tw, lw * 5.5); octx.fillStyle = col; octx.fillText(label, X + 5, Y - 2);
    }
  }
}
requestAnimationFrame(drawOverlay);

/* ======================================================================
   PROXIMITY AI (runs on the Screen phone: it's the newer phone, and the old
   Camera phone is already busy encoding video)
   1) Object detector (COCO-SSD lite, TF.js WebGL, ~5-15 fps): box size +
      how low it reaches in the frame, inside the guide-line corridor.
   2) Depth AI (Depth Anything V2 small, ONNX via transformers.js, WebGPU or
      WASM, in a worker, ~1-4 fps): relative depth of the corridor vs. the
      ground right behind the bumper. Catches walls/poles the detector can't name.
   Final zone = the more cautious of the two. It's an estimate.
   ====================================================================== */
let slowCount = 0, depthForce = new URLSearchParams(location.search).get('depth');
let objModel = null, objLoading = false, depthWorker = null, depthBusy = false, aiLoopOn = false;
const grab = document.createElement('canvas'); const gctx = grab.getContext('2d', { willReadFrequently: true });

function thresholds() { const shift = (prefs.sens - 50) / 50 * 0.15; return { close: 0.5 - shift, stop: 0.78 - shift }; }

async function startAI() {
  const mode = prefs.mode; S.ai.mode = mode;
  const chip = $('#ai-chip');
  if (mode === 'off') { chip.textContent = 'Warnings off'; chip.className = 'chip warn'; setZone('off', 0); return; }
  if ((mode === 'both' || mode === 'objects') && !objModel && !objLoading) loadObj();
  if ((mode === 'both' || mode === 'depth') && !depthWorker) loadDepth();
  if (!aiLoopOn) { aiLoopOn = true; objLoop(); depthLoop(); }
  updateAiChip();
}
function updateAiChip() {
  const c = $('#ai-chip'), m = S.ai.mode;
  if (m === 'off') return;
  const parts = [];
  if (m !== 'depth') parts.push(S.ai.objReady ? 'Objects ✓' : 'Objects…');
  if (m !== 'objects') parts.push(S.ai.depthReady ? (S.ai.depthSlow ? 'Depth too slow' : 'Depth ✓') : S.ai.depthError ? 'Depth ✕' : 'Depth…');
  c.textContent = 'AI: ' + parts.join(' · '); c.className = 'chip ' + ((S.ai.objReady || S.ai.depthReady) ? 'good' : 'warn');
}

async function loadObj() {
  objLoading = true;
  try {
    while (!window.tf || !window.cocoSsd) await new Promise(r => setTimeout(r, 100));
    try { await tf.setBackend('webgl'); } catch { await tf.setBackend('cpu'); }
    await tf.ready();
    objModel = await cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: new URL('vendor/ssdlite/model.json', location.href).href });
    S.ai.objReady = true; log('object model ready on', tf.getBackend());
  } catch (e) { log('object model failed', e.message); }
  objLoading = false; updateAiChip();
}

function loadDepth() {
  try {
    depthWorker = new Worker(new URL('depth-worker.js', import.meta.url), { type: 'module' });
  } catch (e) { S.ai.depthError = 'no module workers'; updateAiChip(); return; }
  depthWorker.onmessage = e => {
    const m = e.data;
    if (m.type === 'ready') { S.ai.depthReady = true; S.ai.depthDevice = m.device; log('depth ready on', m.device); updateAiChip(); }
    if (m.type === 'progress') { $('#ai-chip').textContent = `Depth AI ${m.pct}%`; }
    if (m.type === 'error') { S.ai.depthError = m.msg.slice(0, 40); log('depth error', m.msg); updateAiChip(); depthBusy = false; }
    if (m.type === 'result') {
      depthBusy = false; S.ai.depthMs = m.ms; S.ai.depthRuns++;
      S.ai.depthRatio = m.ratio; S.ai.depthAt = performance.now();
      S.ai.depthSlow = m.ms > 1500; updateAiChip();
      if (S.ai.depthSlow && /webgpu/.test(S.ai.depthDevice || '') && ++slowCount >= 3 && !depthForce) {
        // GPU path is slower than expected on this phone: fall back to the CPU (WASM) model
        log('depth slow on webgpu, switching to wasm'); depthForce = 'wasm'; depthWorker.terminate(); depthWorker = null;
        S.ai.depthReady = false; depthBusy = false; slowCount = 0; loadDepth(); return;
      }
      { const th = thresholds(), sc = Math.max(0, Math.min(1, (m.ratio - 0.35) / 0.65)); S.ai.depthZone = sc >= th.stop ? 'stop' : sc >= th.close ? 'close' : 'clear'; }
      // ratio ~0.3-0.6 on open ground; →1 when something stands in the corridor as close as the bumper-area ground
      S.ai.depthScore = Math.max(0, Math.min(1, (m.ratio - 0.35) / 0.65));
      drawInset(m.map, m.mw, m.mh);
      fuse();
    }
  };
  depthWorker.onerror = e => { S.ai.depthError = 'worker failed'; log('depth worker error', e.message); updateAiChip(); };
  depthWorker.postMessage({ type: 'load', force: depthForce });
}

function frameReady() { return S.connected && video.videoWidth && video.readyState >= 2; }

async function objLoop() {
  const t0 = performance.now();
  if (objModel && frameReady() && (S.ai.mode === 'both' || S.ai.mode === 'objects')) {
    try {
      const preds = await objModel.detect(video, 10, 0.4);
      S.ai.objMs = Math.round(performance.now() - t0); S.ai.objRuns++;
      scoreObjects(preds);
      fuse();
    } catch (e) { log('detect err', e.message); }
  }
  setTimeout(objLoop, Math.max(30, 110 - (performance.now() - t0)));
}

const IGNORE = new Set(['tv', 'laptop', 'cell phone', 'book', 'clock', 'remote', 'keyboard', 'mouse']);
function scoreObjects(preds) {
  const vw = video.videoWidth, vh = video.videoHeight, th = thresholds();
  let best = 0; const out = [];
  for (const p of preds) {
    if (IGNORE.has(p.class)) continue;
    const [x, y, w, h] = [p.bbox[0] / vw, p.bbox[1] / vh, p.bbox[2] / vw, p.bbox[3] / vh];
    const bottom = Math.min(1, y + h);
    const [cl, cr] = corridorAt(bottom);
    const overlap = Math.max(0, Math.min(x + w, cr) - Math.max(x, cl)) / Math.max(0.01, Math.min(w, cr - cl));
    const inPath = overlap > 0.2;
    // nearer things reach lower in the frame and look bigger
    const low = Math.max(0, (bottom - G.yTop) / (1 - G.yTop));
    let score = Math.max(low * 0.9, Math.min(1, h * 1.15), Math.min(1, Math.sqrt(w * h) * 1.1));
    if (!inPath) score *= 0.55;
    const zone = score >= th.stop ? 'stop' : score >= th.close ? 'close' : 'clear';
    out.push({ cls: p.class, score: +p.score.toFixed(2), n: [x, y, w, h], inPath, prox: +score.toFixed(2), zone });
    best = Math.max(best, score);
  }
  S.ai.preds = out; S.ai.objScore = best;
}

async function depthLoop() {
  if (depthWorker && S.ai.depthReady && !depthBusy && frameReady() && (S.ai.mode === 'both' || S.ai.mode === 'depth')) {
    const w = 320, h = Math.round(320 * video.videoHeight / video.videoWidth);
    grab.width = w; grab.height = h; gctx.drawImage(video, 0, 0, w, h);
    const img = gctx.getImageData(0, 0, w, h);
    depthBusy = true;
    depthWorker.postMessage({ type: 'frame', w, h, data: img.data.buffer }, [img.data.buffer]);
  }
  setTimeout(depthLoop, 120);
}

function drawInset(map, mw, mh) {
  const c = $('#depth-inset'); c.classList.remove('hidden');
  c.width = mw; c.height = mh; const cx = c.getContext('2d'); const id = cx.createImageData(mw, mh);
  for (let i = 0; i < map.length; i++) { const v = map[i]; id.data[i * 4] = v; id.data[i * 4 + 1] = v * 0.6; id.data[i * 4 + 2] = 255 - v; id.data[i * 4 + 3] = 255; }
  cx.putImageData(id, 0, 0);
  c.style.transform = prefs.mirror ? 'scaleX(-1)' : '';
}

let zoneHoldUntil = 0;
function fuse() {
  const m = S.ai.mode, th = thresholds();
  const sObj = m === 'depth' ? 0 : S.ai.objScore;
  // a depth answer about a frame that's >1.5 s old is useless while reversing: ignore it
  const depthFresh = S.ai.depthAt && performance.now() - S.ai.depthAt < 1500 && !S.ai.depthSlow;
  const sDep = (m === 'objects' || !S.ai.depthReady || !depthFresh) ? 0 : S.ai.depthScore;
  const s = Math.max(sObj, sDep);
  const z = s >= th.stop ? 'stop' : s >= th.close ? 'close' : 'clear';
  const rank = { off: 0, clear: 1, close: 2, stop: 3 };
  const now = performance.now();
  // escalate instantly, relax only after things stay calmer for 700 ms
  if (rank[z] >= rank[S.zone] || now > zoneHoldUntil) {
    if (rank[z] >= rank[S.zone]) zoneHoldUntil = now + 700;
    setZone(z, (s - th.close) / (th.stop - th.close));
  } else S.closeness = Math.max(S.closeness * 0.9, (s - th.close) / (th.stop - th.close));
}
function setZone(z, k) {
  const prev = S.zone; S.zone = z; S.closeness = Math.max(0, Math.min(1, k || 0));
  const el = $('#zone'); el.className = 'zone z-' + z;
  $('#zone-name').textContent = z === 'off' ? '–' : z === 'clear' ? 'CLEAR' : z === 'close' ? 'CLOSE' : 'STOP';
  if (prev !== z) audioTick();
}
