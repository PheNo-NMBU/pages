import test from 'node:test';
import assert from 'node:assert/strict';
import { concat, encBytes, encInt, encStr, fields, readVarint, encVarint } from '../pbwire.js';
import { ProjectError, baseName, cleanType, convertValue, readProject } from '../reader.js';
import { coordsFit, epsgInfo, lonLatToUtm, toLonLat, utmToLonLat } from '../utm.js';
import { assignGroups, describeGroup, fieldKey, layerRole } from '../groups.js';
import { countText, fold, layerView, parseQuery } from '../view.js';
import { convexHull, fieldOutline, minAreaRectangle, polygonArea } from '../outline.js';
import { kmlChunk, kmlColor, kmlPlacemark, kmlStyle } from '../kml.js';
import { crc32, makeZip } from '../zip.js';
import { buildExport, exportPlan, nameColumns, timeStamp } from '../exporter.js';
import { sampleProject } from '../sample.js';

const project = () => { const p = readProject(sampleProject(), 'x.mgis2x'); assignGroups(p.layers); return p; };
const byName = (p, n) => p.layers.find((l) => l.name === n);

test('varint round trip, also large and negative', () => {
  for (const v of [0, 1, 127, 128, 300, 25832, 2 ** 32 + 5]) assert.equal(readVarint(encVarint(v), 0, 10)[0], v);
  assert.equal(encVarint(-1).length, 10);
});

test('fields: stops with an error on a length past the end', () => {
  const bad = concat(encBytes(1, new Uint8Array(5))).slice(0, 4);
  assert.throws(() => [...fields(bad)], /runs past the end/);
});

test('reader: project name, epsg, layers, types, counts, folder', () => {
  const p = project();
  assert.equal(p.name, 'Demo trials 2026');
  assert.equal(p.epsg, 25832);
  assert.equal(p.layers.length, 11);
  const barley = byName(p, '26 Demo North barley');
  assert.deepEqual([barley.type, barley.count, barley.rows, barley.folder], ['polygon', 48, 48, 'North']);
  assert.deepEqual(barley.columns, [{ name: 'PLOT', type: 'Int32' }, { name: 'ENTRY', type: 'String' }, { name: 'AREA', type: 'Double' }]);
  assert.equal(byName(p, '26 Demo North barley_AB').type, 'polyline');
  assert.equal(byName(p, 'Sign posts').type, 'point');
  assert.equal(byName(p, 'Prj_Label').type, 'label');
  assert.deepEqual([byName(p, 'Empty layer').type, byName(p, 'Empty layer').count], ['empty', 0]);
  assert.equal(byName(p, '26 Demo South oats').folder, '');
});

test('reader: features carry coordinates, label and typed attributes', () => {
  const p = project();
  const f = p.features(byName(p, '26 Demo North barley').index)[0];
  assert.equal(f.coords.length, 4);
  assert.deepEqual(f.coords[0], [600200, 6615300]);
  assert.equal(f.label, '101');
  assert.deepEqual(f.attrs, { PLOT: 101, ENTRY: 'Line 18', AREA: 12.25 });
  const posts = p.features(byName(p, 'Sign posts').index);
  assert.equal(posts[2].attrs.TEXT, null);           // empty cell
  assert.deepEqual(posts[0].coords, [[600205, 6615294]]);
  const lbl = p.features(byName(p, 'Prj_Label').index)[0];
  assert.deepEqual([lbl.label, lbl.coords], ['Demo farm 2026', [[600230, 6615340]]]);
  assert.equal(p.features(0), p.features(0));         // cached
});

test('reader: values and type names', () => {
  assert.equal(cleanType('System.Int32, mscorlib, Version=4.0.0.0'), 'Int32');
  assert.equal(convertValue('8.25', 'Double'), 8.25);
  assert.equal(convertValue('8,25', 'Double'), 8.25);  // decimal comma accepted
  assert.equal(convertValue('', 'String'), null);
  assert.equal(convertValue('abc', 'Int32'), 'abc');
  assert.equal(convertValue('True', 'Boolean'), true);
  assert.equal(baseName('a/b.SHP'), 'a_b');
});

