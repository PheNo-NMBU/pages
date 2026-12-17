import test from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_SATELLITE, SAT_ID, satelliteBackground, satelliteProblem, withSatellite } from '../satellite.js';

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
  const sh = satelliteBackground({ preset: 'sentinelhub', key: 'inst-1', layers: '' });
  assert.deepEqual([sh.url, sh.wms.layers], ['https://services.sentinel-hub.com/ogc/wms/inst-1', 'TRUE-COLOR']);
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
