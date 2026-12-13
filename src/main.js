// Backup Cam: entry point. Decides which role this phone plays.
//
//   #join=123455   came from the Camera's QR code → Screen, code filled in
//   ?demo          simulated drive, no second phone needed
//   ?demo=camera   the Camera screen, fed by the simulated garage
//   &embed         render inside the landing page's device previews
//   ?loopback=1    test mode: this phone's camera runs through the Screen pipeline

import { S, params, log } from './state.js';
import { $, $$, show } from './ui/dom.js';
import { codeFromHash } from './core/pairing.js';
import { unlockAudio } from './ui/audio.js';
import { initJoin, openJoin } from './ui/join.js';
import { initPreviews } from './ui/previews.js';
import { initHero } from './ui/hero.js';
import { startCamera, startCameraPreview, onCameraStop } from './camera.js';
import { startScreen, startLoopback, startDemo } from './screen.js';

const EMBED = params.has('embed');
if (EMBED) document.documentElement.classList.add('embed', 'embed-' + (params.get('embed') || 'device'));

function goHome() { history.replaceState(null, '', location.pathname + (params.has('debug') ? '?debug=' + params.get('debug') : '')); show('v-home'); }
const afterScreen = ({ toJoin } = {}) => { if (toJoin) { show('v-join'); openJoin(); } else goHome(); };
const playDemo = () => { unlockAudio(); startDemo({ exit: afterScreen }); };

initJoin((code) => { unlockAudio(); startScreen(code, { exit: afterScreen }); });

const pickCamera = () => startCamera();
const pickScreen = () => {
  if (params.get('loopback')) { unlockAudio(); startLoopback({ exit: afterScreen }); return; }
  show('v-join'); openJoin();
};
$('#btn-camera').addEventListener('click', pickCamera);
$('#btn-screen').addEventListener('click', pickScreen);
// the same two choices again where the scroll story ends
for (const b of $$('[data-role]')) b.addEventListener('click', b.dataset.role === 'camera' ? pickCamera : pickScreen);
$('#btn-demo').addEventListener('click', playDemo);
$('#btn-preview').addEventListener('click', playDemo);
$('#join-back').addEventListener('click', goHome);
onCameraStop(goHome);

function route() {
  const code = codeFromHash(location.hash);
  if (code) { show('v-join'); openJoin(code); return; }
  if (params.get('demo') === 'camera') { startCameraPreview(); return; }
  if (params.has('demo')) { startDemo({ exit: afterScreen }); return; }
  show('v-home');
}
if (!EMBED) { initPreviews(); initHero(); }
route();

// Offline shell + cached models after the first visit. Pairing still needs a
// connection; this just makes the app and the 17 MB of models load instantly.
if (!EMBED && 'serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => log('service worker', e.message));
}

log('ready', S.role || 'home');
