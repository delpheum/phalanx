import { CACHE_NAME, isCurrentAppCache } from './config.js';
import { precacheFiles, reloadRequest } from './js/precache.js';

// Cache key is phalanx-<APP_VERSION> (v0.3.0). Activate deletes every other cache, including phalanx-0.2.0 and phalanx-1.0.x.
// The name is compared for equality. "0.3.0" is not ordered against "0.2.0".
// The check is "not this name", not a numeric newer-than comparison.
const CACHE = CACHE_NAME;
// Paths are relative to this file. That directory is /phalanx/ on GitHub Pages and / on delpheum-phalanx.pages.dev.
const FILES = [
  './',
  './index.html',
  './safe.html',
  './privacy.html',
  './config.js',
  './manifest.webmanifest',
  './css/app.css',
  './js/boot.js',
  './js/frame.js',
  './js/safe-reset.js',
  './js/safe-page.js',
  './js/limits.js',
  './js/persist-storage.js',
  './js/clock.js',
  './js/weekly-backup.js',
  './js/normalize.js',
  './js/once.js',
  './js/drive-dupes.js',
  './js/screen-guard.js',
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
  './js/bodyweight.js',
  './js/cardio.js',
  './js/nutrition.js',
  './js/progress.js',
  './js/launch.js',
  './js/weekly-plan.js',
  './js/volume-view.js',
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
  './js/screens/nutrition.js',
  './js/screens/train.js',
  './js/screens/progress.js',
  './js/screens/run.js',
  './js/screens/bike.js',
  './js/screens/cardio.js',
  './js/screens/week.js',
  './js/screens/bodyweight.js',
  './js/shell.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
];

const scope = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

scope.addEventListener('install', (event) => {
  const install = /** @type {ExtendableEvent} */ (event);
  install.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const urls = FILES.map((path) => new URL(path, scope.location.href).href);
    await precacheFiles(cache, urls);
  })());
});

scope.addEventListener('activate', (event) => {
  const activate = /** @type {ExtendableEvent} */ (event);
  activate.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !isCurrentAppCache(key)).map((key) => caches.delete(key)));
    await scope.clients.claim();
  })());
});

scope.addEventListener('notificationclick', (event) => {
  const click = /** @type {NotificationEvent} */ (event);
  click.notification.close();
  click.waitUntil((async () => {
    const open = await scope.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of open) {
      if (client.visibilityState === 'visible' && 'focus' in client) return client.focus();
    }
    for (const client of open) {
      if ('focus' in client) return client.focus();
    }
    if (scope.clients.openWindow) {
      const openUrl = new URL('./', scope.location.href);
      openUrl.hash = '/workout';
      return scope.clients.openWindow(openUrl.href);
    }
    return undefined;
  })());
});

scope.addEventListener('message', (event) => {
  const message = /** @type {ExtendableMessageEvent} */ (event);
  if (message.data === 'skip-waiting') scope.skipWaiting();
  if (message.data === 'close-rest-over') {
    message.waitUntil((async () => {
      const notes = await scope.registration.getNotifications();
      for (const note of notes) {
        if (note.tag === 'phalanx-rest' || note.tag === 'phalanx-rest-scheduled') note.close();
      }
    })());
  }
});

scope.addEventListener('fetch', (event) => {
  const fetchEvent = /** @type {FetchEvent} */ (event);
  const url = new URL(fetchEvent.request.url);
  if (fetchEvent.request.method !== 'GET' || url.origin !== scope.location.origin) return;
  fetchEvent.respondWith(fromCache(fetchEvent.request));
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
    const fallback = new URL('./index.html', scope.location.href).href;
    return (await cache.match(fallback)) || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}
