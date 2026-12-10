/** Bypass the browser HTTP cache. GitHub Pages sends max-age=600, and cache.addAll would store that copy. */
export function reloadRequest(url) {
  return new Request(url, { cache: 'reload' });
}

/**
 * @param {{ put: (url: string, response: any) => Promise<void> }} cache
 * @param {string[]} urls
 * @param {(request: any) => Promise<{ ok: boolean }>} [fetchImpl]
 */
export async function precacheFiles(cache, urls, fetchImpl = fetch) {
  await Promise.all(urls.map(async (url) => {
    const request = reloadRequest(url);
    const response = await fetchImpl(request);
    if (!response.ok) throw new Error(`Could not cache ${url}`);
    await cache.put(url, response);
  }));
}
