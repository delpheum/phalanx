/**
 * Safe mode clears the installed copy only.
 * Service workers and phalanx-* caches are removed. Stored workouts are not.
 */

export function wantsSafeMode(href) {
  let url;
  try {
    url = new URL(href, 'https://phalanx.local');
  } catch {
    return false;
  }
  if (url.searchParams.get('safe') === '1') return true;
  return url.hash === '#/safe' || url.hash.startsWith('#/safe?');
}

/**
 * @param {any} [env]
 */
export async function runSafeReset(env = globalThis) {
  const registrations = env.navigator?.serviceWorker?.getRegistrations
    ? await env.navigator.serviceWorker.getRegistrations()
    : [];
  await Promise.all((registrations || []).map((registration) => registration.unregister()));
  const store = env.caches;
  if (!store?.keys) return;
  const keys = await store.keys();
  await Promise.all(
    (keys || []).filter((key) => String(key).startsWith('phalanx-')).map((key) => store.delete(key)),
  );
}
