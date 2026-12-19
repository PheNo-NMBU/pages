import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../measure.js';

test('lengths, areas and directions as text', () => {
  assert.deepEqual([M.lengthText(8.254), M.lengthText(84.21), M.lengthText(1250.4)], ['8.25 m', '84.2 m', '1 250 m']);
  assert.deepEqual([M.areaText(6.5), M.areaText(612), M.areaText(25400)], ['6.5 m²', '612 m² (0.61 daa)', '25 400 m² (25.4 daa, 2.54 ha)']);
  assert.deepEqual([M.bearing([0, 0], [0, 5]), M.bearing([0, 0], [5, 0]), M.bearing([0, 0], [0, -5]), M.bearing([0, 0], [-5, 5])], [0, 90, 180, 315]);
  assert.deepEqual([0, 44, 90, 200, 359].map(M.compass), ['N', 'NE', 'E', 'S', 'N']);
});

test('what a row of points measures: length, the last piece, and the area inside', () => {
  const sq = [[0, 0], [30, 0], [30, 40]];
  assert.deepEqual(M.measure(sq), { points: 3, length: 70, around: 0, area: 0, last: { length: 40, bearing: 0 } });
  assert.deepEqual(M.measure(sq, true), { points: 3, length: 70, around: 120, area: 600, last: { length: 40, bearing: 0 } });
  assert.equal(M.measureLine([]), '');
  assert.equal(M.measureLine([[0, 0]]), '1 point.');
  assert.equal(M.measureLine([[0, 0], [30, 0]]), '30.0 m; direction 90° (E).');
  assert.equal(M.measureLine(sq), '70.0 m; last piece 40.0 m, direction 0° (N).');
  assert.equal(M.measureLine(sq, true), '600 m² (0.60 daa), 120.0 m around; last piece 40.0 m, direction 0° (N).');
});

test('typed coordinates: degrees or metres, in the ways people write them', () => {
  assert.deepEqual(M.parseCoordinates('59.6615, 10.7790'), { kind: 'degrees', lat: 59.6615, lon: 10.779 });
  assert.deepEqual(M.parseCoordinates('59,6615 10,7790'), { kind: 'degrees', lat: 59.6615, lon: 10.779 });
  assert.deepEqual(M.parseCoordinates('59.6615,10.7790'), { kind: 'degrees', lat: 59.6615, lon: 10.779 });
  assert.deepEqual(M.parseCoordinates('N 59.6615 E 10.7790'), { kind: 'degrees', lat: 59.6615, lon: 10.779 });
  assert.deepEqual(M.parseCoordinates('E 10.7790 N 59.6615'), { kind: 'degrees', lat: 59.6615, lon: 10.779 });
  assert.deepEqual(M.parseCoordinates('120.5 -33.1'), { kind: 'degrees', lat: -33.1, lon: 120.5 });
  assert.deepEqual(M.parseCoordinates('33.1 S 70.6 W'), { kind: 'degrees', lat: -33.1, lon: -70.6 });
  assert.deepEqual(M.parseCoordinates('600123 6612345'), { kind: 'metres', x: 600123, y: 6612345 });
  assert.deepEqual(M.parseCoordinates('6612345.5, 600123.25'), { kind: 'metres', x: 600123.25, y: 6612345.5 });
  assert.deepEqual(M.parseCoordinates('600123,6612345'), { kind: 'metres', x: 600123, y: 6612345 });
  for (const bad of ['', 'here', '59.66', '1 2 3', '500 6612345', '95 200']) assert.equal(M.parseCoordinates(bad), null, bad);
  assert.equal(M.degreesText(59.66150004, 10.779), '59.6615000, 10.7790000');
  assert.equal(M.metresText(600123.256, 6612345), '600123.26 E, 6612345.00 N');
});
