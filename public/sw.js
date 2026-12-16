// Onion service worker
// - navigations: network first, fall back to the cached shell (so a new deploy is never hidden behind a stale index.html)
// - same-origin assets: stale-while-revalidate (Vite hashes bundle names, images rarely change)
const CACHE = 'dfox-shell-v9';
// worklets are pre-cached so recording, live Auto Tune and the master limiter still load when the app starts offline
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/audio-recorder.worklet.js', '/dfox-limiter.worklet.js', '/dfox-tuner.worklet.js', '/dfox-voice-gate.worklet.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return res; })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // unhashed scripts (audio worklet/worker) must never be served stale
  if (/\.js$/.test(url.pathname) && !url.pathname.startsWith('/assets/')) {
    event.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; }).catch(() => caches.match(req)));
    return;
  }

  // Vite hashes everything under /assets/, so a cached copy can never be stale: serve it with no network round-trip at all
  // (instant on slow connections), and only hit the network the first time a file is needed.
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; }))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
        .catch(() => cached);
      return cached || network;
    })
  );
});
