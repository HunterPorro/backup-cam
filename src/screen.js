// SCREEN ROLE: the phone up front. Shows the video, draws the guide lines,
// runs the proximity AI and turns it into the CLEAR / CLOSE / STOP readout,
// beeps and vibration.

import { S, log, prefs, savePrefs, params } from './state.js';

// inside the landing page's previews: silent, no buzzing, no prompts
const EMBED = params.has('embed');
import { $, show, toast, segmented } from './ui/dom.js';
import { keepAwake } from './ui/wake-lock.js';
import { unlockAudio, audioReady, setWarning, beep } from './ui/audio.js';
import { initOverlay, resize as resizeOverlay, setCalibrating, resetCalibration } from './ui/overlay.js';
import { ScreenLink, LINK } from './net/screen-link.js';
import { readLinkStats } from './net/stats.js';
import { startAI, syncModels, aiStatusText } from './ai/pipeline.js';
import { thresholds, fuseScores, ZoneFilter, scoreObjects } from './core/proximity.js';
import { hapticFor } from './core/cadence.js';
import { linkHealth, routeLabel } from './core/link-quality.js';
import { meanLuma, NightDetector, nightFilter } from './core/luminance.js';
import { formatCode } from './core/pairing.js';
import { msg } from './core/protocol.js';
import { createDemoScene } from './demo/scene.js';

const video = $('#remote-video');
const ambient = $('#remote-ambient');

/** The picture, plus a blurred copy that fills the letterbox when the shapes don't match. */
function setStream(stream) {
  video.srcObject = stream; ambient.srcObject = stream;
  video.play().catch(() => {}); ambient.play().catch(() => {});
}
const view = $('#v-screen');
const zoneFilter = new ZoneFilter();
const night = new NightDetector();
let link = null, statsTimer = null, prevInbound = null, lastFrameAt = 0, demo = null, demoTimer = null, onExit = () => {};
let overlayReady = false, uiReady = false;

/* ======================= entry points ======================= */

export function startScreen(code, { exit } = {}) {
  setup(exit);
  S.role = 'screen'; S.code = code; S.connected = false;
  history.replaceState(null, '', location.pathname + location.search + '#join=' + code);
  $('#wait-code').textContent = formatCode(code);
  showWait(LINK.BROKER);
  link = new ScreenLink(code);
  link.addEventListener('state', (e) => onLinkState(e.detail));
  link.addEventListener('stream', (e) => setStream(e.detail));
  link.addEventListener('message', (e) => onCameraMessage(e.detail));
  link.start();
  startStats();
  startAI(video, { update: onAiUpdate, status: renderAiStatus });
}

/** Test mode (?loopback=1): this phone's own camera goes through the Screen pipeline. */
export async function startLoopback({ exit } = {}) {
  setup(exit);
  S.role = 'screen'; S.code = 'loopback';
  const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  setStream(s);
  setLive(true);
  setLinkChip({ bars: 4, label: 'Test mode', tone: 'warn' });
  startAI(video, { update: onAiUpdate, status: renderAiStatus });
}

/** Demo: a simulated garage scene with a scripted distance. */
export function startDemo({ exit } = {}) {
  S.role = 'demo'; S.code = 'demo';
  setup(exit);
  demo = createDemoScene();
  if (!demo.stream) { toast('This browser cannot run the demo.'); leave(); return; }
  setStream(demo.stream);
  $('#demo-banner').hidden = false;
  setLive(true);
  setLinkChip({ bars: 4, label: 'Simulated', tone: 'good' });
  clearInterval(demoTimer);
  demoTimer = setInterval(() => {
    // the parked car in the simulated feed goes through the same scoring as a real detection
    const { box } = demo.reading();
    if (!box) return;
    const cal = prefs.mirror ? { ...prefs.calibration, center: 1 - prefs.calibration.center } : prefs.calibration;
    const r = scoreObjects([{ class: 'car', score: 1, bbox: [box.x, box.y, box.w, box.h] }], 1, 1, { sensitivity: prefs.sens, cal });
    S.ai.objects = r.objects; S.ai.objScore = r.best;
    applyScore(r.best);
  }, 80);
}

/* ======================= one-time UI wiring ======================= */

