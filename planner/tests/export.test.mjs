import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrialExport, dbfNames, geojson, packExport, plotProperties, prjText, shapefile } from '../trial/export.js';
import { applyData, makeRecord, trialFromRecord } from '../trial/record.js';

const design = { pattern: { name: 'T', rows: 2, cols: 3, parcel_width: 2, parcel_length: 10, way_width: 1 }, rows_per_block: 1 };
const rec = makeRecord({ zone: 25832, position: [600000, 6614000], ground: false });
const data = { columns: ['Variety'], plots: { r1c1: { label: 'Odin', attrs: { Variety: 'Ødin' }, category: 'border' }, r2c3: { removed: true } } };
const t = trialFromRecord(design, rec, { data });
const now = new Date(2027, 4, 3, 9, 30, 0);
const text = (f) => new TextDecoder().decode(f.bytes);

test('every plot carries the same properties; places without a plot are left out', () => {
  const p = plotProperties(t.plots[0], 'f1', 'Oats');
  assert.deepEqual(p, { id: 'f1:r1c1', plot_id: 'r1c1', plot_number: 1, plot_row: 1, plot_col: 1, block: 1, category: 'border', label: 'Odin', trial: 'Oats', method: 'trial/1', area_m2: 20, Variety: 'Ødin' });
  const out = buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: ['geojson_utm', 'geojson_lonlat'], now });
  assert.deepEqual(out.files.map((f) => f.name), ['Oats_20270503_0930_plots_utm32.geojson', 'Oats_20270503_0930_plots_lonlat.geojson']);
  const utm = JSON.parse(text(out.files[0])), ll = JSON.parse(text(out.files[1]));
  assert.equal(utm.features.length, 5);
  assert.equal(utm.crs.properties.name, 'urn:ogc:def:crs:EPSG::25832');
  assert.deepEqual(utm.features[0].geometry.coordinates[0], [[600000, 6614010], [600002, 6614010], [600002, 6614000], [600000, 6614000], [600000, 6614010]]);
  assert.equal(ll.crs, undefined);
  const [lon, lat] = ll.features[0].geometry.coordinates[0][3];
  assert.ok(Math.abs(lon - 10.75) < 0.2 && Math.abs(lat - 59.65) < 0.2, `${lon}, ${lat}`);
  assert.equal(out.summary, '5 plots, each 2.00 by 10.00 m, none collapse');
});

test('inset trims on export only; the frame and the lines come along when asked', () => {
  const out = buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: ['geojson_utm'], inset: { left: 0.25, right: 0.25, top: 1, bottom: 1 }, frame: true, lines: true, now });
  assert.equal(out.summary, '5 plots, each 1.50 by 8.00 m, none collapse');
  assert.deepEqual(out.files.map((f) => f.name.split('0930_')[1]), ['plots_utm32.geojson', 'frame_utm32.geojson', 'lines_utm32.geojson']);
  assert.deepEqual(JSON.parse(text(out.files[0])).features[0].geometry.coordinates[0][0], [600000.25, 6614009]);
  assert.deepEqual(JSON.parse(text(out.files[1])).features[0].geometry.coordinates[0].slice(0, 3), [[600000, 6614000], [600006, 6614000], [600006, 6614021]]);
  assert.equal(JSON.parse(text(out.files[2])).features[0].geometry.type, 'LineString');
  assert.equal(t.plots[0].coords[0][0], 600000);
  assert.throws(() => buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: ['kml'], inset: { left: 1, right: 1 } }), /no plot would be left/);
  assert.throws(() => buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: [] }), /at least one/);
});

test('KML: placemarks named by label, data attached', () => {
  const out = buildTrialExport(t, { id: 'f1', name: 'Oats & rye' }, { formats: ['kml'], lines: true, now });
  const k = text(out.files[0]);
  assert.equal((k.match(/<Placemark>/g) || []).length, 5);
  assert.match(k, /<name>Odin<\/name>/);
  assert.match(k, /<Data name="plot_id"><value>r1c1<\/value>/);
  assert.match(k, /<name>Oats &amp; rye<\/name>/);
  assert.deepEqual(out.notes, ['Guidance lines are not written to KML.']);
});

