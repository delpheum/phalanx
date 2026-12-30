/** Live Phalanx host. GitHub Pages only forwards here. */
export const LIVE_ORIGIN = 'https://delpheum-phalanx.pages.dev';
export const LIVE_URL = `${LIVE_ORIGIN}/`;

/**
 * Map a GitHub Pages Phalanx URL onto the Cloudflare Pages host.
 * Keeps the path after /phalanx/, plus the query and hash.
 * @param {string} href
 */
export function redirectTarget(href) {
  const url = new URL(href);
  let path = url.pathname;
  if (path === '/phalanx' || path.startsWith('/phalanx/')) {
    path = path.slice('/phalanx'.length) || '/';
  }
  if (path === '/index.html' || path === '/404.html' || path === '') path = '/';
  if (!path.startsWith('/')) path = `/${path}`;
  return `${LIVE_ORIGIN}${path}${url.search}${url.hash}`;
}

/**
 * Drop the old GitHub Pages service worker and Cache Storage copies, then leave.
 * IndexedDB is left alone: it belongs to this origin and cannot move with the redirect.
 * @param {{
 *   location: { href: string, replace: (url: string) => void },
 *   navigator?: { serviceWorker?: { getRegistrations?: () => Promise<Array<{ unregister: () => Promise<unknown> }>> } },
 *   caches?: { keys: () => Promise<string[]>, delete: (key: string) => Promise<unknown> },
 * }} env
 */
export async function retireGithubPagesApp(env) {
  const registrations = env.navigator?.serviceWorker?.getRegistrations
    ? await env.navigator.serviceWorker.getRegistrations()
    : [];
  await Promise.all((registrations || []).map((registration) => registration.unregister()));
  if (env.caches?.keys && env.caches?.delete) {
    const keys = await env.caches.keys();
    await Promise.all(keys.map((key) => env.caches.delete(key)));
  }
  const target = redirectTarget(env.location.href);
  const host = new URL(env.location.href).hostname;
  if (host === 'delpheum.github.io' && typeof env.location.replace === 'function') {
    env.location.replace(target);
  }
  return target;
}
