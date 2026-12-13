// Service worker: the app shell and the vendored models are cached after the
// first visit, so the next launch in the car is instant. Bump VERSION on release.
const VERSION = 'bcam-v4.1.1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'assets/icon.svg', 'assets/favicon-32.png', 'icon-192.png', 'assets/fonts/archivo-latin-wdth-normal.woff2',
  'styles/tokens.css', 'styles/base.css', 'styles/home.css', 'styles/camera.css', 'styles/join.css', 'styles/screen.css',
  'vendor/peerjs.min.js', 'vendor/qrcode.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // PeerJS broker, CDN: network only
  const isModel = url.pathname.includes('/vendor/');
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(e.request);
    // vendor files never change within a version: cache first.
    if (hit && isModel) return hit;
    // app files: serve the cached copy now, refresh it in the background.
    const fresh = fetch(e.request).then((res) => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
    return hit || fresh;
  }));
});
