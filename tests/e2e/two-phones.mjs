// Browser test: two headless Chromes pair through the real PeerJS broker and stream video.
// Needs a network that allows WebRTC UDP.  CHROME=... node tests/e2e/two-phones.mjs http://127.0.0.1:8099/
import puppeteer from 'puppeteer-core';
const URL_ = process.argv[2] || 'http://127.0.0.1:8099/';
const VIDEO = process.argv[3] || process.env.VIDEO || 'default';
const SHOTS = (process.env.SHOTS || 'shots') + '/'; (await import('node:fs')).mkdirSync(SHOTS, { recursive: true });
const tag = process.argv[4] || 'local';
const common = ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required',
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu', ...(process.env.NOMDNS ? ['--disable-features=WebRtcHideLocalIpsWithMdns'] : [])];
const launch = (extra) => puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: [...common, ...extra] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const t0 = Date.now(); const T = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
const camB = await launch(VIDEO === 'default' ? [] : ['--use-file-for-fake-video-capture=' + VIDEO]);
const scrB = await launch([]);
const cam = await camB.newPage(); await cam.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const scr = await scrB.newPage(); await scr.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
scr.on('console', m => { const t = m.text(); if (/\[bcam\]|error/i.test(t)) console.log('  SCR', T(), t.slice(0, 160)); });
cam.on('console', m => { const t = m.text(); if (/\[bcam\]|error/i.test(t)) console.log('  CAM', T(), t.slice(0, 160)); });
const st = p => p.evaluate(() => JSON.parse(JSON.stringify({ ...window.bcam, log: undefined, ai: { ...window.bcam.ai, objects: window.bcam.ai.objects.map(p => `${p.cls}:${p.score}:${p.zone}`) } })));
async function waitFor(p, fn, ms, label) { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn)) return true; await sleep(300); } throw new Error('timeout: ' + label); }

await cam.goto(URL_, { waitUntil: 'load' });
await scr.goto(URL_, { waitUntil: 'load' });
await cam.screenshot({ path: SHOTS + `${tag}-0-home.png` });
await cam.click('#btn-camera');
await waitFor(cam, () => window.bcam.peerOpen, 30000, 'camera registered');
const code = await cam.evaluate(() => window.bcam.code);
console.log(T(), 'camera ready, code', code);
await cam.screenshot({ path: SHOTS + `${tag}-1-camera-waiting.png` });
await scr.click('#btn-screen');
await scr.type('#join-code', code);
await scr.screenshot({ path: SHOTS + `${tag}-2-screen-join.png` });
// six valid digits connect by themselves
await waitFor(scr, () => window.bcam.connected && window.bcam.frames > 20, 40000, 'video flowing');
console.log(T(), 'VIDEO FLOWING', JSON.stringify(await st(scr)).slice(0, 300));
await waitFor(cam, () => window.bcam.connected, 10000, 'camera sees live');
await sleep(2500);
await cam.screenshot({ path: SHOTS + `${tag}-3-camera-live.png` });
await waitFor(scr, () => window.bcam.ai.objReady, 60000, 'object model');
console.log(T(), 'object model ready');
// collect zones over time
const seen = {}; const end = Date.now() + (+process.env.WATCH || 70000);
let depthLogged = false;
while (Date.now() < end) {
  const s = await st(scr);
  if (s.ai.depthReady && !depthLogged) { console.log(T(), 'DEPTH READY', s.ai.depthDevice); depthLogged = true; }
  if (!seen[s.zone] && s.zone !== 'off') { seen[s.zone] = 1; await scr.screenshot({ path: SHOTS + `${tag}-4-screen-${s.zone}.png` }); console.log(T(), 'ZONE', s.zone, 'obj', s.ai.objScore?.toFixed?.(2), 'depthRatio', s.ai.depthRatio, 'preds', s.ai.objects.join(','), 'lag', s.link.lagMs, 'route', s.link.route, 'fps', s.link.fps); }
  await sleep(400);
}
const fin = await st(scr);
console.log(T(), 'FINAL', JSON.stringify({ link: fin.link, lag: fin.lagMs, fps: fin.fps, frames: fin.frames, objRuns: fin.ai.objRuns, objMs: fin.ai.objMs, depthReady: fin.ai.depthReady, depthDevice: fin.ai.depthDevice, depthErr: fin.ai.depthError, depthRuns: fin.ai.depthRuns, depthMs: fin.ai.depthMs, zonesSeen: Object.keys(seen) }));
await scr.click('#gear'); await sleep(300); await scr.screenshot({ path: SHOTS + `${tag}-5-screen-settings.png` }); await scr.click('#gear');
if (process.env.RECONNECT) {
  console.log(T(), 'RECONNECT TEST: reloading camera page');
  await cam.reload({ waitUntil: 'load' }); await cam.click('#btn-camera');
  await waitFor(scr, () => !window.bcam.connected, 15000, 'screen notices drop');
  console.log(T(), 'screen noticed drop');
  const f0 = await scr.evaluate(() => window.bcam.frames);
  await waitFor(scr, (f0) => window.bcam.connected && window.bcam.frames > 0, 60000, 'auto-reconnect');
  await sleep(3000);
  console.log(T(), 'AUTO-RECONNECTED', JSON.stringify((await st(scr)).link), 'frames', await scr.evaluate(() => window.bcam.frames));
  await scr.screenshot({ path: SHOTS + `${tag}-6-screen-after-reconnect.png` });
}
console.log('SCR LOG:\n' + (await scr.evaluate(() => window.bcam.log.join('\n'))));
await camB.close(); await scrB.close();
