import test from 'node:test';
import assert from 'node:assert/strict';
import { farmOfField, farmOfFields, middleOf, normalizeFarms } from '../farms.js';

const square = (x, y, s) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const ws = { farms: [{ id: 'a', name: 'North farm', boundary: 'bn' }, { id: 'b', name: 'South farm', boundary: 'bs' }, { name: 'north farm' }, { name: '' }],
  fields: { bn: { epsg: 1 }, bs: { epsg: 1 }, f1: { epsg: 1 }, f2: { epsg: 1 }, f3: { epsg: 1 } } };
const shapes = { bn: [{ features: [{ coords: square(0, 100, 100) }] }], bs: [{ features: [{ coords: square(0, 0, 100) }] }],
  f1: [{ features: [{ coords: square(10, 150, 10) }] }], f2: [{ features: [{ coords: square(10, 10, 10) }] }], f3: [{ features: [{ coords: square(500, 500, 10) }] }] };

test('farms: cleaned list, and the farm a field lies in', () => {
  assert.deepEqual(normalizeFarms(ws.farms).map((f) => f.name), ['North farm', 'South farm']);
  assert.deepEqual(middleOf(shapes.f1), [15, 155]);
  assert.equal(farmOfField(ws, shapes, 'f1').name, 'North farm');
  assert.equal(farmOfField(ws, shapes, 'f2').name, 'South farm');
  assert.equal(farmOfField(ws, shapes, 'f3'), null);
  assert.equal(farmOfFields(ws, shapes, ['f1'], () => (p) => p), 'North farm');
  assert.equal(farmOfFields(ws, shapes, ['f1', 'f2'], () => (p) => p), null);
});
