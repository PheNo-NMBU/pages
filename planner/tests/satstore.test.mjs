import test from 'node:test';
import assert from 'node:assert/strict';
import { areaBytes, areaPixels, areaProblem, inSeasons, keptAt, keptPasses, missingPasses, newArea, overCap, pictureUrl, seasonSpans } from '../satstore.js';

// about 1.1 × 2 km in web mercator at Ås (59.66° N): on the ground half of that
const AS = [1195000, 8320000, 1197200, 8324000];

test('an area is cut at 10 m on the ground, not in web mercator metres', () => {
  const { width, height } = areaPixels(AS);
  assert.ok(Math.abs(width - 111) <= 1, `width ${width}`);
  assert.ok(Math.abs(height - 202) <= 1, `height ${height}`);
  assert.equal(areaProblem(AS), '');
  assert.match(areaProblem([0, 0, 1e6, 1e6]), /Zoom in/);
  assert.match(areaProblem([0, 0, 10, 10]), /smaller/);
  assert.match(areaProblem(null), /not known/);
});

test('seasons: from a year to this one, in the chosen months, never past today', () => {
  assert.deepEqual(seasonSpans(2025, [4, 10], new Date('2026-06-15T12:00:00Z')), [{ from: '2025-04-01', to: '2025-10-31' }, { from: '2026-04-01', to: '2026-06-15' }]);
  assert.deepEqual(seasonSpans(2026, [5, 9], new Date('2026-03-01T00:00:00Z')), []);
  assert.deepEqual(seasonSpans(2026, [1, 2], new Date('2026-12-20T00:00:00Z')), [{ from: '2026-01-01', to: '2026-02-28' }]);
  const a = newArea({ name: 'Farm', bbox: AS, fromYear: 2025, months: [4, 10], layers: ['TRUE_COLOR', 'NDVI', 'TRUE_COLOR', ''] });
  assert.deepEqual(a.layers, ['TRUE_COLOR', 'NDVI']);
  assert.ok(inSeasons(a, '2025-04-01') && inSeasons(a, '2026-10-31'));
  assert.ok(!inSeasons(a, '2024-06-01') && !inSeasons(a, '2025-11-02') && !inSeasons(a, '2026-03-31'));
});

test('only the pictures not kept yet are fetched, newest first; a refused date is not asked again', () => {
  const a = { ...newArea({ bbox: AS, fromYear: 2025, layers: ['TRUE_COLOR'] }), dates: { '2026-06-14': { cloud: 3, bytes: 10 } }, failed: ['2026-06-02'] };
  const todo = missingPasses(a, [{ date: '2026-06-14', cloud: 3 }, { date: '2026-06-02', cloud: 5 }, { date: '2025-05-01', cloud: 1 }, { date: '2026-07-09', cloud: 20 }, { date: '2024-07-09', cloud: 0 }, { date: '2026-12-01', cloud: 0 }, { date: '2026-07-09', cloud: 5 }]);
  assert.deepEqual(todo.map((p) => [p.date, p.cloud]), [['2026-07-09', 5], ['2025-05-01', 1]], 'a date listed twice (two tiles, two seasons) is fetched once');
});

test('over its space an area drops the cloudiest pictures first, then the oldest', () => {
  const MB = 1024 * 1024;
  const a = { capMB: 3, dates: { '2026-05-01': { cloud: 1, bytes: MB }, '2026-05-02': { cloud: 25, bytes: MB }, '2026-05-03': { cloud: 1, bytes: MB }, '2026-05-04': { cloud: 10, bytes: MB }, '2026-05-05': { cloud: 25, bytes: MB } } };
  assert.equal(areaBytes(a), 5 * MB);
  assert.deepEqual(overCap(a), ['2026-05-02', '2026-05-05']);
  assert.deepEqual(overCap({ ...a, capMB: 100 }), []);
});

test('one picture per date is asked with the whole area, at its 10 m size', () => {
  const a = newArea({ bbox: AS, fromYear: 2025, layers: ['TRUE_COLOR'] });
  const u = new URL(pictureUrl('https://sh.dataspace.copernicus.eu/ogc/wms/0a1b2c3d-0000-4000-8000-000000000009', a, '2026-06-14', 'TRUE_COLOR'));
  assert.equal(u.origin + u.pathname, 'https://sh.dataspace.copernicus.eu/ogc/wms/0a1b2c3d-0000-4000-8000-000000000009');
  const q = Object.fromEntries(u.searchParams);
  assert.equal(q.REQUEST, 'GetMap');
  assert.equal(q.CRS, 'EPSG:3857');
  assert.equal(q.BBOX, AS.join(','));
  assert.equal(q.TIME, '2026-06-14T00:00:00Z/2026-06-14T23:59:59Z');
  assert.equal(q.LAYERS, 'TRUE_COLOR');
  assert.equal([q.WIDTH, q.HEIGHT].join('x'), `${areaPixels(AS).width}x${areaPixels(AS).height}`);
});

test('the slider gets the kept dates; each stop shows the newest kept picture at or before it', () => {
  const a = { id: 'a', name: 'A', layers: ['TRUE_COLOR'], dates: { '2026-06-14': { cloud: 4 }, '2026-05-30': { cloud: 1 } } };
  const b = { id: 'b', name: 'B', layers: ['TRUE_COLOR'], dates: { '2026-06-14': { cloud: 2 } } };
  assert.deepEqual(keptPasses([a, b]).sort((x, y) => x.date.localeCompare(y.date)), [{ date: '2026-05-30', cloud: 1, kept: true }, { date: '2026-06-14', cloud: 2, kept: true }]);
  assert.deepEqual(keptAt([a, b], '2026-06-01').map((k) => [k.area.id, k.date]), [['a', '2026-05-30']]);
  assert.deepEqual(keptAt([a, b], '2026-06-20').map((k) => [k.area.id, k.date]), [['a', '2026-06-14'], ['b', '2026-06-14']]);
  assert.deepEqual(keptAt([a], '2026-01-01'), []);
});

test('kept pictures come as transparent PNG without the logo; older black parts can be made see-through', async () => {
  const { clearNoData, pictureUrl } = await import('../satstore.js');
  const u = new URL(pictureUrl('https://x/wms', { bbox: [0, 0, 1000, 1000] }, '2026-06-14', 'TRUE_COLOR'));
  assert.deepEqual([u.searchParams.get('FORMAT'), u.searchParams.get('TRANSPARENT'), u.searchParams.get('SHOWLOGO')], ['image/png', 'TRUE', 'false']);
  const px = new Uint8ClampedArray([0, 0, 0, 255, 3, 5, 2, 255, 40, 50, 30, 255, 0, 0, 60, 255]);
  assert.equal(clearNoData(px), 2);
  assert.deepEqual([px[3], px[7], px[11], px[15]], [0, 0, 255, 255]);
});
