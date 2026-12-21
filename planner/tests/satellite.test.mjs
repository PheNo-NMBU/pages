import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_SATELLITE, SAT_ID, SAT_PRESETS, capabilitiesUrl, cloudLimit, featureTypesFrom, layersFrom, passesByMonth, passesError, passesFrom, passesUrl, serviceMessage, trueColourLayer, planetMosaics, planetMosaicsUrl, satelliteBackground, satelliteProblem, sentinelParams, stepParts, withSatellite } from '../satellite.js';

test('a satellite source becomes a background only when it is complete', () => {
  assert.equal(satelliteBackground(EMPTY_SATELLITE), null);
  assert.equal(satelliteProblem(EMPTY_SATELLITE), '');
  const esri = satelliteBackground({ preset: 'esri' });
  assert.equal(esri.id, SAT_ID);
  assert.ok(esri.url.includes('{z}/{y}/{x}') && !esri.wms);
  assert.match(satelliteProblem({ preset: 'maptiler', key: ' ' }), /key is needed/);
  assert.equal(satelliteBackground({ preset: 'maptiler', key: '' }), null);
  assert.ok(satelliteBackground({ preset: 'maptiler', key: ' abc123 ' }).url.endsWith('?key=abc123'));
  assert.match(satelliteProblem({ preset: 'maptiler', key: 'a b' }), /character/);
  const sh = satelliteBackground({ preset: 'sentinelhub', key: '0a1b2c3d-0000-4000-8000-000000000001', layers: '' });
  assert.deepEqual([sh.url, sh.wms.layers], ['https://services.sentinel-hub.com/ogc/wms/0a1b2c3d-0000-4000-8000-000000000001', 'TRUE-COLOR']);
  assert.match(satelliteProblem({ preset: 'sentinelhub', key: '' }), /Instance id is needed/);
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: 'http://x/{z}/{x}/{y}' }), /https/);
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: 'https://x/{z}/{x}.png' }), /\{z\}, \{x\} and \{y\}/);
  assert.match(satelliteProblem({ preset: 'custom_wms', url: 'https://x/wms' }), /layer/);
  assert.equal(satelliteBackground({ preset: 'custom_xyz', url: 'https://t.example/{z}/{x}/{y}.jpg?k={key}', key: 'K', name: 'Farm flight' }).name, 'Farm flight');
  assert.match(satelliteProblem({ preset: 'nope' }), /Choose/);
});

test('a pasted tile address is forgiven its outer spaces and told what is wrong inside', () => {
  const planet = 'https://tiles.planet.com/basemaps/v1/planet-tiles/global_monthly_2026_10_mosaic/gmap/{z}/{x}/{y}.png?api_key={key}';
  assert.equal(satelliteProblem({ preset: 'custom_xyz', url: `  ${planet}\n`, key: 'PL' }), '');
  assert.ok(satelliteBackground({ preset: 'custom_xyz', url: ` ${planet} `, key: 'PL' }).url.endsWith('?api_key=PL'));
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: '' }), /Paste/);
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: planet.replace('global_monthly_2026_10_mosaic', '<mosaic name>'), key: 'PL' }), /< >/);
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: planet.replace('gmap', 'g map'), key: 'PL' }), /space/);
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: 'tiles.planet.com/{z}/{x}/{y}.png' }), /https:\/\//);
});

test('the background list gains and loses the satellite entry', () => {
  const base = [{ id: 'topo', name: 'Topographic' }];
  const on = withSatellite(base, { preset: 'esri' });
  assert.deepEqual(on.map((b) => b.id), ['topo', SAT_ID]);
  assert.deepEqual(withSatellite(on, { preset: 'none' }).map((b) => b.id), ['topo']);
  assert.equal(withSatellite(on, { preset: 'esri' }).length, 2, 'not added twice');
});

test('Google and Bing tile addresses are refused with a reason', () => {
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}' }), /Google/);
  assert.match(satelliteProblem({ preset: 'custom_xyz', url: 'https://ecn.t3.tiles.virtualearth.net/tiles/a{q}.jpeg?g=1&{z}{x}{y}' }), /Bing/);
});

