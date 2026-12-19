import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../attrs.js';

const feats = [{ coords: [[0, 0], [1, 1]], label: 'L1', attrs: { kind: 'edge', n: '1' } }, { coords: [[0, 0], [2, 2]], label: 'L2', attrs: { kind: 'tram' } }, { coords: [[0, 0], [3, 3]], label: '', attrs: { extra: 'x' } }];

test('columns, cells and the filter', () => {
  assert.deepEqual(A.columnsOf(['kind'], feats), ['kind', 'n', 'extra']);
  assert.equal(A.cellText(feats[0], A.LABEL), 'L1');
  assert.equal(A.cellText(feats[2], 'kind'), '');
  const set = A.setCells(feats, [1, 2], 'kind', 'edge');
  assert.deepEqual(set.map((f) => f.attrs.kind), ['edge', 'edge', 'edge']);
  assert.equal(feats[1].attrs.kind, 'tram', 'the old list is not changed');
  assert.equal('n' in A.setCells(feats, [0], 'n', '')[0].attrs, false, 'an empty value takes the key away');
  assert.equal(A.setCells(feats, [2], A.LABEL, 'L3')[2].label, 'L3');
  assert.deepEqual(A.filterRows(feats, ['kind', 'n', 'extra'], 'EDGE'), [0]);
  assert.deepEqual(A.filterRows(feats, ['kind'], 'l'), [0, 1], 'the label is searched too');
  assert.deepEqual(A.filterRows(feats, ['kind'], ''), [0, 1, 2]);
  assert.deepEqual(A.valuesOf(set, 'kind'), [{ value: 'edge', count: 3 }]);
  assert.deepEqual(A.valuesOf(feats, 'kind'), [{ value: '', count: 1 }, { value: 'edge', count: 1 }, { value: 'tram', count: 1 }]);
});

test('columns are added, renamed and removed', () => {
  assert.deepEqual(A.addColumn(['kind'], ' category '), ['kind', 'category']);
  assert.throws(() => A.addColumn(['kind'], 'Kind'), /already a column/);
  assert.throws(() => A.addColumn([], ' '), /needs a name/);
  assert.throws(() => A.addColumn([], 'label'), /always there/);
  const r = A.renameColumn(['kind', 'n'], feats, 'kind', 'type');
  assert.deepEqual(r.columns, ['type', 'n']);
  assert.deepEqual(Object.keys(r.features[0].attrs), ['type', 'n'], 'the order of the keys stays');
  assert.throws(() => A.renameColumn(['kind', 'n'], feats, 'kind', 'n'), /already a column/);
  const d = A.removeColumn(['kind', 'n'], feats, 'kind');
  assert.deepEqual([d.columns, d.features.map((f) => 'kind' in f.attrs)], [['n'], [false, false, false]]);
});

test('rows go to another layer, or are copied there', () => {
  const m = A.moveRows(feats, [{ coords: [[9, 9], [8, 8]], label: 'old', attrs: {} }], [0, 2]);
  assert.deepEqual([m.from.map((f) => f.label), m.to.map((f) => f.label), m.moved], [['L2'], ['old', 'L1', ''], 2]);
  const c = A.moveRows(feats, [], [1], true);
  assert.equal(c.from.length, 3);
  c.to[0].attrs.kind = 'changed';
  assert.equal(feats[1].attrs.kind, 'tram', 'a copy is its own shape');
});