test('reader: a file that is not a project gives a plain message', () => {
  assert.throws(() => readProject(new TextEncoder().encode('hello, this is text')), ProjectError);
  assert.throws(() => readProject(encStr(2, 'only a name')), /not a MiniGIS project/);
  assert.throws(() => readProject(sampleProject().slice(0, 500)), ProjectError);
});

test('utm: reference values and round trip', () => {
  const [lon0, lat0] = utmToLonLat(500000, 0, 32);
  assert.ok(Math.abs(lon0 - 9) < 1e-12 && Math.abs(lat0) < 1e-12);
  const [, n60] = lonLatToUtm(9, 60, 32);
  assert.ok(Math.abs(n60 - 6651411.190) < 0.002, String(n60));  // published meridian arc to 60 N x 0.9996
  for (const [lon, lat, zone, south] of [[10.75, 59.91, 32, false], [5.3, 60.4, 32, false], [18.9, 69.6, 33, false], [30, 70, 35, false], [147, -42, 55, true]]) {
    const [e, n] = lonLatToUtm(lon, lat, zone, south);
    const [lon2, lat2] = utmToLonLat(e, n, zone, south);
    assert.ok(Math.abs(lon2 - lon) < 1e-8 && Math.abs(lat2 - lat) < 1e-8, `${lon},${lat}: ${lon2 - lon} ${lat2 - lat}`);  // 1e-8 degrees is about 1 mm
  }
});

test('utm: which EPSG codes are understood', () => {
  assert.equal(epsgInfo(25832).zone, 32);
  assert.equal(epsgInfo(32633).name, 'WGS 84 / UTM zone 33N');
  assert.equal(epsgInfo(32755).south, true);
  assert.equal(epsgInfo(4326).kind, 'lonlat');
  assert.equal(epsgInfo(3857), null);
  assert.equal(toLonLat(null), null);
  assert.deepEqual(toLonLat(4326)(10, 60), [10, 60]);
  assert.deepEqual([coordsFit(25832, 600200, 6615300), coordsFit(4326, 600200, 6615300), coordsFit(25832, 10.7, 59.9), coordsFit(4326, 10.7, 59.9)], [true, false, false, true]);
});

test('groups: plots and AB lines of a field share a group', () => {
  const p = project();
  const groups = assignGroups(p.layers);
  const g = groups.find((x) => x.key === '26_demo_north_barley');
  assert.deepEqual(g.layers.map((l) => l.name), ['26 Demo North barley', '26 Demo North barley_AB']);
  assert.equal(describeGroup(g.layers), '1 Plots, 1 AB lines');
  assert.equal(layerRole(g.layers[1]), 'ab_lines');
  assert.equal(fieldKey('24x_y (plots).shp'), '24x_y');
  assert.equal(fieldKey('AB'), 'ab');  // only role words: keeps its name
  const merged = assignGroups([{ sourceName: '24x_y', type: 'polygon' }, { sourceName: '24_x_y_AB', type: 'polyline' }]);
  assert.equal(merged.length, 1);
});

test('view: query, filters, sort, hint for matches outside the filters', () => {
  const p = project();
  assert.deepEqual(parseQuery('North -AB'), { inc: ['north'], exc: ['ab'] });
  assert.equal(fold('Øst Café'), 'øst cafe');
  let v = layerView(p.layers, { query: 'north -ab' });
  assert.deepEqual(v.shown.map((l) => l.name), ['26 Demo North barley', '26 Demo North wheat']);
  v = layerView(p.layers, { query: 'north', filters: { types: ['polyline'] } });
  assert.deepEqual([v.shown.length, v.outside], [2, 2]);
  v = layerView(p.layers, { filters: { types: ['polygon'] }, sort: 'count', desc: true });
  assert.deepEqual(v.shown.map((l) => l.count), [60, 48, 48, 40]);
  assert.deepEqual(v.shown.slice(1, 3).map((l) => l.name), ['26 Demo North barley', '26 Demo South oats']);  // tie keeps file order
  v = layerView(p.layers, { filters: { selected: true } }, new Set([3]));
  assert.deepEqual(v.shown.map((l) => l.index), [3]);
  v = layerView(p.layers, { query: 'øst' });
  assert.equal(v.shown.length, 2);
  assert.equal(layerView(p.layers, { filters: { attrs: true } }).shown.length, 5);
  assert.equal(countText(3, 11), '3 of 11');
  assert.equal(countText(11, 11), '11 layers');
});