test('Esri takes an optional token; EOX needs nothing', () => {
  assert.ok(!satelliteBackground({ preset: 'esri' }).url.includes('token'));
  assert.ok(satelliteBackground({ preset: 'esri', key: 'AAPK1' }).url.endsWith('/{x}?token=AAPK1'));
  assert.match(satelliteBackground({ preset: 'esri' }).attribution, /Vantor/);
  const eox = satelliteBackground({ preset: 'eox' });
  assert.ok(eox.url.startsWith('https://tiles.maps.eox.at/') && eox.url.includes('{z}/{y}/{x}'));
});

test('Copernicus Sentinel-2: latest, one date or the clearest of a month, under a cloud limit', () => {
  const base = { preset: 'copernicus', key: '0a1b2c3d-0000-4000-8000-000000000009', layers: '' };
  const latest = satelliteBackground(base);
  assert.equal(latest.url, 'https://sh.dataspace.copernicus.eu/ogc/wms/0a1b2c3d-0000-4000-8000-000000000009');
  assert.deepEqual(latest.wms, { layers: 'TRUE_COLOR', params: { MAXCC: '30', FORMAT: 'image/png', TRANSPARENT: 'TRUE', SHOWLOGO: 'false', WARNINGS: 'NO', PRIORITY: 'mostRecent' } });
  assert.equal(latest.name, 'Sentinel-2, latest');
  assert.match(satelliteProblem({ ...base, when: 'date', date: '' }), /date/);
  const day = satelliteBackground({ ...base, when: 'date', date: '2026-06-14', cloud: '10' });
  assert.deepEqual(day.wms.params, { MAXCC: '10', FORMAT: 'image/png', TRANSPARENT: 'TRUE', SHOWLOGO: 'false', WARNINGS: 'NO', TIME: '2026-06-14T00:00:00Z/2026-06-14T23:59:59Z' });
  assert.equal(day.name, 'Sentinel-2, 2026-06-14');
  assert.deepEqual(sentinelParams({ when: 'month', month: '2026-02', cloud: 150 }), { MAXCC: '100', FORMAT: 'image/png', TRANSPARENT: 'TRUE', SHOWLOGO: 'false', WARNINGS: 'NO', TIME: '2026-02-01T00:00:00Z/2026-02-28T23:59:59Z', PRIORITY: 'leastCC' });
  assert.equal(cloudLimit({ cloud: '' }), 30);
});

test('Sentinel-2 passes are listed through WFS and grouped by date and month', () => {
  const u = new URL(passesUrl({ preset: 'copernicus', key: '0a1b2c3d-0000-4000-8000-000000000009', cloud: 20 }, [1100000.4, 8300000, 1101000, 8301000], '2025-12-17', '2026-12-17', 100));
  assert.equal(u.origin + u.pathname, 'https://sh.dataspace.copernicus.eu/ogc/wfs/0a1b2c3d-0000-4000-8000-000000000009');
  assert.equal(u.searchParams.get('TYPENAMES'), 'S2.TILE', 'Copernicus knows only S2.TILE (DSS2 is "not found")');
  assert.equal(new URL(passesUrl({ preset: 'sentinelhub', key: 'i' }, [0, 0, 1, 1], 'a', 'b')).searchParams.get('TYPENAMES'), 'DSS2');
  assert.equal(new URL(passesUrl({ preset: 'copernicus', key: 'i' }, [0, 0, 1, 1], 'a', 'b', 0, 'OTHER')).searchParams.get('TYPENAMES'), 'OTHER');
  assert.equal(u.searchParams.get('BBOX'), '1100000,8300000,1101000,8301000');
  assert.equal(u.searchParams.get('MAXCC'), '20');
  assert.equal(u.searchParams.get('FEATURE_OFFSET'), '100');
  assert.equal(passesUrl({ preset: 'esri' }, [0, 0, 1, 1], 'a', 'b'), null);
  const passes = passesFrom([
    { properties: { date: '2026-06-14', time: '10:50:31', cloudCoverPercentage: 12.4 } },
    { properties: { date: '2026-06-14', time: '10:50:45', cloudCoverPercentage: 3.1 } },
    { properties: { date: '2026-06-02', cloudCoverPercentage: 25 } },
    { properties: { date: '2026-05-30', cloudCoverPercentage: 0 } },
    { properties: { nothing: true } },
  ]);
  assert.deepEqual(passes.map((p) => [p.date, p.cloud]), [['2026-06-14', 3.1], ['2026-06-02', 25], ['2026-05-30', 0]]);
  const months = passesByMonth(passes);
  assert.deepEqual(months.map((g) => [g.month, g.passes.length, g.clearest.date]), [['2026-06', 2, '2026-06-14'], ['2026-05', 1, '2026-05-30']]);
});

