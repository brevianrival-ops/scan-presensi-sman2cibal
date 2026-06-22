/**
 * Service Worker minimal untuk PWA Scanner Presensi.
 * Hanya mem-cache asset STATIS (HTML/JS/CSS) agar PWA tetap bisa dibuka
 * (shell aplikasinya) walau jaringan lambat/putus sesaat. TIDAK melakukan
 * caching untuk komunikasi data presensi (JSONP) -- itu selalu butuh
 * koneksi live ke server karena sifatnya transaksional/real-time.
 */
const CACHE_NAME = 'scan-presensi-v1';
const ASSET_LIST = [
  './index.html',
  './app.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSET_LIST))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Jangan cache request JSONP ke Apps Script atau CDN eksternal --
  // selalu ambil langsung dari network agar data presensi selalu real-time.
  if (url.hostname.includes('script.google.com') || url.hostname.includes('cdnjs.cloudflare.com')) {
    return; // biarkan browser menangani seperti biasa, tanpa intersepsi SW
  }

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
