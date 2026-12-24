// Network first with a short limit, then the saved copy: a new version shows on the
// next load when online, and the app still opens with no connection.
const CACHE = 'mgis2x-v5';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'i18n.js', 'lang/nb.js', 'pbwire.js', 'reader.js', 'utm.js', 'groups.js', 'view.js', 'outline.js', 'kml.js', 'zip.js', 'exporter.js', 'sample.js', 'handoff.js',
  'ui/app.js', 'ui/store.js', 'ui/sheet.js', 'ui/gestures.js', 'ui/preview.js', 'ui/dom.js'];
const LIMIT_MS = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('mgis2x-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), LIMIT_MS);
      const res = await fetch(e.request, { signal: ctl.signal, cache: 'no-cache' });
      clearTimeout(timer);
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || Response.error();
    }
  })());
});
