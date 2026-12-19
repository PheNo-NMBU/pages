import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import * as T from '../trials.js';
import { makeRecord } from '../trial/record.js';
import { buildSeasonExport, fieldBoundary } from '../seasonexport.js';

const design = { pattern: { name: 'T', rows: 2, cols: 3, parcel_width: 2, parcel_length: 10, way_width: 1 }, rows_per_block: 1 };
const now = new Date(2027, 4, 3, 9, 30, 0);
const trial = T.newTrialField('Oats', { design, record: makeRecord({ zone: 25832, position: [600000, 6614000], ground: false }) }, now, 't1');
const stored = { id: 's1', name: 'Old field', visible: true, epsg: 25832, source: 'x.mgis2x', layers: [{ name: 'Old', kind: 'plots', count: 2, columns: ['NAME'] }, { name: 'Old_AB', kind: 'ab', count: 1, columns: [] }] };
const storedShapes = [{ features: [{ coords: [[600100, 6614010], [600102, 6614010], [600102, 6614000], [600100, 6614000]], attrs: { NAME: 'a' }, label: '1' }, { coords: [[600103, 6614010], [600105, 6614010], [600105, 6614000], [600103, 6614000]], attrs: { NAME: 'b' }, label: '2' }] },
  { features: [{ coords: [[600102.5, 6613999], [600102.5, 6614011]], attrs: {}, label: '' }] }];
let ws = M.addGroup({ ...M.emptyWorkspace(), zone: 25832 }, 'Season 2027', 'g1');
ws = M.addFields(ws, 'g1', [trial.field, stored]);
const shapes = { t1: trial.shapes, s1: storedShapes };
const text = (f) => new TextDecoder().decode(f.bytes);

test('a season export: ticked fields in folders, boundaries of the season, and a preview of exactly that', () => {
  const out = buildSeasonExport(ws, shapes, 'g1', { fields: ['t1', 's1'], kinds: ['geojson_utm'], lines: true, boundaries: 'season', now });
  assert.deepEqual(out.files.map((f) => f.name), ['Oats/Oats_20270503_0930_plots_utm32.geojson', 'Oats/Oats_20270503_0930_lines_utm32.geojson',
    'Old field/Old field_20270503_0930_plots_utm.geojson', 'Old field/Old field_20270503_0930_lines_utm.geojson', 'Season 2027_boundaries_20270503_0930_utm.geojson']);
  const b = JSON.parse(text(out.files.at(-1)));
  assert.deepEqual(b.features.map((f) => f.properties.name), ['Oats', 'Old field']);
  assert.equal(b.features[1].properties.area_m2, 50);
  const lines = JSON.parse(text(out.files[1])).features.length;
  assert.equal(out.preview.plots.length, 8);
  assert.equal(out.preview.lines.length, lines + 1);
  assert.equal(out.preview.boundaries.length, 2);
  assert.equal(out.summary, `2 fields, 8 plots, ${lines + 1} lines, 2 boundaries`);
  assert.equal(out.zipName, 'Season 2027_20270503_0930.zip');
  assert.deepEqual(JSON.parse(text(out.files[2])).features[1].properties, { NAME: 'b', label: '2', field: 'Old field', number: 2 });
});

test('one field: no folders; inset shows in the preview; boundaries of the ticked fields only', () => {
  const out = buildSeasonExport(ws, shapes, 'g1', { fields: ['t1'], kinds: ['shp'], inset: { left: 0.5 }, boundaries: 'selected', now });
  assert.ok(out.files.every((f) => !f.name.includes('/')));
  assert.equal(out.files.filter((f) => f.name.includes('boundaries')).length, 5);
  assert.equal(out.preview.plots[0][0][0], 600000.5);
  assert.equal(out.preview.boundaries.length, 1);
  assert.deepEqual(fieldBoundary(trial.field, trial.shapes).length, 4);
  assert.equal(out.zipName, 'Oats_20270503_0930.zip');
});

