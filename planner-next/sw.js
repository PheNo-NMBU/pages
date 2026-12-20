// The test copy of the planner is now the live planner at ../planner/. A browser that still has the test
// copy's service worker gets this one: it removes the test copy's offline files and takes itself away.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('plannernext-')) await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(new URL('../planner/', self.registration.scope).href).catch(() => {});
  })());
});
