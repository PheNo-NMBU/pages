import test from 'node:test';
import assert from 'node:assert/strict';
import { TRIMBLE_IDS, aggpsFiles, machinePasses, plainName, wintersteigerFiles } from '../trial/machines.js';
import { makeRecord, trialFromRecord } from '../trial/record.js';

const rec = makeRecord({ zone: 25832, position: [600000, 6614000], ground: false });
const now = new Date(2027, 4, 3, 9, 30, 0);
const base = { name: 'T', rows: 2, cols: 4, parcel_width: 1.5, parcel_length: 8, way_width: 2 };
const data = { columns: ['Variety'], plots: { r1c1: { label: 'Odin 1.2', attrs: { Variety: 'Odin' } }, r2c4: { removed: true } } };
const plain = trialFromRecord({ pattern: base }, rec, { data, now });
const machine = trialFromRecord({ pattern: { ...base, use_machine_pattern: true, machine_pattern: { name: 'Drill', working_width: 3, section_count: 2 } } }, rec, { now });
const text = (b) => new TextDecoder().decode(b);

/** A small reader of what writeShapefile wrote: {type, n, fields, rows} */
function readDbf(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset), n = dv.getUint32(4, true), head = dv.getUint16(8, true), len = dv.getUint16(10, true), fields = [];
  for (let o = 32; bytes[o] !== 0x0d; o += 32) fields.push({ name: text(bytes.slice(o, o + 11)).replace(/\0+$/, ''), type: String.fromCharCode(bytes[o + 11]), width: bytes[o + 16], decimals: bytes[o + 17] });
  const rows = [];
  for (let r = 0; r < n; r++) { let o = head + r * len + 1; rows.push(Object.fromEntries(fields.map((f) => { const v = text(bytes.slice(o, o + f.width)).trim(); o += f.width; return [f.name, v]; }))); }
  return { n, fields, rows };
}
const file = (out, end) => out.files.find((f) => f.name.endsWith(end));

