// Service worker : l'application s'ouvre même sans réseau (le mode découverte fonctionne hors ligne).
// Règles : les données d'alerte (/api) ne sont JAMAIS mises en cache, elles doivent toujours être fraîches.
// Pages et code : réseau d'abord (pour avoir la dernière version), copie locale en secours.

const CACHE = 'sentinelle-v3';
const SHELL = [
  './', 'index.html', 'style.css', 'app.js', 'map.js', 'transport.js', 'auth.js', 'config.js',
  'core/engine.js', 'core/matching.js', 'manifest.webmanifest', 'icons/logo.svg', 'icons/icon-192.png', 'confidentialite.html',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (url.pathname.includes('/api/')) return; // temps réel : jamais de cache
  const sameOrigin = url.origin === self.location.origin;
  const cdn = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  if (!sameOrigin && !cdn) return; // tuiles de carte, Firebase… : on laisse passer

  event.respondWith((async () => {
    try {
      const fresh = await fetch(request);
      if (fresh.ok && (sameOrigin || fresh.type === 'cors')) {
        const copy = fresh.clone();
        caches.open(CACHE).then((c) => c.put(request, copy));
      }
      return fresh;
    } catch {
      const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
      if (cached) return cached;
      if (request.mode === 'navigate') return caches.match('index.html');
      throw new Error('Hors ligne');
    }
  })());
});