test('machine packages take trials and fields from files; the Trimble folder gets every wanted boundary', () => {
  const w = buildSeasonExport(ws, shapes, 'g1', { fields: ['t1', 's1'], machine: { kind: 'wintersteiger' }, boundaries: 'season', now });
  assert.match(w.zipName, /^WINTERSTEIGER_/);
  assert.ok(w.notes.some((n) => /Old field: its table has no ROW and COL/.test(n)) && w.notes.some((n) => /no place for boundaries/.test(n)));
  assert.equal(w.preview.plots.length, 8, 'the plots of both are shown and written');
  const wd = w.files.find((f) => f.name.endsWith('.dbf')).bytes;
  assert.equal(new DataView(wd.buffer, wd.byteOffset).getUint32(4, true), 8);
  const a = buildSeasonExport(ws, shapes, 'g1', { fields: ['t1'], machine: { kind: 'trimble', client: 'C', farm: 'F' }, boundaries: 'season', now });
  assert.ok(a.files.some((f) => f.name === 'AgGPS/Data/C/F/Oats/Boundary.shp'));
  const dbf = a.files.find((f) => f.name.endsWith('Boundary.dbf')).bytes;
  assert.equal(new DataView(dbf.buffer, dbf.byteOffset).getUint32(4, true), 2, 'two boundaries');
  assert.ok(a.preview.lines.length > 0);
  // a field that came from a file goes to the display with its plots and its AB line
  const s = buildSeasonExport(ws, shapes, 'g1', { fields: ['s1'], machine: { kind: 'trimble', client: 'C', farm: 'F' }, now });
  assert.deepEqual([s.preview.plots.length, s.preview.lines.length], [2, 1]);
  const names = s.files.map((f) => f.name);
  assert.ok(names.includes('AgGPS/Data/C/F/Old field/AreaFeature.shp') && names.includes('AgGPS/Data/C/F/Old field/LineFeature.shp'), names.join());
  assert.throws(() => buildSeasonExport(ws, shapes, 'g1', { fields: ['s1'], machine: { kind: 'trimble', tmx: true } }), /only for trials made here/);
});

test('what of each field: plots, lines and points can each be left out; KML holds them all', () => {
  const pts = { id: 'p1', name: 'Probes', visible: true, epsg: 25832, layers: [{ name: 'Probes', kind: 'points', count: 2, columns: [] }] };
  const w2 = M.addFields(ws, 'g1', [pts]), sh = { ...shapes, p1: [{ features: [{ coords: [[600050, 6614005]], attrs: { depth: '30' }, label: 'P1' }, { coords: [[600060, 6614005]], attrs: {}, label: 'P2' }] }] };
  const all = buildSeasonExport(w2, sh, 'g1', { fields: ['s1', 'p1'], kinds: ['geojson_lonlat', 'kml', 'shp'], lines: true, points: true, now });
  const names = all.files.map((f) => f.name);
  assert.ok(names.includes('Probes/Probes_20270503_0930_points_lonlat.geojson') && names.includes('Probes/Probes_20270503_0930_points.shp'), names.join());
  const gj = JSON.parse(text(all.files.find((f) => f.name.endsWith('points_lonlat.geojson'))));
  assert.deepEqual([gj.features.length, gj.features[0].geometry.type, gj.features[0].properties.depth], [2, 'Point', '30']);
  const k = text(all.files.find((f) => f.name === 'Old field/Old field_20270503_0930.kml'));
  assert.ok(k.includes('<LineString>') && (k.match(/<Polygon>/g) || []).length === 2);
  assert.ok(text(all.files.find((f) => f.name === 'Probes/Probes_20270503_0930.kml')).includes('<Point><coordinates>'));
  assert.deepEqual([all.preview.plots.length, all.preview.lines.length, all.preview.points.length], [2, 1, 2]);
  assert.equal(all.summary, '2 fields, 2 plots, 1 line, 2 points');
  const linesOnly = buildSeasonExport(w2, sh, 'g1', { fields: ['t1', 's1', 'p1'], kinds: ['geojson_utm'], plots: false, lines: true, now });
  assert.ok(linesOnly.files.length >= 2 && linesOnly.files.every((f) => /_lines_/.test(f.name)), linesOnly.files.map((f) => f.name).join());
  assert.equal(linesOnly.preview.plots.length, 0);
  assert.ok(linesOnly.notes.some((n) => /Probes: nothing to export/.test(n)));
});

test('refusals', () => {
  assert.throws(() => buildSeasonExport(ws, shapes, 'g1', { fields: [], kinds: ['kml'] }), /Tick at least one field/);
  assert.throws(() => buildSeasonExport(ws, shapes, 'g1', { fields: ['t1'], kinds: [] }), /at least one kind/);
  assert.throws(() => buildSeasonExport(ws, shapes, 'g1', { fields: ['s1'], kinds: ['kml'], plots: false }), /nothing to export/);
  assert.throws(() => buildSeasonExport(ws, shapes, 'nope', { fields: ['t1'], kinds: ['kml'] }), /season/);
});

test('only the boundaries: field outlines as KML for Google My Maps, no plots', () => {
  const out = buildSeasonExport(ws, shapes, 'g1', { fields: ['t1', 's1'], kinds: ['kml'], boundaries: 'selected', onlyBoundaries: true, now });
  assert.deepEqual(out.files.map((f) => f.name), ['Season 2027_boundaries_20270503_0930.kml']);
  const k = text(out.files[0]);
  assert.equal((k.match(/<Placemark>/g) || []).length, 2);
  assert.ok(k.includes('<name>Oats</name>') && k.includes('<name>Old field</name>'));
  assert.deepEqual([out.preview.plots.length, out.preview.boundaries.length], [0, 2]);
  assert.equal(out.summary, '2 fields, 0 plots, 2 boundaries');
});