test('Planet basemaps: key and mosaic go into the address; the mosaic list reads newest first', () => {
  assert.match(satelliteProblem({ preset: 'planet', key: 'PLAK1', mosaic: '' }), /mosaic/);
  assert.match(satelliteProblem({ preset: 'planet', key: 'PLAK1', mosaic: 'a b' }), /mosaic name/);
  const pl = satelliteBackground({ preset: 'planet', key: 'PLAK1', mosaic: ' global_monthly_2026_10_mosaic ' });
  assert.equal(pl.url, 'https://tiles.planet.com/basemaps/v1/planet-tiles/global_monthly_2026_10_mosaic/gmap/{z}/{x}/{y}.png?api_key=PLAK1');
  assert.equal(pl.name, 'Planet, global_monthly_2026_10_mosaic');
  assert.ok(planetMosaicsUrl('K 1').endsWith('api_key=K%201'));
  const { list, next } = planetMosaics({ mosaics: [
    { name: 'm_2026_09', first_acquired: '2026-09-01T00:00:00Z', last_acquired: '2026-10-01T00:00:00Z' },
    { name: 'm_2026_10', first_acquired: '2026-10-01T00:00:00Z', last_acquired: '2026-11-01T00:00:00Z' }, { nope: 1 }], _links: { _next: 'https://api.planet.com/x?page=2' } });
  assert.deepEqual(list.map((m) => m.name), ['m_2026_10', 'm_2026_09']);
  assert.equal(next, 'https://api.planet.com/x?page=2');
});

test('every source has setup steps, and their links are https', () => {
  for (const p of SAT_PRESETS.filter((x) => x.id !== 'none')) {
    assert.ok(Array.isArray(p.setup) && p.setup.length >= 2, `${p.id} has steps`);
    for (const step of p.setup) for (const part of stepParts(step, 'https://site.example')) if (part.href) assert.match(part.href, /^https:\/\/[^\s]+$/);
  }
  assert.deepEqual(stepParts('Open [the dashboard](https://a.example/x#/y) and put {site} there.', 'https://s.example'),
    [{ text: 'Open ' }, { label: 'the dashboard', href: 'https://a.example/x#/y' }, { text: ' and put https://s.example there.' }]);
  assert.deepEqual(stepParts('No links, {z} stays.'), [{ text: 'No links, {z} stays.' }]);
});