function setup(exit) {
  onExit = exit || onExit;
  show('v-screen');
  keepAwake(true);
  if (!EMBED) {
    if (unlockAudio()) setWarning({ enabled: true });
    setTimeout(() => { $('#tap-audio').hidden = audioReady(); }, 400);
    // any tap on the view counts as the gesture browsers want before they beep
    $('#v-screen').addEventListener('pointerdown', () => {
      if (audioReady()) return;
      unlockAudio(); setWarning({ enabled: true }); $('#tap-audio').hidden = true;
    }, { once: true });
  }
  if (!overlayReady) { initOverlay(video); overlayReady = true; }
  if (!uiReady) { wireUi(); uiReady = true; }
  applyPrefs();
  zoneFilter.reset(); setZone('off', 0);
  requestAnimationFrame(resizeOverlay);
}

function setLive(live) {
  S.connected = live;
  view.classList.toggle('is-live', live);
  if (!live) setZone('off', 0);
}

function showWait(state) {
  const copy = {
    [LINK.BROKER]: ['Reaching the pairing service', null],
    [LINK.SEARCHING]: ['Looking for the Camera phone', null],
    [LINK.NOT_FOUND]: ['No Camera phone with this code yet', 'Check that the Camera phone shows this code. Still trying.'],
    [LINK.OPENING]: ['Camera found. Starting the video', null],
    [LINK.LOST]: ['Connection lost. Reconnecting', 'Keep the Camera phone unlocked with the page open.'],
    [LINK.OFFLINE]: ['No internet for pairing', 'Pairing needs a connection. Video can then go phone to phone.'],
  }[state];
  if (!copy) return;
  $('#wait-title').textContent = copy[0];
  const code = document.createElement('b'); code.textContent = formatCode(S.code);
  $('#wait-sub').replaceChildren(...(copy[1] ? [copy[1] + ' '] : []), 'Code ', code);
  $('#scr-wait').classList.toggle('bad', [LINK.NOT_FOUND, LINK.OFFLINE, LINK.LOST].includes(state));
}

function onLinkState(state) {
  if (state === LINK.LIVE) {
    setLive(true);
    if (navigator.vibrate) navigator.vibrate(30);
    return;
  }
  setLive(false);
  showWait(state);
  setLinkChip({ bars: 0, label: state === LINK.LOST ? 'Reconnecting' : 'Connecting', tone: state === LINK.LOST ? 'bad' : 'idle' });
}

function onCameraMessage(m) {
  if (m.t === 'hello') { S.camera.torch = m.torch; $('#torch-btn').hidden = !m.torch; }
  if (m.t === 'status') {
    S.camera.battery = m.battery; S.camera.charging = m.charging; S.camera.torchOn = m.torchOn;
    $('#torch-btn').setAttribute('aria-pressed', m.torchOn);
    const chip = $('#batt-chip');
    if (m.battery == null) { chip.hidden = true; return; }
    const pct = Math.round(m.battery * 100);
    chip.hidden = false;
    chip.textContent = `Camera ${pct}%${m.charging ? ' charging' : ''}`;
    chip.className = 'chip' + (!m.charging && pct < 15 ? ' bad' : !m.charging && pct < 30 ? ' warn' : '');
  }
}

/* ======================= stats, night view ======================= */

// count real frames by polling currentTime: works everywhere, including older iOS
setInterval(() => { if (video.srcObject && video.currentTime !== video._t) { video._t = video.currentTime; S.frames++; lastFrameAt = performance.now(); } }, 50);

function startStats() {
  clearInterval(statsTimer);
  statsTimer = setInterval(async () => {
    link?.heartbeat(lastFrameAt);
    if (link && S.zone) link.send(msg.zone(S.zone));
    try {
      const st = await readLinkStats(link?.peerConnection, prevInbound);
      if (st) {
        prevInbound = st.inbound;
        Object.assign(S.link, { route: st.route, rttMs: st.rttMs ?? link.rttMs, lagMs: st.lagMs, fps: st.fps, lossPct: st.lossPct });
        if (S.connected) {
          const h = linkHealth(S.link);
          S.link.bars = h.bars;
          setLinkChip({ ...h, label: `${h.label}${S.link.lagMs != null ? ` · ${S.link.lagMs} ms` : ''}` });
        }
      }
    } catch { /* stats are best-effort */ }
    renderDiag();
  }, 1000);
}

function setLinkChip({ bars, label, tone }) {
  const chip = $('#link-chip');
  chip.dataset.tone = tone;
  $('#link-label').textContent = label;
  [...$('#link-bars').children].forEach((b, i) => b.classList.toggle('on', i < bars));
}

