import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../featedit.js';

test('a tap selects one row; with Ctrl, Shift or "Select many" it adds or takes out', () => {
  assert.deepEqual(F.tapRows([], 4, false), [4]);
  assert.deepEqual(F.tapRows([1, 2, 3], 4, false), [4], 'a plain tap leaves only that row');
  assert.deepEqual(F.tapRows(new Set([3, 1]), 2, true), [1, 2, 3]);
  assert.deepEqual(F.tapRows([1, 2, 3], 2, true), [1, 3], 'a second tap takes it out');
});

test('shapes are moved in the map\'s system and brought back; the rest is untouched', () => {
  const feats = [{ coords: [[10, 20, 5], [11, 21, 6]], label: 'a', attrs: { k: '1' } }, { coords: [[0, 0]], label: 'b' }, { coords: [], label: 'empty' }];
  // the layer is in "half metres": the map's system is twice the layer's numbers
  const toMap = (c) => [c[0] * 2, c[1] * 2], fromMap = (c) => [c[0] / 2, c[1] / 2];
  const out = F.shiftFeatures(feats, [0, 2], toMap, fromMap, 4, -2);
  assert.deepEqual(out[0].coords, [[12, 19, 5], [13, 20, 6]], 'two map units east are one of the layer; the height stays');
  assert.equal(out[0].label, 'a');
  assert.deepEqual(out[0].attrs, { k: '1' });
  assert.equal(out[1], feats[1], 'a shape that is not selected is the same object');
  assert.equal(out[2], feats[2], 'a shape without points is left alone');
  assert.deepEqual(feats[0].coords, [[10, 20, 5], [11, 21, 6]], 'the old list is not changed');
  assert.equal(F.shiftFeatures(feats, [0], toMap, fromMap, 0, 0), feats, 'no move, no change');
  assert.equal(F.shiftFeatures(feats, [0], toMap, fromMap, NaN, 1), feats, 'a move that is not a number changes nothing');
});

test('the field outline follows its shape when rows leave the layer', () => {
  const o = { fieldId: 'f1', layer: 0, index: 5 };
  assert.equal(F.outlineAfterRemove(o, 'f2', 0, [5]), o, 'another layer');
  assert.equal(F.outlineAfterRemove(o, 'f1', 1, [5]), o, 'another layer of the same field');
  assert.equal(F.outlineAfterRemove(o, 'f1', 0, [2, 5]), null, 'the outline itself left');
  assert.deepEqual(F.outlineAfterRemove(o, 'f1', 0, [0, 3, 9]), { fieldId: 'f1', layer: 0, index: 3 });
  assert.equal(F.outlineAfterRemove(o, 'f1', 0, [7]), o);
  assert.equal(F.outlineAfterRemove(null, 'f1', 0, [1]), null);
});

test('what stops a layer from being changed', () => {
  assert.equal(F.editBlock({}), '');
  assert.equal(F.editBlock({ readOnly: true, trial: true, protectedName: 'x' }), 'view', 'a read-only view comes first');
  assert.equal(F.editBlock({ trial: true }), 'trial');
  assert.equal(F.editBlock({ master: true, protectedName: 'S' }), 'master');
  assert.equal(F.editBlock({ protectedName: 'Season 2026' }), 'protected');
});

test('the menu of the selected shapes: nothing that changes the layer in a read-only view', () => {
  const keys = (o) => F.menuOptions(o).filter((x) => x.key).map((x) => x.key);
  assert.deepEqual(keys({ count: 1, kind: 'lines', layerName: 'Drains' }), ['details', 'zoom', 'table', 'copy', 'drag', 'moveby', 'move', 'delete', 'clear', 'layer']);
  assert.deepEqual(keys({ count: 3, kind: 'plots', layerName: 'Field 1' }), ['zoom', 'table', 'copy', 'drag', 'moveby', 'move', 'delete', 'clear', 'layer'], 'details are for one shape');
  assert.deepEqual(keys({ count: 2, kind: 'lines', layerName: 'Drains', block: 'view' }), ['zoom', 'table', 'clear', 'layer']);
  assert.deepEqual(keys({ count: 1, kind: 'plots', layerName: 'Trial 1', block: 'trial' }), ['details', 'zoom', 'table', 'clear', 'layer'], 'a trial\'s plots come from its design');
  assert.ok(keys({ count: 1, kind: 'plots', layerName: 'Locked', block: 'protected' }).includes('delete'), 'a locked layer still lists it: the answer says how to unlock');
  const heads = (o) => F.menuOptions(o).filter((x) => x.head).map((x) => x.head);
  assert.ok(heads({ count: 1, kind: 'lines', layerName: 'D' }).includes('Change (asks first)'));
  assert.ok(heads({ count: 1, kind: 'lines', layerName: 'D', editing: true }).includes('Change (the layer is open for changes)'));
  assert.equal(F.menuOptions({ count: 1, kind: 'lines', layerName: 'Drains' }).at(-1).label, 'Drains…');
});

test('a read-only menu keeps what only looks, and no empty headings', () => {
  const got = F.lookingOnly([{ head: 'View' }, { key: 'zoom' }, { head: 'Shapes' }, { key: 'edit' }, { key: 'draw' }, { head: 'Export' }, { key: 'export' }, { head: 'Keep safe' }, { key: 'remove' }]);
  assert.deepEqual(got.map((o) => o.head || o.key), ['View', 'zoom', 'Export', 'export']);
});

test('words for counts and distances', () => {
  assert.equal(F.countText(1, 'plots'), '1 area');
  assert.equal(F.countText(3, 'ab'), '3 lines');
  assert.equal(F.countText(2, 'points'), '2 points');
  assert.equal(F.shapesText([{ label: 'x' }, { label: '107' }], [1], 'plots'), 'area 107');
  assert.equal(F.shapesText([{ label: '' }], [0], 'lines'), '1 line');
  assert.equal(F.shapesText([{ label: 'a' }, { label: 'b' }], new Set([0, 1]), 'plots'), '2 areas');
  assert.equal(F.moveText(3, 4), '5.00 m');
  assert.equal(F.moveText(300, 400), '500 m');
  assert.equal(F.moveText(1, 1, false), '', 'a map in degrees gives no metres');
});
