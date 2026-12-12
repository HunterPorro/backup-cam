// PROXIMITY AI. Runs on the Screen phone: it's usually the newer phone, and the
// old Camera phone is already busy encoding video.
//
//  1. Object detector: COCO-SSD lite (TF.js on WebGL), ~5–15 fps. Box size and
//     how low it reaches inside the guide-line corridor.
//  2. Depth model: Depth Anything V2 small (ONNX via transformers.js, WebGPU or
//     WASM) in a worker, ~1–4 fps. Compares how near the corridor looks against
//     the ground right behind the bumper, which catches walls and poles that the
//     detector has no name for.
//
// Scoring and fusion live in core/proximity.js so they can be unit tested.

import { S, log, prefs, params } from '../state.js';
import { loadScript } from './load-script.js';
import { scoreObjects, scoreDepth } from '../core/proximity.js';

let video = null, onUpdate = () => {}, onStatus = () => {};
let objModel = null, objLoading = false, worker = null, depthBusy = false, running = false, slowRuns = 0;
let depthForce = params.get('depth');
const grab = document.createElement('canvas');
const gctx = grab.getContext('2d', { willReadFrequently: true });
const wants = (kind) => S.ai.mode === 'both' || S.ai.mode === kind;
const frameReady = () => S.connected && video?.videoWidth && video.readyState >= 2;

/** Human-readable AI status for the settings sheet. */
export function aiStatusText() {
  const m = S.ai.mode;
  if (m === 'off') return 'Warnings are off. Guide lines still show.';
  const parts = [];
  if (m !== 'depth') parts.push(S.ai.objReady ? `Objects ready (${S.ai.objMs ?? '–'} ms)` : 'Loading the object model…');
  if (m !== 'objects') {
    parts.push(S.ai.depthError ? 'Depth model unavailable on this phone' : !S.ai.depthReady ? 'Loading the depth model…'
      : S.ai.depthSlow ? 'Depth model too slow here, so it is skipped' : `Depth ready (${S.ai.depthMs ?? '–'} ms)`);
  }
  return parts.map((t) => (/[.…]$/.test(t) ? t : t + '.')).join(' ');
}

export function startAI(videoEl, { update, status } = {}) {
  video = videoEl; if (update) onUpdate = update; if (status) onStatus = status;
  syncModels();
  if (!running) { running = true; objLoop(); depthLoop(); }
}

/** Call after the mode changes: loads whatever the new mode needs. */
export function syncModels() {
  S.ai.mode = prefs.mode;
  if (wants('objects') && !objModel && !objLoading) loadObjects();
  if (wants('depth') && !worker && !S.ai.depthError) loadDepth();
  onStatus();
}

async function loadObjects() {
  objLoading = true; onStatus();
  try {
    await loadScript('vendor/tf.min.js');
    await loadScript('vendor/coco-ssd.min.js');
    try { await window.tf.setBackend('webgl'); } catch { await window.tf.setBackend('cpu'); }
    await window.tf.ready();
    objModel = await window.cocoSsd.load({ base: 'lite_mobilenet_v2', modelUrl: new URL('vendor/ssdlite/model.json', location.href).href });
    S.ai.objReady = true; log('object model ready on', window.tf.getBackend());
  } catch (e) { log('object model failed', e.message); }
  objLoading = false; onStatus();
}

function loadDepth() {
  try { worker = new Worker(new URL('./depth-worker.js', import.meta.url), { type: 'module' }); }
  catch { S.ai.depthError = 'no module workers'; onStatus(); return; }
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'ready') { S.ai.depthReady = true; S.ai.depthDevice = m.device; log('depth ready on', m.device); onStatus(); }
    if (m.type === 'progress') onStatus(`Downloading the depth model, ${m.pct}%`);
    if (m.type === 'error') { S.ai.depthError = m.msg.slice(0, 60); depthBusy = false; log('depth error', m.msg); onStatus(); }
    if (m.type === 'result') onDepth(m);
  };
  worker.onerror = (e) => { S.ai.depthError = 'worker failed'; log('depth worker error', e.message); onStatus(); };
  worker.postMessage({ type: 'load', force: depthForce });
}

function onDepth(m) {
  depthBusy = false;
  Object.assign(S.ai, { depthMs: m.ms, depthRatio: m.ratio, depthAt: performance.now(), depthSlow: m.ms > 1500 });
  S.ai.depthRuns++;
  if (S.ai.depthSlow && /webgpu/.test(S.ai.depthDevice || '') && ++slowRuns >= 3 && !depthForce) {
    // The GPU path is slower than expected on this phone: fall back to the CPU (WASM) build.
    log('depth slow on webgpu, switching to wasm');
    depthForce = 'wasm'; worker.terminate(); worker = null; S.ai.depthReady = false; slowRuns = 0;
    loadDepth(); return;
  }
  S.ai.depthScore = scoreDepth(m.ratio);
  onUpdate({ depthMap: { map: m.map, w: m.mw, h: m.mh } });
}

async function objLoop() {
  const t0 = performance.now();
  if (objModel && frameReady() && wants('objects')) {
    try {
      const preds = await objModel.detect(video, 10, 0.4);
      S.ai.objMs = Math.round(performance.now() - t0); S.ai.objRuns++;
      // calibration is stored as the driver sees it; flip it back into camera coordinates
      const cal = prefs.mirror ? { ...prefs.calibration, center: 1 - prefs.calibration.center } : prefs.calibration;
      const r = scoreObjects(preds, video.videoWidth, video.videoHeight, { sensitivity: prefs.sens, cal });
      S.ai.objects = r.objects; S.ai.objScore = r.best;
      onUpdate({});
    } catch (e) { log('detect failed', e.message); }
  } else if (!wants('objects')) { S.ai.objects = []; S.ai.objScore = 0; }
  setTimeout(objLoop, Math.max(30, 110 - (performance.now() - t0)));
}

function depthLoop() {
  if (worker && S.ai.depthReady && !depthBusy && frameReady() && wants('depth')) {
    const w = 320, h = Math.round((320 * video.videoHeight) / video.videoWidth);
    grab.width = w; grab.height = h; gctx.drawImage(video, 0, 0, w, h);
    const img = gctx.getImageData(0, 0, w, h);
    depthBusy = true;
    worker.postMessage({ type: 'frame', w, h, data: img.data.buffer }, [img.data.buffer]);
  }
  setTimeout(depthLoop, 120);
}
