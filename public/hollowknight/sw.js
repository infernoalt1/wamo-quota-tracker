// Self-contained so older installations can update even after permission is revoked.
const prefix = 'wamo-hollowknight-';
async function clearPrivateCaches() {
  for (const key of await caches.keys()) if (key.startsWith(prefix)) await caches.delete(key);
}
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  await clearPrivateCaches();
  await self.clients.claim();
  for (const client of await self.clients.matchAll({ type: 'window' })) await client.navigate(client.url);
})()));
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/hollowknight')) return;
  event.respondWith((async () => {
    try {
      const access = await fetch('/auth/session', { credentials: 'same-origin', cache: 'no-store' });
      if (!access.ok) { await clearPrivateCaches(); return new Response('Page not found', { status: 404 }); }
      // Only engine assets use the download cache; pages always require a fresh request.
      if (request.method === 'GET' && !request.headers.has('range') && url.pathname.includes('/Build/')) {
        for (const key of await caches.keys()) {
          if (!key.startsWith(prefix + 'assets-')) continue;
          const cached = await (await caches.open(key)).match(request);
          if (cached) return cached;
        }
      }
      return fetch(request, { cache: 'no-store' });
    } catch {
      return new Response('Page not found', { status: 404 });
    }
  })());
});