test('outline: rotated rectangle is found from its plots', () => {
  assert.equal(polygonArea([[0, 0], [4, 0], [4, 3], [0, 3]]), 12);
  assert.equal(convexHull([[0, 0], [2, 0], [1, 0.5], [2, 2], [0, 2], [1, 1]]).length, 4);
  const rect = minAreaRectangle([[0, 0], [2, 2], [1, 3], [-1, 1], [0.5, 1.5]]);
  assert.ok(Math.abs(polygonArea(rect) - 4) < 1e-9);
  const p = project();
  const o = fieldOutline(p.features(byName(p, '26 Demo North barley').index));
  // 12 cols x 2.5 m less the last gap, 4 rows x 7 m less the last gap
  assert.ok(Math.abs(o.area - (11 * 2.5 + 2) * (3 * 7 + 6)) < 1e-6, String(o.area));
  assert.equal(o.plots, 48);
  assert.equal(o.warning, '');
  assert.equal(fieldOutline([{ coords: [[0, 0], [1, 1]] }]), null);
  const stray = fieldOutline([{ coords: [[0, 0], [1, 0], [1, 1], [0, 1]] }, { coords: [[50, 50], [51, 50], [51, 51], [50, 51]] }]);
  assert.match(stray.warning, /stray plots or use Hull/);
});

test('kml: colours, closing the ring, escaping, splitting', () => {
  assert.equal(kmlColor('#1565C0', 0x40), '40c06515');
  const pm = kmlPlacemark('A & <B>', [[10, 60], [10.1, 60], [10.1, 60.1]], 'plot', { decimals: 3, data: { 'x"y': null, n: 5 } });
  assert.match(pm, /<name>A &amp; &lt;B&gt;<\/name>/);
  assert.match(pm, /<coordinates>10.000,60.000 10.100,60.000 10.100,60.100 10.000,60.000<\/coordinates>/);
  assert.match(pm, /<Data name="x&quot;y"><value><\/value><\/Data><Data name="n"><value>5<\/value>/);
  const many = Array.from({ length: 4500 }, () => pm);
  const docs = kmlChunk(many, 'Field', [kmlStyle('plot', '#1565C0', 1.5, 64)]);
  assert.deepEqual(docs.map((d) => d.count), [2000, 2000, 500]);
  assert.match(docs[2].text, /<name>Field \(part 3 of 3\)<\/name>/);
  assert.equal(kmlChunk(many.slice(0, 10), 'F', [], 2000, 1500).length > 1, true);
});

test('zip: crc and layout', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const z = makeZip([{ name: 'a.kml', bytes: new Uint8Array([1, 2, 3]) }, { name: 'ø.kml', bytes: new Uint8Array(0) }], new Date(2026, 11, 14, 9, 31));
  const dv = new DataView(z.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  assert.equal(dv.getUint16(z.length - 22 + 10, true), 2);
  assert.equal(dv.getUint32(z.length - 22 + 16, true), 30 + 5 + 3 + 30 + 6);
});

