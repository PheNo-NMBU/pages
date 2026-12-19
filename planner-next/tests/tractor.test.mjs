import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import { makeRecord, trialFromRecord } from '../trial/record.js';
import { aggpsFiles } from '../trial/machines.js';
import { makeZip } from '../../mgis2x/zip.js';
import { addTractorLines, readDbf, readShp, readZip, tractorLines, zoneOf, TractorError } from '../tractor.js';

const design = { pattern: { name: 'T', rows: 2, cols: 3, parcel_width: 2, parcel_length: 10, way_width: 1 }, rows_per_block: 1 };
const t = trialFromRecord(design, makeRecord({ zone: 25832, position: [600000, 6614000], angle: 20, ground: false }));
const now = new Date(2027, 4, 3, 9, 30, 0);
const pack = aggpsFiles(t, { name: 'Oats' }, { client: 'C', farm: 'F', swaths: true }, now);

test('the lines this app writes for a Trimble display come back as guide lines at the same place', async () => {
  const files = await readZip(makeZip(pack.files, now));
  assert.ok(files.some((f) => f.name === 'AgGPS/Data/C/F/Oats/Swaths.shp') && files.every((f) => !f.name.endsWith('/')));
  const groups = tractorLines(files);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].group, 'Oats');
  const swaths = groups[0].lines.filter((l) => l.kind === 'swaths');
  assert.equal(swaths.length, t.lines.length);
  const out = addTractorLines(M.emptyWorkspace(), [{ group: 'Oats', lines: swaths }]);
  assert.equal(out.zone, 25832);
  assert.equal(out.added, t.lines.length);
  assert.equal(out.curved, 0);
  assert.deepEqual(out.groups, ['Tractor: Oats']);
  out.ws.guides.forEach((g, i) => {
    assert.equal(g.group, 'Tractor: Oats');
    for (const [p, q] of [[g.a, t.lines[i].coords[0]], [g.b, t.lines[i].coords[1]]]) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01, `line ${i}: ${p} vs ${q}`);
  });
  assert.equal(out.ws.guides[0].name, t.lines[0].attrs.NAME);
});

test('loose files, curved lines, tables and refusals', () => {
  const shp = pack.files.find((f) => f.name.endsWith('Swaths.shp')), dbf = pack.files.find((f) => f.name.endsWith('Swaths.dbf'));
  assert.equal(readShp(shp.bytes).type, 'line');
  assert.ok(readDbf(dbf.bytes).fields.includes('NAME'));
  const loose = tractorLines([{ name: 'Swaths.shp', bytes: shp.bytes }]);
  assert.equal(loose[0].group, '');
  assert.match(loose[0].lines[0].name, /^AB line 1$/);
  assert.deepEqual(addTractorLines(M.emptyWorkspace(), loose, 'stick').groups, ['Tractor: stick']);
  const bent = [{ group: 'B', lines: [{ name: 'Curve', kind: 'swaths', coords: [[10.75, 59.66], [10.7505, 59.6603], [10.751, 59.66]] }] }];
  const out = addTractorLines({ ...M.emptyWorkspace(), zone: 25832 }, bent);
  assert.equal(out.curved, 1);
  assert.equal(tractorLines([{ name: 'AgGPS/Data/C/F/Oats/AreaFeature.shp', bytes: pack.files.find((f) => f.name.endsWith('AreaFeature.shp')).bytes }]).length, 0);
  assert.throws(() => addTractorLines(M.emptyWorkspace(), []), TractorError);
  assert.throws(() => readShp(new Uint8Array(120)), /not a shapefile/);
  assert.deepEqual([zoneOf(10.75, 59.66), zoneOf(-93, 45), zoneOf(151, -33)], [25832, 32615, 32756]);
});
