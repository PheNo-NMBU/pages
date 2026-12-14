import test from 'node:test';
import assert from 'node:assert/strict';
import { epsgOfPrj, gatherLayerFiles, ImportError, parseShapefile } from '../importers.js';
import { writeShapefile } from '../trial/export.js';
import { makeZip } from '../../mgis2x/zip.js';

const PRJ = 'PROJCS["ETRS_1989_UTM_Zone_32N",GEOGCS["GCS_ETRS_1989",DATUM["D_ETRS_1989",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]],PROJECTION["Transverse_Mercator"],PARAMETER["Central_Meridian",9.0],UNIT["Meter",1.0]]';
const square = (x, y) => [[x, y], [x + 2, y], [x + 2, y + 8], [x, y + 8]];
const fields = [{ name: 'name', type: 'C', width: 8 }, { name: 'ENTRY', type: 'N', width: 4 }];

test('the coordinate system of a .prj file', () => {
  assert.equal(epsgOfPrj(PRJ), 25832);
  assert.equal(epsgOfPrj('PROJCS["WGS 84 / UTM zone 33N",GEOGCS["WGS 84"],AUTHORITY["EPSG","32633"]]'), 32633);
  assert.equal(epsgOfPrj('PROJCS["WGS_1984_UTM_Zone_32N",GEOGCS["GCS_WGS_1984"]]'), 32632);
  assert.equal(epsgOfPrj('GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984"]]'), 4326);
  assert.equal(epsgOfPrj('PROJCS["NTM zone 10"]'), null);
  assert.equal(epsgOfPrj(''), null);
});

test('a shapefile of plots comes in with its table and system', () => {
  const s = writeShapefile('polygon', [square(600000, 6600000), square(600003, 6600000)], fields, [['P1', 7], ['P2', 9]]);
  const r = parseShapefile({ shp: s.shp, dbf: s.dbf, prj: PRJ }, 'Plots');
  assert.equal(r.epsg, 25832);
  assert.equal(r.layers.length, 1);
  const l = r.layers[0];
  assert.deepEqual([l.name, l.kind, l.features.length], ['Plots', 'plots', 2]);
  assert.deepEqual(l.columns, ['name', 'ENTRY']);
  assert.equal(l.features[1].label, 'P2');
  assert.equal(l.features[1].attrs.ENTRY, '9');
  assert.equal(l.features[0].coords.length, 4);
  assert.deepEqual(new Set(l.features[0].coords.map((c) => c.join())), new Set(square(600000, 6600000).map((c) => c.join())));
});

test('without a .prj, longitude and latitude are recognised and metres are asked', () => {
  const ll = writeShapefile('line', [[[10.7, 59.6], [10.8, 59.7]]], [fields[0]], [['AB']]);
  const a = parseShapefile({ shp: ll.shp, dbf: ll.dbf }, 'L');
  assert.equal(a.epsg, 4326);
  assert.equal(a.layers[0].kind, 'lines');
  const m = writeShapefile('point', [[[600000, 6600000]]], [fields[0]], [['S1']]);
  const b = parseShapefile({ shp: m.shp }, 'S');
  assert.equal(b.epsg, null);
  assert.deepEqual([b.layers[0].kind, b.layers[0].features[0].coords], ['points', [[600000, 6600000]]]);
  assert.throws(() => parseShapefile({ shp: new Uint8Array(10) }), ImportError);
});

test('picked files are sorted into layers: loose parts, zips, and a zip of several', async () => {
  const s = writeShapefile('polygon', [square(0, 0)], fields, [['P1', 1]]);
  const enc = new TextEncoder();
  const loose = await gatherLayerFiles([{ name: 'Plots.dbf', bytes: s.dbf }, { name: 'Plots.shp', bytes: s.shp }, { name: 'Plots.prj', bytes: enc.encode(PRJ) }, { name: 'a.geojson', bytes: enc.encode('{}') }]);
  assert.deepEqual(loose.map((f) => [f.name, f.ext]), [['a.geojson', 'geojson'], ['Plots.shp', 'shp']]);
  assert.equal(loose[1].set.prj, PRJ);
  const zip = makeZip([{ name: 'one/Plots.shp', bytes: s.shp }, { name: 'one/Plots.dbf', bytes: s.dbf }, { name: 'two/Plots.shp', bytes: s.shp }, { name: 'doc.kml', bytes: enc.encode('<kml/>') }, { name: 'readme.txt', bytes: enc.encode('x') }]);
  const z = await gatherLayerFiles([{ name: 'pack.zip', bytes: zip }]);
  assert.deepEqual(z.map((f) => f.ext).sort(), ['kml', 'shp', 'shp']);
  assert.equal(z.filter((f) => f.set?.dbf).length, 1);
  const kmz = await gatherLayerFiles([{ name: 'My map.kmz', bytes: makeZip([{ name: 'doc.kml', bytes: enc.encode('<kml/>') }]) }]);
  assert.deepEqual(kmz.map((f) => f.name), ['My map.kml']);
  await assert.rejects(gatherLayerFiles([{ name: 'Plots.dbf', bytes: s.dbf }]), /\.shp file is missing/);
  await assert.rejects(gatherLayerFiles([{ name: 'x.zip', bytes: makeZip([{ name: 'readme.txt', bytes: enc.encode('x') }]) }]), /nothing in it/);
});