test('shapefile: header, clockwise rings, short unique column names, UTF-8 text', () => {
  assert.deepEqual(dbfNames(['plot_number', 'plot_numbering', 'Sort å', 'id']), ['plot_numbe', 'plot_numb2', 'Sort_a', 'id']);
  const items = t.plots.filter((f) => !f.removed).map((f) => ({ kind: 'plot', coords: f.coords, properties: plotProperties(f, 'f1', 'Oats') }));
  const s = shapefile(items, 25832, now), shp = new DataView(s.shp.buffer), shx = new DataView(s.shx.buffer);
  assert.equal(shp.getInt32(0), 9994);
  assert.equal(shp.getInt32(24) * 2, s.shp.length);
  assert.equal(shp.getInt32(32, true), 5);
  assert.equal(shp.getFloat64(36, true), 600000);
  assert.equal((s.shx.length - 100) / 8, 5);
  assert.equal(shx.getInt32(100) * 2, 100);
  assert.equal(shp.getInt32(100), 1);
  assert.equal(shp.getInt32(100 + 8 + 4 + 32 + 4, true), 5, 'five points close the ring');
  const pts = Array.from({ length: 5 }, (_, i) => [shp.getFloat64(156 + i * 16, true), shp.getFloat64(164 + i * 16, true)]);
  let area = 0; for (let i = 0; i < 4; i++) area += pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1];
  assert.ok(area < 0, 'outer ring runs clockwise');
  const dbf = new DataView(s.dbf.buffer);
  assert.equal(dbf.getUint32(4, true), 5);
  assert.equal(s.dbf.length, dbf.getUint16(8, true) + dbf.getUint16(10, true) * 5 + 1);
  assert.match(new TextDecoder().decode(s.dbf), /Ødin/);
  assert.equal(new TextDecoder().decode(s.cpg), 'UTF-8');
  assert.match(prjText(25832), /^PROJCS\["ETRS_1989_UTM_Zone_32N".*"Central_Meridian",9\.0\]/);
  assert.match(prjText(32633), /WGS_1984_UTM_Zone_33N.*15\.0/);
});

test('one file downloads as it is; several as a zip', () => {
  const one = buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: ['kml'], now });
  assert.equal(packExport(one.files, 'Oats', now).name, 'Oats_20270503_0930.kml');
  const many = buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: ['shp', 'kml'], frame: true, now });
  assert.equal(many.files.length, 11);
  const z = packExport(many.files, 'Oats', now);
  assert.equal(z.name, 'Oats_20270503_0930.zip');
  assert.deepEqual([...z.bytes.slice(0, 4)], [0x50, 0x4b, 3, 4]);
});

test('the trial file for MiniGIS: live plots with their MiniGIS columns, lines with codes, design and record', () => {
  const out = buildTrialExport(t, { id: 'f1', name: 'Oats' }, { formats: ['mgis2x'], design, inset: { left: 0.5 }, now });
  assert.deepEqual(out.files.map((f) => f.name), ['Oats_20270503_0930.trial.json']);
  const j = JSON.parse(text(out.files[0]));
  assert.equal(j.schema, 'pheno-trial-file');
  assert.equal(j.version, 1);
  assert.equal(j.epsg, 25832);
  assert.equal(j.method, 'trial/1');
  assert.deepEqual(j.design, design);
  assert.equal(j.record.zone, 25832);
  assert.equal(j.plots.length, 5, 'the place without a plot is left out');
  assert.deepEqual(j.plots[0].coords, [[600000, 6614010], [600002, 6614010], [600002, 6614000], [600000, 6614000]], 'whole plot, no inset');
  assert.equal(j.plots[0].label, 'Odin');
  assert.equal(j.plots[0].attrs.Variety, 'Ødin');
  assert.equal(j.plots[0].attrs.ROW, 1);
  assert.ok(j.plot_columns.includes('ROW') && j.plot_columns.includes('Variety'));
  assert.deepEqual(j.points, [], 'points only come with a spray lane');
  assert.ok(j.lines.length > 0 && j.lines.every((l) => l.coords.length === 2 && typeof l.type === 'string'));
});
