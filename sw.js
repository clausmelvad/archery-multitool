// Service worker: caches the app so it works offline.
// Bump VERSION whenever files change so phones pick up the new version.
const VERSION = 'amt-v1.6.0';
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/ui.js',
  'js/store.js',
  'js/audio.js',
  'js/target.js',
  'js/tools/score.js',
  'js/tools/analyze.js',
  'js/tools/bowsettings.js',
  'js/tools/journal.js',
  'js/tools/shot-timer.js',
  'js/tools/spt.js',
  'js/tools/distance.js',
  'js/tools/sight.js',
  'js/tools/tuning.js',
  'js/tools/autoscore.js',
  'js/vision.js',
  'js/vision2.js',
  'js/tools/wa-timer.js',
  'js/tools/foc.js',
  'js/tools/mental.js',
  'js/tools/feedback.js',
  'js/version.js',
];
const OPTIONAL = ['icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(ASSETS).then(() => Promise.all(OPTIONAL.map((u) => c.add(u).catch(() => {})))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Network first (so updates arrive quickly), falling back to the cache when offline
// or when the network is too slow (weak signal out on the range).
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const fromCache = () => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('index.html'));
  const network = fetch(req).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy));
    }
    return res;
  });
  const slow = new Promise((resolve) => setTimeout(resolve, 3000)).then(() =>
    caches.match(req, { ignoreSearch: true }).then((r) => r || network),
  );
  e.respondWith(Promise.race([network, slow]).catch(fromCache));
});
