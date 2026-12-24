// Network first with a short limit, then the saved copy. Map background tiles come from other
// sites and are not handled here.
// Its caches start with planner-; it removes its own older ones and leaves other tools' caches alone.
const PREFIX = 'planner-';
const CACHE = `${PREFIX}v100`;
const FILES = ['./', 'index.html', 'planner.css', 'redesign.css', 'manifest.json', 'config.json', 'icon.svg', 'icon-192.png', 'icon-512.png',
  'vendor/ol.js', 'vendor/ol.css', 'releases.js', 'testpage.js', 'sample.js', 'snapping.js', 'measure.js', 'ui/tools.js', 'ui/swatches.js', 'ui/popmenu.js', 'ui/menuicons.js', 'history.js', 'remotedir.js', 'timeline.js', 'bigzip.js', 'rules.js', 'geometry.js', 'budget.js', 'ui/shapetools.js', 'featedit.js', 'trial/fromshapes.js', 'ui/featedit.js', 'notes.js', 'ui/notes.js', 'print.js', 'ui/print.js', 'helptopics.js', 'ui/help.js', 'tiff.js', 'pyramid.js', 'blocks.js', 'prepare.worker.js', 'tiles.worker.js', 'imagestore.js', 'db.js', 'model.js', 'importers.js', 'crs.js', 'mapview.js', 'trials.js', 'guides.js', 'colorby.js', 'ui/guides.js', 'ui/images.js', 'ui/app.js', 'ui/inspector.js', 'ui/trial.js', 'ui/export.js', 'ui/table.js', 'ui/dock.js', 'ui/here.js', 'attrs.js', 'drawing.js', 'ui/draw.js', 'duplicates.js', 'strays.js', 'orthonames.js', 'orthodoubles.js', 'preview.js', 'backup.js', 'ui/backup.js', 'mgiswrite.js', 'seasonexport.js', 'tractor.js', 'tractors.js', 'farms.js', 'layers.js', 'satellite.js', 'mapboxlogo.js', 'satstore.js', 'sharedkeys.js', 'throughtime.js', 'ui/timebar.js', 'ui/satkeep.js', 'machinefit.js', 'emergence.js', 'fillfield.js', 'stakeout.js', 'trial/form.js', 'trial/import.js', 'trial/export.js', 'trial/machines.js', 'trial/preview.js', 'trial/design.js', 'trial/place.js', 'trial/gcp.js', 'trial/record.js', 'trial/starter.js',
  'lang/index.js', 'lang/nb.js', 'lang/nb-releases.js',
  'guide.html', 'guide.nb.html', 'guide/on-map.png', 'guide/builder.png', 'guide/plot-data.png', 'guide/move.png', 'guide/along-line.png', 'guide/labels.png', 'guide/export.png', 'guide/machine-files.png', 'guide/set-out.png', 'guide/after-sowing.png',
  'guide/nb/on-map.png', 'guide/nb/builder.png', 'guide/nb/plot-data.png', 'guide/nb/move.png', 'guide/nb/along-line.png', 'guide/nb/labels.png', 'guide/nb/export.png', 'guide/nb/machine-files.png', 'guide/nb/set-out.png', 'guide/nb/after-sowing.png',
  '../mgis2x/styles.css', '../mgis2x/i18n.js', '../mgis2x/lang/nb.js', '../mgis2x/pbwire.js', '../mgis2x/reader.js', '../mgis2x/utm.js', '../mgis2x/groups.js', '../mgis2x/sample.js', '../mgis2x/exporter.js',
  '../mgis2x/kml.js', '../mgis2x/zip.js', '../mgis2x/handoff.js', '../mgis2x/outline.js', '../mgis2x/ui/store.js', '../mgis2x/ui/dom.js', '../mgis2x/ui/sheet.js', '../mgis2x/ui/gestures.js'];
const LIMIT_MS = 3000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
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
