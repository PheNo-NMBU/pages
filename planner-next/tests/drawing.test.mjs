import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../drawing.js';

test('corners are cleaned and a shape says what it lacks', () => {
  assert.deepEqual(D.cleanCoords('plots', [[0, 0], [0, 0], [10, 0], [10, 5], [0, 0]]), [[0, 0], [10, 0], [10, 5]]);
  assert.deepEqual(D.cleanCoords('points', [[1, 2], [3, 4]]), [[1, 2]]);
  assert.deepEqual(D.cleanCoords('lines', [[1, 2], [NaN, 4], [3, 4]]), [[1, 2], [3, 4]]);
  assert.match(D.shapeProblem('plots', [[0, 0], [1, 1]]), /three corners/);
  assert.match(D.shapeProblem('plots', [[0, 0], [1, 1], [2, 2]]), /one line/);
  assert.match(D.shapeProblem('lines', [[0, 0], [0, 0]]), /two points/);
  assert.equal(D.shapeProblem('plots', [[0, 0], [10, 0], [10, 5]]), '');
  assert.equal(D.shapeProblem('points', [[0, 0]]), '');
});

test('what a shape measures', () => {
  assert.equal(D.measureText('plots', [[0, 0], [10, 0], [10, 5], [0, 5]]), '50.0 m², 30.0 m around');
  assert.equal(D.measureText('lines', [[0, 0], [300, 400]]), '500 m');
  assert.equal(D.measureText('points', [[0, 0]]), '');
});

test('layers a shape can go to: same kind, no trials, no AB lines, permanent groups first', () => {
  const ws = { groups: [{ id: 'g1', name: '2025', fields: ['a', 't'] }, { id: 'g2', name: 'Fixed', permanent: true, fields: ['b', 'c'] }], fields: {
    a: { id: 'a', name: 'North', epsg: 25832, layers: [{ name: 'Plots', kind: 'plots', count: 4, columns: [] }, { name: 'Tram', kind: 'lines', count: 2, columns: ['use'] }, { name: 'AB', kind: 'ab', count: 1, columns: [] }] },
    t: { id: 't', name: 'Trial', epsg: 25832, trial: {}, layers: [{ name: 'Plots', kind: 'plots', count: 9, columns: [] }] },
    b: { id: 'b', name: 'Drains', epsg: 25833, layers: [{ name: 'Drains', kind: 'lines', count: 110, columns: ['type'] }] },
    c: { id: 'c', name: 'Sensors', epsg: 25832, layers: [{ name: 'Sensors', kind: 'points', count: 3, columns: [] }] } } };
  const lines = D.drawTargets(ws, 'lines');
  assert.deepEqual(lines.map((t) => t.key), ['b|0', 'a|1']);
  assert.equal(lines[0].label, 'Drains'); assert.equal(lines[1].label, 'North: Tram'); assert.equal(lines[0].epsg, 25833); assert.equal(lines[0].permanent, true);
  assert.deepEqual(D.drawTargets(ws, 'plots').map((t) => t.key), ['a|0']);
  assert.deepEqual(D.drawTargets(ws, 'points').map((t) => t.key), ['c|0']);
});

test('a new shape and its name', () => {
  const f = D.newFeature('plots', [[0, 0], [10, 0], [10, 5], [0, 0]], ' Barn ', { use: ' store ', empty: ' ' });
  assert.deepEqual(f, { coords: [[0, 0], [10, 0], [10, 5]], label: 'Barn', attrs: { use: 'store' } });
  assert.equal(D.nextLabel('lines', []), 'Line 1');
  assert.equal(D.nextLabel('points', [{ label: 'Point 2' }]), 'Point 3');
  assert.equal(D.nextLabel('plots', [{ label: 'x' }, { label: 'Area 3' }]), 'Area 4');
});

test('looking around keeps the layer open for adding; other work ends it', () => {
  for (const act of ['g-zoom', 'f-toggle', 'bg', 'g-expand', 'search', 'g-style', 'f-menu', 'i-opacity', 'something-new']) assert.equal(D.keepsEditing(act), true, act);
  for (const act of ['new-trial', 'new-guide', 'export', 'import', 'bulk', 'remove', 'zone', 'table-other']) assert.equal(D.keepsEditing(act), false, act);
});
