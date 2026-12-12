// Browser test: one phone in ?loopback=1 test mode with a fake camera, checks that the AI raises zones.
// Needs Chrome + puppeteer-core:  CHROME=/path/to/chrome VIDEO=approach.y4m node tests/e2e/ai.mjs http://127.0.0.1:8099/
import puppeteer from 'puppeteer-core';
const URL_ = (process.argv[2] || 'http://127.0.0.1:8099/') + '?loopback=1' + (process.env.Q || '');
const VIDEO = process.argv[3] || process.env.VIDEO || 'default';
const tag = process.argv[4] || 'local';
const SHOTS = (process.env.SHOTS || 'shots') + '/'; (await import('node:fs')).mkdirSync(SHOTS, { recursive: true });
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(VIDEO === 'default' ? [] : ['--use-file-for-fake-video-capture=' + VIDEO]), '--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--enable-unsafe-webgpu'] });
const p = await b.newPage(); await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('console', m => { const t = m.text(); if (/\[bcam\]/.test(t)) console.log('  PAGE', t.slice(0, 160)); });
const sleep = ms => new Promise(r => setTimeout(r, ms)); const t0 = Date.now(); const T = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
await p.goto(URL_, { waitUntil: 'load' });
await p.click('#btn-screen');
const st = () => p.evaluate(() => ({ zone: bcam.zone, k: +bcam.closeness.toFixed(2), obj: +bcam.ai.objScore.toFixed(2), dep: bcam.ai.depthRatio, depScore: +bcam.ai.depthScore.toFixed(2), objReady: bcam.ai.objReady, depthReady: bcam.ai.depthReady, dev: bcam.ai.depthDevice, derr: bcam.ai.depthError, dz: bcam.ai.depthZone, objMs: bcam.ai.objMs, depthMs: bcam.ai.depthMs, objRuns: bcam.ai.objRuns, depthRuns: bcam.ai.depthRuns, preds: bcam.ai.objects.map(x => `${x.cls}@${x.score}`).join(',') }));
const end = Date.now() + (+process.env.WATCH || 90000); const seen = {}; let n = 0;
while (Date.now() < end) {
  const s = await st();
  if (n++ % 5 === 0) console.log(T(), JSON.stringify(s));
  const key = s.zone + (s.depthReady ? '-d' : '');
  if (s.zone !== 'off' && !seen[key] && (s.objReady)) { seen[key] = 1; await p.screenshot({ path: `${SHOTS}${tag}-screen-${s.zone}${s.depthReady ? '-withdepth' : ''}.png` }); console.log(T(), 'SHOT', key, JSON.stringify(s)); }
  await sleep(500);
}
await p.click('#gear'); await sleep(300); await p.screenshot({ path: `${SHOTS}${tag}-screen-settings.png` });
console.log('FINAL', JSON.stringify(await st()), 'zones', Object.keys(seen));
await b.close();