const lumaCanvas = document.createElement('canvas'); lumaCanvas.width = 32; lumaCanvas.height = 18;
const lumaCtx = lumaCanvas.getContext('2d', { willReadFrequently: true });
setInterval(() => {
  if (!S.connected || !video.videoWidth) return;
  let on = prefs.night === 'on';
  // The demo scene is a lit render, so auto night view would only grey it out.
  if (prefs.night === 'auto' && S.role !== 'demo') {
    try { lumaCtx.drawImage(video, 0, 0, 32, 18); S.night.level = meanLuma(lumaCtx.getImageData(0, 0, 32, 18).data, 1); on = night.update(S.night.level); }
    catch { on = false; }
  }
  if (prefs.night === 'off') on = false;
  if (on !== S.night.on) { S.night.on = on; if (on && prefs.night === 'auto') toast('It\'s dark, so night view is on. Warnings are less reliable in low light.'); }
  video.style.filter = on ? nightFilter(prefs.night === 'on' ? 0.1 : S.night.level) : '';
  $('#night-chip').hidden = !on;
}, 500);

/* ======================= warnings ======================= */

function onAiUpdate({ depthMap } = {}) {
  if (depthMap) drawInset(depthMap);
  applyScore(fuseScores({
    mode: S.ai.mode, objectScore: S.ai.objScore, depthScore: S.ai.depthReady ? S.ai.depthScore : 0,
    depthAgeMs: S.ai.depthAt ? performance.now() - S.ai.depthAt : Infinity, depthSlow: S.ai.depthSlow,
  }));
}

function applyScore(score) {
  if (!S.connected || prefs.mode === 'off') return;
  const prev = S.zone;
  const r = zoneFilter.update(score, thresholds(prefs.sens));
  setZone(r.zone, r.closeness);
  if (r.changed && prefs.haptics && !EMBED && navigator.vibrate) { const p = hapticFor(prev, r.zone); if (p) navigator.vibrate(p); }
}

const ZONE_WORD = { off: 'Ready', clear: 'CLEAR', close: 'CLOSE', stop: 'STOP' };
function setZone(zone, closeness) {
  S.zone = zone; S.closeness = closeness;
  const pdc = $('#pdc');
  if (pdc.dataset.zone !== zone) { pdc.dataset.zone = zone; $('#zone-name').textContent = prefs.mode === 'off' && zone === 'off' ? 'Warnings off' : ZONE_WORD[zone]; }
  pdc.style.setProperty('--k', closeness.toFixed(2));
  setWarning({ zone, closeness, muted: prefs.muted || EMBED });
}

function drawInset({ map, w, h }) {
  const c = $('#depth-inset');
  if (!prefs.boxes) { c.hidden = true; return; }
  c.hidden = false; c.width = w; c.height = h;
  const cx = c.getContext('2d'), id = cx.createImageData(w, h);
  for (let i = 0; i < map.length; i++) { const v = map[i]; id.data[i * 4] = v; id.data[i * 4 + 1] = v * 0.62; id.data[i * 4 + 2] = 255 - v; id.data[i * 4 + 3] = 255; }
  cx.putImageData(id, 0, 0);
  c.style.transform = prefs.mirror ? 'scaleX(-1)' : '';
}

/* ======================= settings ======================= */

function applyPrefs() {
  video.classList.toggle('mirror', prefs.mirror);
  $('#opt-guides').checked = prefs.guides; $('#opt-mirror').checked = prefs.mirror;
  $('#opt-boxes').checked = prefs.boxes; $('#opt-haptics').checked = prefs.haptics;
  $('#opt-haptics').closest('.toggle').hidden = !navigator.vibrate;
  $('#opt-sens').value = prefs.sens; renderSens();
  $('#mute').setAttribute('aria-pressed', prefs.muted);
  $('#mute').setAttribute('aria-label', prefs.muted ? 'Turn warning sounds on' : 'Mute warning sounds');
  if (!prefs.boxes) $('#depth-inset').hidden = true;
  renderAiStatus();
}

function renderSens() {
  const s = $('#opt-sens');
  $('#sens-val').textContent = prefs.sens === 50 ? 'Standard' : prefs.sens > 50 ? `+${prefs.sens - 50}` : `${prefs.sens - 50}`;
  s.style.setProperty('--fill', prefs.sens + '%');
}

function renderAiStatus(progressText) {
  $('#mode-help').textContent = S.role === 'demo'
    ? 'In the demo, warnings follow the simulated distance, so no models are loaded.'
    : progressText || aiStatusText();
}

