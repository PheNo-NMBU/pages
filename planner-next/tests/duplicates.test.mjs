import test from 'node:test';
import assert from 'node:assert/strict';
import * as U from '../duplicates.js';
import * as B from '../backup.js';
import { emptyWorkspace, addGroup } from '../model.js';

const sq = (x, y) => [[x, y], [x + 2, y], [x + 2, y + 8], [x, y + 8]];
const plots = (x) => [{ features: [{ coords: sq(x, 0), label: 'a', attrs: {} }, { coords: sq(x + 3, 0), label: 'b', attrs: {} }] }];
const meta = [{ name: 'Plots', kind: 'plots', count: 2, columns: [] }];
const field = (id, name) => ({ id, name, epsg: 25832, visible: true, layers: meta });

test('the signature of shapes ignores names, order, ring start and line direction', () => {
  const a = U.shapeSignature(25832, plots(100), meta);
  const turned = [{ features: [{ coords: [...sq(103, 0).slice(2), ...sq(103, 0).slice(0, 2)], label: 'zz' }, { coords: sq(100, 0), label: '' }] }];
  assert.equal(U.shapeSignature(25832, turned, meta), a);
  assert.notEqual(U.shapeSignature(25832, plots(100.5), meta), a);
  assert.notEqual(U.shapeSignature(25833, plots(100), meta), a);
  assert.equal(U.shapeSignature(25832, plots(100.001), meta), a, 'a millimetre is no difference');
  const line = (c) => U.shapeSignature(25832, [{ features: [{ coords: c }] }], [{ kind: 'lines' }]);
  assert.equal(line([[0, 0], [5, 5], [9, 0]]), line([[9, 0], [5, 5], [0, 0]]));
  assert.equal(line([[0, 0], [5, 5]]), U.shapeSignature(25832, [{ features: [{ coords: [[0, 0], [5, 5]] }] }], [{ kind: 'ab' }]));
  assert.equal(U.shapeSignature(25832, [{ features: [] }], meta), '');
});

test('doubles are found: same shapes under other names, and one name twice in a season', () => {
  const ws = { groups: [{ id: 'g1', name: '2025', fields: ['a', 'b', 'c'] }, { id: 'g2', name: '2026', fields: ['d', 'e'] }],
    fields: { a: field('a', 'North'), b: field('b', 'north '), c: field('c', 'South'), d: field('d', 'North copy'), e: field('e', 'East') } };
  const shapes = { a: plots(100), b: plots(300), c: plots(500), d: plots(100), e: plots(700) };
  const sets = U.findDuplicates(ws, shapes);
  assert.equal(sets.length, 2);
  const same = sets.find((s) => s.kind === 'same'), name = sets.find((s) => s.kind === 'name');
  assert.deepEqual(same.fields.map((f) => f.id), ['a', 'd']); assert.equal(same.sameName, false); assert.equal(same.sameGroup, false);
  assert.deepEqual(name.fields.map((f) => f.id), ['a', 'b']);
  assert.deepEqual(U.extras(same).drop.map((f) => f.id), ['d']);
  // the same name and the same shapes is one set, not two
  const two = U.findDuplicates({ groups: [{ id: 'g', name: 'S', fields: ['a', 'b'] }], fields: { a: field('a', 'N'), b: field('b', 'N') } }, { a: plots(1), b: plots(1) });
  assert.equal(two.length, 1); assert.equal(two[0].kind, 'same'); assert.equal(two[0].sameName, true);
});

test('layers about to be added that are here already: only an exact match counts', () => {
  const ws = { groups: [{ id: 'g1', name: '2025', fields: ['a'] }], fields: { a: field('a', 'North') } };
  const moved = plots(100).map((l) => ({ ...l, features: l.features.map((f, i) => (i ? f : { ...f, coords: f.coords.map((p) => [p[0] + 0.001, p[1]]) })) }));
  const relabelled = plots(100).map((l) => ({ ...l, features: l.features.map((f, i) => (i ? f : { ...f, label: 'other' })) }));
  const valued = plots(100).map((l) => ({ ...l, features: l.features.map((f, i) => (i ? f : { ...f, attrs: { ...f.attrs, TRT: '2' } })) }));
  const items = [{ field: field('x', 'North'), shapes: plots(100) }, { field: field('y', 'Anything'), shapes: plots(100) }, { field: field('z', 'North'), shapes: moved },
    { field: field('w', 'North'), shapes: relabelled }, { field: field('v', 'North'), shapes: valued }, { field: field('u', 'New'), shapes: plots(900) }];
  const hit = U.alreadyHere(ws, { a: plots(100) }, items);
  assert.deepEqual(hit, [{ index: 0, name: 'North', twin: { id: 'a', name: 'North', group: '2025' } }]);
});

test('a backup carries the workspace, the image list and the settings, and reads back', () => {
  let ws = addGroup(emptyWorkspace(), '2025', 'g1');
  ws = { ...ws, zone: 25832, groups: [{ ...ws.groups[0], fields: ['a'] }], fields: { a: field('a', 'North') } };
  const images = [{ id: 'i2', name: 'b.tif', size: 20, order: 1, opacity: 60, visible: false, geo: { epsg: 25832 }, handle: {}, width: 10, height: 5 }, { id: 'i1', name: 'b.tif', size: 10, order: 0 }];
  const text = B.serializeBackup(ws, { a: plots(100) }, images, { theme: 'dark' }, '0.29.0', new Date('2026-12-15T10:00:00Z'));
  assert.ok(!text.includes('handle'));
  const back = B.parseBackup(text);
  assert.equal(back.plain, false); assert.equal(back.workspace.groups[0].name, '2025'); assert.deepEqual(back.shapes.a, plots(100));
  assert.deepEqual(back.images.map((r) => [r.name, r.size, r.file, r.opacity, r.visible, r.order]), [['b.tif', 10, 'images/b.tif', 100, true, 0], ['b.tif', 20, 'images/b (2).tif', 60, false, 1]]);
  assert.deepEqual(back.prefs, { theme: 'dark' });
  assert.throws(() => B.parseBackup('{"x":1}'), /not a workspace file/);
  assert.throws(() => B.parseBackup('nope'), /not a backup/);
  const m = B.matchImages(back.images, [{ name: 'B (2).tif', size: 20 }, { name: 'other.tif', size: 10 }]);
  assert.deepEqual(m.found.map((x) => x.saved.size), [20]); assert.deepEqual(m.missing.map((x) => x.size), [10]);
});