test('Sentinel Hub answers: layers and feature types are read, errors are told in words', () => {
  assert.equal(capabilitiesUrl({ preset: 'copernicus', key: ' 0a1b2c3d-0000-4000-8000-000000000009 ' }), 'https://sh.dataspace.copernicus.eu/ogc/wms/0a1b2c3d-0000-4000-8000-000000000009?SERVICE=WMS&REQUEST=GetCapabilities');
  assert.equal(capabilitiesUrl({ preset: 'copernicus', key: 'i' }, 'wfs'), 'https://sh.dataspace.copernicus.eu/ogc/wfs/i?SERVICE=WFS&REQUEST=GetCapabilities');
  assert.equal(capabilitiesUrl({ preset: 'copernicus', key: '' }), null);
  assert.equal(capabilitiesUrl({ preset: 'esri' }), null);
  const caps = '<WMS_Capabilities><Capability><Layer><Title>all</Title><Layer queryable="1"><Name>NDVI</Name><Title>NDVI</Title></Layer>\n<Layer queryable="1">\n <Name>TRUE_COLOR</Name></Layer></Layer></Capability></WMS_Capabilities>';
  assert.deepEqual(layersFrom(caps), ['NDVI', 'TRUE_COLOR']);
  assert.deepEqual(featureTypesFrom('<wfs:FeatureTypeList><wfs:FeatureType><wfs:Name>S2.TILE</wfs:Name></wfs:FeatureType></wfs:FeatureTypeList>'), ['S2.TILE']);
  assert.equal(trueColourLayer(['B04', 'NDVI', 'TRUE_COLOR']), 'TRUE_COLOR');
  assert.equal(trueColourLayer(['1_TRUE_COLOR', '2_FALSE_COLOR']), '1_TRUE_COLOR');
  assert.equal(trueColourLayer(['NDVI']), '');
  // the real answers of sh.dataspace.copernicus.eu, 20 December 2026
  const bad = "<?xml version='1.0' encoding=\"UTF-8\"?>\n<ServiceExceptionReport>\n\t<ServiceException>\n\t\t<![CDATA[ Invalid instance id: 0000 ]]>\n\t</ServiceException>\n</ServiceExceptionReport>";
  assert.equal(serviceMessage(bad), 'Invalid instance id: 0000');
  assert.match(passesError(400, bad, 'Copernicus').message, /^Copernicus did not accept the instance id/);
  const type = '<ServiceExceptionReport><ServiceException code="InvalidParameterValue"><![CDATA[ TYPENAME=DSS2 not found! ]]></ServiceException></ServiceExceptionReport>';
  assert.equal(passesError(400, type).retryType, true);
  assert.doesNotMatch(passesError(400, type).message, /instance id/, 'a wrong request is not blamed on the instance id');
  const none = '<ServiceExceptionReport><ServiceException code="InvalidParameterValue"><![CDATA[ Parameter GEOMETRY and BBOX and the instance area of interest (if set) must intersect! ]]></ServiceException></ServiceExceptionReport>';
  assert.deepEqual(passesError(400, none), { none: true });
  assert.equal(passesError(500, '', 'Copernicus').message, 'Copernicus answered 500');
  assert.equal(passesError(400, '<x><ServiceException>MAXCC out of range</ServiceException></x>', 'Copernicus').message, 'Copernicus answered: MAXCC out of range');
});

test('Norge i bilder needs no key and lists its layers without one', () => {
  const nib = satelliteBackground({ preset: 'norgeibilder' });
  assert.deepEqual([nib.url, nib.wms.layers, nib.maxZoom], ['https://wms.geonorge.no/skwms1/wms.nib', 'ortofoto', 21]);
  assert.equal(nib.wms.params, undefined, 'no Sentinel-2 date parameters');
  assert.match(nib.attribution, /Norge i bilder/);
  assert.equal(satelliteBackground({ preset: 'norgeibilder', layers: 'Other' }).wms.layers, 'Other');
  assert.equal(capabilitiesUrl({ preset: 'norgeibilder' }), 'https://wms.geonorge.no/skwms1/wms.nib?SERVICE=WMS&REQUEST=GetCapabilities');
  assert.equal(capabilitiesUrl({ preset: 'norgeibilder' }, 'wfs'), null);
  assert.equal(capabilitiesUrl({ preset: 'copernicus' }), null, 'a source with a key still needs it');
});