function renderDiag() {
  const rows = [
    ['Code', S.code ? formatCode(S.code) : '–'],
    ['Route', routeLabel(S.link.route)],
    ['Lag', S.link.lagMs != null ? `about ${S.link.lagMs} ms` : '–'],
    ['Frame rate', S.link.fps != null ? `${S.link.fps} fps` : '–'],
    ['Packet loss', `${S.link.lossPct.toFixed(1)}%`],
    ['Object model', S.ai.objReady ? `${S.ai.objMs ?? '–'} ms per frame` : 'loading'],
    ['Depth model', S.ai.depthError ? 'unavailable' : S.ai.depthReady ? `${S.ai.depthMs ?? '–'} ms on ${S.ai.depthDevice}` : 'loading'],
  ];
  const dl = $('#diag'); dl.replaceChildren();
  for (const [k, v] of rows) { const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = k; dd.textContent = v; dl.append(dt, dd); }
}

function openSheet(open) {
  const sheet = $('#sheet');
  // closing with focus inside would drop it to the page; hand it back to the gear
  if (!open && sheet.contains(document.activeElement)) $('#gear').focus({ preventScroll: true });
  sheet.classList.toggle('open', open);
  sheet.setAttribute('aria-hidden', !open);
  sheet.inert = !open;
  $('#scrim').hidden = !open;
  $('#gear').setAttribute('aria-expanded', open);
  if (open) { renderDiag(); renderAiStatus(); sheet.querySelector('.seg button[aria-checked="true"]')?.focus({ preventScroll: true }); }
}

function wireUi() {
  $('#gear').addEventListener('click', () => openSheet(!$('#sheet').classList.contains('open')));
  $('#scrim').addEventListener('click', () => openSheet(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape') openSheet(false); });

  segmented($('#opt-mode'), prefs.mode, (v) => { prefs.mode = v; savePrefs(); if (S.role !== 'demo') syncModels(); if (v === 'off') setZone('off', 0); renderAiStatus(); });
  segmented($('#opt-night'), prefs.night, (v) => { prefs.night = v; savePrefs(); });
  const bindToggle = (id, key, after) => $(id).addEventListener('change', (e) => { prefs[key] = e.target.checked; savePrefs(); applyPrefs(); after?.(); });
  bindToggle('#opt-guides', 'guides'); bindToggle('#opt-mirror', 'mirror'); bindToggle('#opt-boxes', 'boxes'); bindToggle('#opt-haptics', 'haptics');
  $('#opt-sens').addEventListener('input', (e) => { prefs.sens = +e.target.value; renderSens(); savePrefs(); });

  $('#mute').addEventListener('click', () => { unlockAudio(); prefs.muted = !prefs.muted; savePrefs(); applyPrefs(); setWarning({ enabled: true, muted: prefs.muted }); toast(prefs.muted ? 'Warning sounds off' : 'Warning sounds on', 1400); });
  $('#test-beep').addEventListener('click', () => { unlockAudio(); setWarning({ enabled: true }); beep(120, 1250); });
  $('#tap-audio').addEventListener('click', () => { unlockAudio(); setWarning({ enabled: true }); $('#tap-audio').hidden = true; });
  $('#torch-btn').addEventListener('click', () => { const on = $('#torch-btn').getAttribute('aria-pressed') !== 'true'; link?.send(msg.torch(on)); $('#torch-btn').setAttribute('aria-pressed', on); });

  $('#calib-start').addEventListener('click', () => { openSheet(false); view.classList.add('calibrating'); $('#calib-bar').hidden = false; setCalibrating(true); });
  $('#calib-done').addEventListener('click', () => { view.classList.remove('calibrating'); $('#calib-bar').hidden = true; setCalibrating(false); toast('Guide lines saved'); });
  $('#calib-reset').addEventListener('click', () => resetCalibration());

  $('#scr-disconnect').addEventListener('click', () => { openSheet(false); leave(); });
  $('#wait-cancel').addEventListener('click', () => leave({ toJoin: true }));
  $('#demo-exit').addEventListener('click', () => leave());
}

/** Tear everything down and go back. */
export function leave({ toJoin = false } = {}) {
  link?.close(); link = null;
  clearInterval(statsTimer); clearInterval(demoTimer);
  demo?.stop(); demo = null;
  video.srcObject?.getTracks?.().forEach((t) => t.stop());
  video.srcObject = null; ambient.srcObject = null; video.style.filter = '';
  $('#demo-banner').hidden = true; $('#batt-chip').hidden = true; $('#torch-btn').hidden = true; $('#night-chip').hidden = true;
  view.classList.remove('calibrating'); $('#calib-bar').hidden = true; setCalibrating(false);
  setLive(false); setWarning({ zone: 'off', closeness: 0 });
  S.ai.objects = []; S.role = null;
  keepAwake(false);
  history.replaceState(null, '', location.pathname + location.search);
  log('screen left');
  onExit({ toJoin });
}