test('doubles only in the chosen seasons, and a set compared shape by shape', () => {
  const ws = { groups: [{ id: 'g1', name: '2025', fields: ['a'] }, { id: 'g2', name: '2026', fields: ['d'] }, { id: 'g3', name: '2027', fields: ['e'] }],
    fields: { a: field('a', 'North'), d: { ...field('d', 'North copy'), source: 'copy.shp' }, e: field('e', 'Again') } };
  const shapes = { a: plots(100), d: [{ features: [{ coords: sq(103, 0), label: 'b', attrs: { TRT: '2' } }, { coords: [...sq(100, 0)].reverse(), label: 'A', attrs: {} }] }], e: plots(100) };
  assert.equal(U.findDuplicates(ws, shapes)[0].fields.length, 3);
  const two = U.findDuplicates(ws, shapes, { groups: new Set(['g1', 'g2']) });
  assert.deepEqual(two[0].fields.map((f) => f.id), ['a', 'd']);
  assert.equal(U.findDuplicates(ws, shapes, { groups: new Set(['g1']) }).length, 0);
  const c = U.compareLayers(ws, shapes, ['a', 'd']);
  const row = (k) => c.rows.find((r) => r.key === k);
  assert.equal(row('name').differ, true); assert.equal(row('season').differ, true);
  assert.equal(row('shapes').differ, false); assert.equal(row('epsg').differ, false);
  assert.deepEqual(c.differing, { labels: 1, values: 1, missing: 0 });
  assert.equal(c.shapes.length, 2);
  assert.ok(U.RULES.same && U.RULES.name && U.RULES.differ.includes('labels'));
});

test('a set at a glance: season and file may differ, anything else is called out', () => {
  const ws = { groups: [{ id: 'g1', name: '2025', fields: ['a', 'c'] }, { id: 'g2', name: '2026', fields: ['b', 'd'] }],
    fields: { a: { ...field('a', 'North'), source: 'a.shp' }, b: { ...field('b', 'North'), source: 'b.mgis2x' }, c: field('c', 'South'), d: field('d', 'North 2') } };
  const relabelled = plots(100).map((l) => ({ ...l, features: l.features.map((f, i) => (i ? f : { ...f, label: 'other' })) }));
  const shapes = { a: plots(100), b: plots(100), c: plots(500), d: relabelled };
  const clean = U.setSummary(ws, shapes, ['a', 'b']);
  assert.equal(clean.clean, true); assert.deepEqual(clean.unexpected, []);
  const kind = (s, k) => s.facets.find((f) => f.key === k)?.kind;
  assert.equal(kind(clean, 'shapes'), 'same'); assert.equal(kind(clean, 'name'), 'same'); assert.equal(kind(clean, 'labels'), 'same');
  assert.equal(kind(clean, 'season'), 'expected'); assert.equal(kind(clean, 'source'), 'expected');
  assert.equal(kind(clean, 'colour'), undefined, 'the same colour is not worth a chip');
  const odd = U.setSummary(ws, shapes, ['a', 'd']);
  assert.equal(odd.clean, false); assert.deepEqual(odd.unexpected, ['name', 'labels']);
  assert.equal(odd.facets.find((f) => f.key === 'labels').text, '1 label differs');
  const other = U.setSummary(ws, shapes, ['a', 'c']);
  assert.deepEqual(other.unexpected, ['shapes', 'name']);
});

test('sets that are the same in the same points are grouped, those with only season and file first', () => {
  const ws = { groups: [{ id: 'g1', name: '2025', fields: ['a', 'c', 'e'] }, { id: 'g2', name: '2026', fields: ['b', 'd', 'f'] }],
    fields: { a: field('a', 'North'), b: field('b', 'North'), c: field('c', 'South'), d: field('d', 'South'), e: field('e', 'East'), f: field('f', 'East 2') } };
  const relabel = (x, n) => plots(x).map((l) => ({ ...l, features: l.features.map((f, i) => (i < n ? { ...f, label: 'other' } : f)) }));
  const shapes = { a: plots(100), b: relabel(100, 1), c: plots(300), d: relabel(300, 2), e: plots(500), f: plots(500) };
  const items = U.findDuplicates(ws, shapes).map((set) => ({ set, summary: U.setSummary(ws, shapes, set.fields.map((x) => x.id)) }));
  const groups = U.groupSets(items);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0].items.map((x) => x.set.fields[0].id), ['a', 'c'], '1 and 2 labels that differ are one group');
  assert.equal(groups[0].facets.find((f) => f.key === 'labels').text, 'Labels differ');
  assert.equal(groups[0].clean, false);
  assert.deepEqual(groups[1].items.map((x) => x.set.fields[0].id), ['e']);
  const clean = U.groupSets([...items, { set: items[0].set, summary: U.setSummary(ws, { ...shapes, b: plots(100) }, ['a', 'b']) }]);
  assert.equal(clean[0].clean, true);
});