test('Mapbox Satellite takes a public token only, and shows the Mapbox logo and credits', () => {
  assert.match(satelliteProblem({ preset: 'mapbox', key: '' }), /Mapbox access token is needed/);
  assert.match(satelliteProblem({ preset: 'mapbox', key: 'sk.eyJ1Ijo' }), /secret token/);
  assert.match(satelliteProblem({ preset: 'mapbox', key: 'abc' }), /starts with pk\./);
  const mb = satelliteBackground({ preset: 'mapbox', key: ' pk.eyJ1IjoiYSJ9.x ' });
  assert.equal(mb.url, 'https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}.jpg90?access_token=pk.eyJ1IjoiYSJ9.x');
  assert.ok(!mb.wms);
  assert.match(mb.attribution, /<img src="data:image\/svg\+xml/);
  for (const w of ['© <a href="https://www.mapbox.com/about/maps/"', 'OpenStreetMap', 'Maxar', 'Improve this map']) assert.ok(mb.attribution.includes(w), w);
});

test('each source keeps its own key: switching never carries one source\'s key or layer to another', async () => {
  const { normalSatellite, switchSource, withoutKeys } = await import('../satellite.js');
  const ID = '0a1b2c3d-0000-4000-8000-000000000009';
  let d = normalSatellite({ preset: 'mapbox', key: 'pk.eyJ1IjoiYSJ9.x' });
  d = switchSource(d, 'copernicus');
  assert.equal(d.key, '', 'the Mapbox token does not show under Copernicus');
  d = { ...d, key: ID, layers: 'TRUE_COLOR' };
  d = switchSource(d, 'norgeibilder');
  assert.deepEqual([d.key, d.layers], ['', '']);
  d = switchSource(d, 'mapbox');
  assert.equal(d.key, 'pk.eyJ1IjoiYSJ9.x');
  d = switchSource(d, 'copernicus');
  assert.deepEqual([d.key, d.layers], [ID, 'TRUE_COLOR']);
  // a choice saved by an older version (one key for all) gives its key to its own source only
  const old = normalSatellite({ preset: 'copernicus', key: ID, layers: 'TRUE_COLOR' });
  assert.equal(switchSource(old, 'mapbox').key, '');
  // a file never gets a key
  const out = withoutKeys(d);
  assert.equal(out.key, '');
  assert.ok(Object.values(out.sources).every((f) => f.key === ''));
  assert.ok(!JSON.stringify(out).includes('pk.eyJ'));
});

test('a key pasted under the wrong source is named for what it is', () => {
  assert.match(satelliteProblem({ preset: 'copernicus', key: 'pk.eyJ1IjoiYSJ9.x' }), /Mapbox token/);
  assert.match(satelliteProblem({ preset: 'copernicus', key: 'abc' }), /instance id is a code/);
  assert.match(satelliteProblem({ preset: 'mapbox', key: '0a1b2c3d-0000-4000-8000-000000000009' }), /instance id/);
  assert.match(satelliteProblem({ preset: 'maptiler', key: 'pk.eyJ1IjoiYSJ9.x' }), /Mapbox token/);
  assert.equal(satelliteProblem({ preset: 'copernicus', key: ' 0A1B2C3D-0000-4000-8000-000000000009 ' }), '');
});

test('the team key is used only where this browser has none of its own, and is marked so the page never shows it', async () => {
  const { withTeamKey } = await import('../satellite.js');
  const team = { mapbox: { key: 'pk.team' } };
  const t = withTeamKey({ preset: 'mapbox', key: '' }, team);
  assert.deepEqual([t.key, t.teamKey], ['pk.team', true]);
  const own = withTeamKey({ preset: 'mapbox', key: 'pk.mine' }, team);
  assert.deepEqual([own.key, own.teamKey], ['pk.mine', false]);
  assert.equal(withTeamKey({ preset: 'copernicus', key: '' }, team).key, '');
  assert.equal(withTeamKey({ preset: 'mapbox', key: '' }, null).key, '');
});

test('Through time fills the parts a date\'s pass missed with the newest earlier pass', () => {
  const p = sentinelParams({ when: 'date', date: '2026-06-14', cloud: 20 }, { fillDays: 60 });
  assert.equal(p.TIME, '2026-04-15T00:00:00Z/2026-06-14T23:59:59Z');
  assert.equal(p.PRIORITY, 'mostRecent');
  assert.equal(p.TRANSPARENT, 'TRUE');
  assert.equal(p.SHOWLOGO, 'false');
});
