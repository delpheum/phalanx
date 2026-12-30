// Replaces the old Phalanx worker on delpheum.github.io/phalanx/.
// Activate drops Cache Storage, unregisters this worker, and sends open tabs to Cloudflare Pages.
const LIVE_ORIGIN = 'https://delpheum-phalanx.pages.dev';

function redirectTarget(href) {
  const url = new URL(href);
  let path = url.pathname;
  if (path === '/phalanx' || path.startsWith('/phalanx/')) {
    path = path.slice('/phalanx'.length) || '/';
  }
  if (path === '/index.html' || path === '/404.html' || path === '') path = '/';
  if (!path.startsWith('/')) path = `/${path}`;
  return `${LIVE_ORIGIN}${path}${url.search}${url.hash}`;
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    await self.registration.unregister();
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    await Promise.all(clients.map((client) => {
      if (!('navigate' in client)) return undefined;
      const url = new URL(client.url);
      if (url.hostname !== 'delpheum.github.io') return undefined;
      return client.navigate(redirectTarget(client.url));
    }));
  })());
});