test('WINTERSTEIGER: one shapefile in longitude and latitude with ROW, COL, NAME and the plot data', () => {
  const out = wintersteigerFiles([{ t: plain, name: 'Oats' }], now);
  assert.equal(out.zipName, 'WINTERSTEIGER_03_05_2027.zip');
  assert.deepEqual(out.files.map((f) => f.name), ['shp', 'shx', 'dbf', 'prj'].map((e) => `WINTERSTEIGER_03_05_2027.${e}`));
  assert.equal(out.plots, 7);
  const d = readDbf(file(out, '.dbf').bytes);
  assert.deepEqual(d.fields.map((f) => `${f.name}:${f.type}${f.width}`), ['ROW:N10', 'COL:N10', 'NAME:C100', 'Variety:C100']);
  assert.deepEqual(d.rows[0], { ROW: '1', COL: '1', NAME: 'Odin 1.2', Variety: 'Odin' });
  assert.deepEqual(d.rows[1], { ROW: '1', COL: '2', NAME: 'Parcel 2', Variety: '' });
  const shp = new DataView(file(out, '.shp').bytes.buffer);
  assert.equal(shp.getInt32(32, true), 5);
  assert.ok(Math.abs(shp.getFloat64(36, true) - 10.77) < 0.1 && Math.abs(shp.getFloat64(44, true) - 59.65) < 0.1, 'the box is in degrees');
  assert.match(text(file(out, '.prj').bytes), /^GEOGCS\["GCS_WGS_1984"/);
});

test('AgGPS: the folder, the .pos file, plots with alternating codes, lines with their codes', () => {
  const out = aggpsFiles(plain, { name: 'Åker 1.' }, { client: 'Müller', farm: '', boundary: true, swaths: true, firstPoint: true }, now);
  assert.equal(out.folder, 'AgGPS/Data/Mueller/Farm/Aaker 1');
  const names = out.files.map((f) => f.name.replace(`${out.folder}/`, ''));
  assert.match(names[0], /^10\.\d{5}E59\.\d{5}N\.pos$/);
  assert.equal(out.files[0].bytes.length, 0);
  assert.deepEqual(names.slice(1), ['Sowing/', ...['Boundary', 'AreaFeature', 'LineFeature', 'Swaths', 'PointFeature'].flatMap((n) => ['shp', 'shx', 'dbf'].map((e) => `${n}.${e}`)), 'AgGPS/Prescriptions/']);
  const area = readDbf(file(out, 'AreaFeature.dbf').bytes);
  assert.deepEqual(area.fields.map((f) => f.name), ['DATE', 'TIME', 'ID', 'NAME', 'AREA', 'VERSION', 'PERIMETER', 'SWATHSIN', 'DIST1', 'DIST2']);
  assert.deepEqual(area.rows.map((r) => r.ID), ['2100', '2110', '2100', '2110', '2100', '2110', '2100']);
  assert.equal(area.rows[0].NAME, 'Odin 12', 'no full stop in a name');
  assert.equal(area.rows[0].DATE, '03.05.2027');
  assert.equal(Number(area.rows[0].AREA), 12);
  const lines = readDbf(file(out, 'LineFeature.dbf').bytes);
  assert.equal(lines.n, plain.lines.length);
  assert.deepEqual([...new Set(lines.rows.map((r) => r.ID))].sort(), ['1101', '1102']);
  assert.deepEqual([...new Set(readDbf(file(out, 'Swaths.dbf').bytes).rows.map((r) => r.ID))], ['0']);
  const b = readDbf(file(out, 'Boundary.dbf').bytes).rows[0];
  assert.equal(Number(b.AREA), 0.01, 'hectares, two decimals');
  assert.equal(Number(b.PERIMETER), 2 * (6 + 18));
  const p = readDbf(file(out, 'PointFeature.dbf').bytes).rows[0];
  assert.equal(p.ID, String(TRIMBLE_IDS.point));
  assert.ok(Math.abs(Number(p.LATITUDE) - 59.65) < 0.1 && p.NAME === 'First parcel' && p.VISIBLE === '1');
  assert.equal(new DataView(file(out, 'PointFeature.shp').bytes.buffer).getInt32(32, true), 1);
});

test('AgGPS: plot outlines as lines; TMX-2050 machine passes', () => {
  const outlines = aggpsFiles(plain, { name: 'Oats' }, { outlines: true }, now);
  const rows = readDbf(file(outlines, 'LineFeature.dbf').bytes).rows;
  assert.equal(rows.filter((r) => r.ID === '1100' && r.NAME === 'Parcel').length, 7);
  assert.throws(() => aggpsFiles(plain, { name: 'Oats' }, { tmx: true }, now), /needs a machine/);

  const passes = machinePasses(machine);
  assert.equal(passes.areas.length, 4, 'two passes in each of two rows');
  assert.equal(passes.sections.length, 8);
  const a = passes.areas[0].coords;
  assert.ok(Math.abs(Math.hypot(a[1][0] - a[0][0], a[1][1] - a[0][1]) - 3) < 1e-9, 'an area is as wide as the machine');
  assert.ok(passes.sections.every((s) => s.length === 5), 'every section holds a plot');
  const tmx = aggpsFiles(machine, { name: 'Oats' }, { tmx: true }, now);
  assert.equal(readDbf(file(tmx, 'AreaFeature.dbf').bytes).n, 4);
  assert.equal(readDbf(file(tmx, 'LineFeature.dbf').bytes).rows.filter((r) => r.NAME === 'Parcel_TMX').length, 8);
});

test('folder names: letters a machine does not take are written out', () => {
  assert.equal(plainName('Østre Åker / felt', 'x'), 'Oestre Aaker _ felt');
  assert.equal(plainName('  ', 'Farm'), 'Farm');
});
