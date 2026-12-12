// Backup Cam: entry point. Decides which role this phone plays.
//
//   #join=123455   came from the Camera's QR code → Screen, code filled in
//   ?demo          simulated drive, no second phone needed
//   ?loopback=1    test mode: this phone's camera runs through the Screen pipeline

import { S, params, log } from './state.js';
import { $, show } from './ui/dom.js';
import { codeFromHash } from './core/pairing.js';
import { unlockAudio } from './ui/audio.js';
import { initJoin, openJoin } from './ui/join.js';
import { startCamera, onCameraStop } from './camera.js';
import { startScreen, startLoopback, startDemo } from './screen.js';

function goHome() { history.replaceState(null, '', location.pathname + (params.has('debug') ? '?debug=' + params.get('debug') : '')); show('v-home'); }
const afterScreen = ({ toJoin } = {}) => { if (toJoin) { show('v-join'); openJoin(); } else goHome(); };

initJoin((code) => { unlockAudio(); startScreen(code, { exit: afterScreen }); });

$('#btn-camera').addEventListener('click', () => startCamera());
$('#btn-screen').addEventListener('click', () => {
  if (params.get('loopback')) { unlockAudio(); startLoopback({ exit: afterScreen }); return; }
  show('v-join'); openJoin();
});
$('#btn-demo').addEventListener('click', () => { unlockAudio(); startDemo({ exit: afterScreen }); });
$('#join-back').addEventListener('click', goHome);
onCameraStop(goHome);

function route() {
  const code = codeFromHash(location.hash);
  if (code) { show('v-join'); openJoin(code); return; }
  if (params.has('demo')) { startDemo({ exit: afterScreen }); return; }
  show('v-home');
}
route();

// Offline shell + cached models after the first visit. Pairing still needs a
// connection; this just makes the app and the 17 MB of models load instantly.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch((e) => log('service worker', e.message));
}

log('ready', S.role || 'home');
