/* sw.js — Service worker: cache shell aplikasi agar bisa dibuka offline.
 * Panggilan ke server data (Apps Script) TIDAK pernah di-cache. */
const CACHE = 'ihsg-signal-v2';
const SHELL = ['./', 'index.html', 'style.css', 'config.js', 'engine.js', 'demo.js', 'api.js', 'chart.js', 'app.js', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // POST & lintas-origin (server data) langsung ke jaringan
  // network-first: selalu ambil versi terbaru bila online, fallback ke cache saat offline
  e.respondWith(
    fetch(req).then(res => {
      if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(r => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
