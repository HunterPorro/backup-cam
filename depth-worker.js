// Depth Anything V2 (small) in a worker. Outputs relative inverse depth (bigger = closer).
import { AutoModel, AutoProcessor, RawImage, env } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
env.allowLocalModels = false;
const MODEL = 'onnx-community/depth-anything-v2-small';
let model, processor, device;

async function load(force) {
  const progress = p => { if (p.status === 'progress' && p.total) postMessage({ type: 'progress', pct: Math.round(p.loaded / p.total * 100) }); };
  processor = await AutoProcessor.from_pretrained(MODEL);
  // small input = fast. multiples of 14 (ViT patch size), 16:9-ish
  processor.image_processor.size = { width: 266, height: 154 };
  processor.image_processor.keep_aspect_ratio = false;
  processor.image_processor.do_pad = false;
  const tries = [];
  if (force !== 'wasm' && self.navigator && navigator.gpu) tries.push(['webgpu', 'fp16'], ['webgpu', 'fp32']);
  tries.push(['wasm', 'q8']);
  let lastErr;
  for (const [dev, dtype] of tries) {
    try {
      model = await AutoModel.from_pretrained(MODEL, { device: dev, dtype, progress_callback: progress });
      device = `${dev}/${dtype}`;
      // warm-up
      await run(new RawImage(new Uint8ClampedArray(266 * 154 * 4).fill(128), 266, 154, 4));
      return device;
    } catch (e) { lastErr = e; model = null; }
  }
  throw lastErr;
}

async function run(img) {
  const inputs = await processor(img.rgb());
  const { predicted_depth } = await model(inputs);
  return predicted_depth;
}

function pct(arr, p) { if (!arr.length) return 0; arr.sort((a, b) => a - b); return arr[Math.min(arr.length - 1, Math.floor(p * arr.length))]; }

function analyse(t) {
  const dims = t.dims, H = dims[dims.length - 2], W = dims[dims.length - 1], d = t.data;
  const band = (y0, y1, x0, x1) => { const v = []; for (let y = Math.floor(y0 * H); y < Math.ceil(y1 * H); y++) for (let x = Math.floor(x0 * W); x < Math.ceil(x1 * W); x++) v.push(d[y * W + x]); return v; };
  // ground just behind the bumper (bottom of frame, centre) is our "very close" reference
  const ref = pct(band(0.86, 1.0, 0.3, 0.7), 0.5);
  // what's standing in the driving corridor further up the frame
  const mid = pct(band(0.42, 0.8, 0.3, 0.7), 0.8);
  let mn = Infinity, mx = -Infinity; for (let i = 0; i < d.length; i++) { if (d[i] < mn) mn = d[i]; if (d[i] > mx) mx = d[i]; }
  const ratio = ref > 1e-6 ? Math.min(1.5, Math.max(0, (mid - mn) / Math.max(1e-6, ref - mn))) : 0;
  // small preview map
  const mw = 64, mh = Math.max(1, Math.round(64 * H / W)), map = new Uint8ClampedArray(mw * mh);
  for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) { const v = d[Math.floor(y * H / mh) * W + Math.floor(x * W / mw)]; map[y * mw + x] = 255 * (v - mn) / Math.max(1e-6, mx - mn); }
  return { ratio: +ratio.toFixed(3), mid, ref, mw, mh, map };
}

onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'load') { const dev = await load(m.force); postMessage({ type: 'ready', device: dev }); }
    if (m.type === 'frame') {
      const t0 = performance.now();
      const img = new RawImage(new Uint8ClampedArray(m.data), m.w, m.h, 4);
      const depth = await run(img);
      const r = analyse(depth);
      postMessage({ type: 'result', ms: Math.round(performance.now() - t0), ...r }, [r.map.buffer]);
    }
  } catch (err) { postMessage({ type: 'error', msg: String(err && err.message || err) }); }
};
