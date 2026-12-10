import { CACHE_NAME, isCurrentAppCache } from './config.js';
import { precacheFiles, reloadRequest } from './js/precache.js';

// Cache key is phalanx-<APP_VERSION> (v0.1.12). Activate deletes every other cache, including phalanx-0.1.11 and phalanx-1.0.x.
// The name is compared for equality. "0.1.12" is not ordered against "0.1.11".
// The check is "not this name", not a numeric newer-than comparison.
const CACHE = CACHE_NAME;
// Paths are relative to this file. On Pages that directory is /phalanx/, not the domain root.
const FILES = [
  './',
  './index.html',
  './privacy.html',
  './config.js',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/time.js',
  './js/units.js',
  './js/merge.js',
  './js/names.js',
  './js/exercise-pick.js',
  './js/strong-csv.js',
  './js/import-strong.js',
  './js/import-run.js',
  './js/catalog.js',
  './js/migrate.js',
  './js/onerm.js',
  './data/aliases.json',
  './data/catalog-strong.json',
  './data/sources/strong-exercises.txt',
  './js/model.js',
  './js/workout-model.js',
  './js/load.js',
  './js/templates.js',
  './js/cancel-workout.js',
  './js/precache.js',
  './js/template-store.js',
  './js/db.js',
  './js/auth.js',
  './js/account.js',
  './js/drive.js',
  './js/drive-fields.js',
  './js/sync.js',
  './js/sync-error.js',
  './js/prefs.js',
  './js/places.js',
  './js/dom.js',
  './js/dialog.js',
  './js/notify.js',
  './js/wake.js',
  './js/screens/home.js',
  './js/screens/workout.js',
  './js/screens/settings.js',
  './js/screens/pair.js',
  './js/screens/summary.js',
  './js/screens/templates.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = FILES.map((path) => new URL(path, self.location).href);
    await precacheFiles(cache, urls);
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !isCurrentAppCache(key)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if ('focus' in client) return client.focus();
    }
    if (self.clients.openWindow) {
      const openUrl = new URL('./', self.location);
      openUrl.hash = '/workout';
      return self.clients.openWindow(openUrl.href);
    }
    return undefined;
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(fromCache(event.request));
});

async function fromCache(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  // cache: 'reload' so a Pages max-age=600 copy cannot replace the file just stored for this version.
  const fetching = fetch(reloadRequest(request.url)).then((response) => {
    if (response.ok) cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  if (cached) return cached;
  const fresh = await fetching;
  if (fresh) return fresh;
  if (request.mode === 'navigate') {
    const fallback = new URL('./index.html', self.location).href;
    return (await cache.match(fallback)) || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}