test('export plots: one file per polygon layer, AB lines never included', () => {
  const p = project();
  const now = new Date(2026, 11, 14, 9, 31);
  const sel = p.layers.filter((l) => l.name.includes('North'));
  assert.match(exportPlan(sel, 'plots'), /^2 KML files.*2 line layers left out: AB lines never go to KML/);
  const r = buildExport(p, sel, { mode: 'plots', epsg: 25832, nameFrom: 'attr:ENTRY', now });
  assert.deepEqual(r.files.map((f) => f.name), ['Demo trials 2026_26 Demo North barley_20261214_0931.kml', 'Demo trials 2026_26 Demo North wheat_20261214_0931.kml']);
  assert.deepEqual(r.files.map((f) => f.features), [48, 60]);
  assert.equal(r.skipped.length, 2);
  assert.match(r.files[0].text, /<name>Line 18<\/name>/);
  assert.match(r.files[0].text, /<Data name="field"><value>26_demo_north_barley<\/value>/);
  const m = r.files[0].text.match(/<coordinates>([\d.]+),([\d.]+) /);
  assert.ok(Math.abs(+m[1] - 10.79) < 0.02 && Math.abs(+m[2] - 59.66) < 0.02, m[0]);
  assert.equal(r.files[0].text.includes('LineString'), false);
  const plain = buildExport(p, sel, { mode: 'plots', epsg: 25832, stamp: false, attrs: false, now });
  assert.equal(plain.files[0].name, 'Demo trials 2026_26 Demo North barley.kml');
  assert.match(plain.files[0].text, /<name>101<\/name>/);
  assert.equal(plain.files[0].text.includes('ExtendedData'), false);
});

test('export outlines: one file, one polygon per field, named after the layer', () => {
  const p = project();
  const r = buildExport(p, p.layers, { mode: 'outlines', epsg: 25832, now: new Date(2026, 0, 2, 3, 4) });
  assert.equal(r.files.length, 1);
  assert.equal(r.files[0].name, 'Demo trials 2026_field_outlines_20260102_0304.kml');
  assert.equal(r.files[0].features, 4);
  assert.equal((r.files[0].text.match(/<Placemark>/g) || []).length, 4);
  assert.match(r.files[0].text, /<name>26 Demo Øst havre<\/name>/);
  assert.match(r.files[0].text, /<Data name="plots"><value>40<\/value>/);
  assert.equal(r.skipped.length, 7);
  const ring = r.files[0].text.match(/<coordinates>([^<]+)</)[1].split(' ');
  assert.equal(ring.length, 5);  // 4 corners, closed
  const hull = buildExport(p, p.layers, { mode: 'outlines', method: 'hull', epsg: 25832 });
  assert.match(hull.files[0].text, /<value>hull<\/value>/);
});

test('export geojson: any drawable layer, WGS 84', () => {
  const p = project();
  const r = buildExport(p, p.layers, { mode: 'geojson', epsg: 25832, stamp: false });
  assert.equal(r.files.length, 9);
  const ab = JSON.parse(r.files.find((f) => f.name.includes('barley_AB')).text);
  assert.equal(ab.features[0].geometry.type, 'LineString');
  const posts = JSON.parse(r.files.find((f) => f.name.includes('Sign posts')).text);
  assert.deepEqual(posts.features[0].properties, { TEXT: 'North barley', _label: '' });
  assert.ok(Math.abs(posts.features[0].geometry.coordinates[1] - 59.66) < 0.02);
  const poly = JSON.parse(r.files[0].text).features[0].geometry.coordinates[0];
  assert.deepEqual(poly[0], poly.at(-1));
  assert.match(exportPlan(p.layers, 'geojson'), /^9 GeoJSON files.*2 label or empty layers left out/);
});

test('export: unknown coordinate system stops with a plain message; names for plots', () => {
  const p = project();
  assert.throws(() => buildExport(p, p.layers, { mode: 'plots', epsg: null }), /coordinate system/);
  assert.deepEqual(nameColumns(p.layers), ['PLOT', 'ENTRY', 'AREA']);
  assert.equal(timeStamp(new Date(2026, 4, 6, 7, 8)), '20260506_0708');
});
