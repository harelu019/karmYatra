export const PREVIOUS_ASSETS_CACHE = 'karmyatra-previous-build-assets-v1';
const MAX_PREVIOUS_ASSETS = 256;

export function isImmutableBuildAsset(url: URL, origin: string): boolean {
  return url.origin === origin && /^\/assets\/.+-[\w-]{8,}\.(?:js|css|woff2?|png|svg|webp|jpe?g)$/i.test(url.pathname);
}

/** Keep content-addressed files available to older tabs when Workbox cleans up.
 * Unhashed HTML, API responses and user data must never enter this cache. */
export async function retainPreviousBuildAssets(
  storage: CacheStorage,
  precacheName: string,
  origin: string,
): Promise<void> {
  if (!(await storage.has(precacheName))) return;
  const source = await storage.open(precacheName);
  const previous = await storage.open(PREVIOUS_ASSETS_CACHE);
  for (const request of await source.keys()) {
    const url = new URL(request.url);
    if (!isImmutableBuildAsset(url, origin)) continue;
    url.search = '';
    if (await previous.match(url.href)) continue;
    const response = await source.match(request);
    if (response?.ok) await previous.put(url.href, response);
  }
  const entries = await previous.keys();
  for (const request of entries.slice(0, Math.max(0, entries.length - MAX_PREVIOUS_ASSETS))) {
    await previous.delete(request);
  }
}
