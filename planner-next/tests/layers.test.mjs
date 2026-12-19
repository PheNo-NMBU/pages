import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import * as L from '../layers.js';

const field = (id, name, extra = {}) => ({ id, name, visible: true, epsg: 25832, layers: [], ...extra });
let ws = M.addGroup(M.addGroup({ ...M.emptyWorkspace(), zone: 25832 }, 'Season 2026', 'g1'), 'Permanent', 'g2');
ws = M.addFields(ws, 'g1', [field('a', '26 North barley'), field('b', '26 North barley_AB', { category: 'tractor' }), field('c', 'Lindmark outline', { category: 'boundary' })]);
ws = M.addFields(ws, 'g2', [field('d', 'Soil probes', { category: 'sensors_permanent' })]);

test('categories: built-in and own, colour by category, counts', () => {
  assert.equal(L.categoryOf(ws, ws.fields.a).id, 'plots');
  assert.equal(L.fieldColor(ws, ws.fields.a), null, 'plots take the season colour');
  assert.equal(L.fieldColor(ws, ws.fields.b), '#6a4ce2');
  let w = L.addCategory(ws, ' Weather stations ', '#00b894', 'c1');
  assert.throws(() => L.addCategory(w, 'weather stations', '#00b894'), /already a category/);
  assert.throws(() => L.addCategory(w, 'X', 'green'), /colour/);
  assert.throws(() => L.addCategory(w, ' ', '#00b894'), /name/);
  w = L.setFieldCategory(w, ['a', 'd'], 'c1');
  assert.equal(L.fieldColor(w, w.fields.a), '#00b894');
  assert.deepEqual(L.categoryCounts(w).map((x) => [x.category.id, x.count]), [['boundary', 1], ['tractor', 1], ['c1', 2]]);
  w = L.changeCategory(w, 'c1', { name: 'Stations', color: '#ec4647' });
  assert.deepEqual(L.categoryOf(w, w.fields.d), { id: 'c1', name: 'Stations', color: '#ec4647' });
  w = L.removeCategory(w, 'c1');
  assert.equal('category' in w.fields.a, false, 'back to plots');
  assert.equal(L.removeCategory(w, 'boundary'), w, 'a built-in category stays');
  assert.equal(L.setFieldCategory(ws, ['a'], 'nope'), ws);
  assert.equal(L.setFieldsVisible(ws, ['a', 'c'], false).fields.c.visible, false);
});

test('search: words in the name, the layer names or the category, not the season; minus leaves out; categories narrow', () => {
  assert.deepEqual(L.findFields(ws, '26').ids, ['a', 'b'], 'the year finds the layers named with it, not the whole season');
  assert.deepEqual(L.findFields(ws, 'season').ids, []);
  assert.deepEqual(L.findFields(ws, 'north').ids, ['a', 'b']);
  assert.deepEqual(L.findFields(ws, 'north -_ab').ids, ['a']);
  assert.deepEqual(L.findFields(ws, 'tractor').ids, ['b']);
  assert.deepEqual(L.findFields(ws, 'permanent').ids, ['d']);
  assert.deepEqual(L.findFields(ws, '', ['boundary', 'tractor']).ids, ['b', 'c']);
  assert.deepEqual(L.findFields(ws, 'north', ['tractor']).byGroup.get('g1'), ['b']);
  assert.equal(L.findFields(ws, '  ').active, false);
  assert.equal(L.findFields(ws, '', ['plots']).active, true);
  assert.equal(L.findFields(ws, '').ids.length, 4);
});

test('a name follows the season it goes to', () => {
  assert.equal(L.suggestName('Oats 2026', 'Season 2026', 'Season 2027'), 'Oats 2027');
  assert.equal(L.suggestName('26 North barley', 'Season 2026', 'Season 2027'), '27 North barley');
  assert.equal(L.suggestName('North barley', 'Season 2026', 'Season 2027'), 'North barley 2027');
  assert.equal(L.suggestName('Plot 26.5 m', 'Season 2026', 'Season 2027'), 'Plot 26.5 m 2027', 'a measure is not a year');
  assert.equal(L.suggestName('Oats 2027', 'Season 2026', 'Season 2027'), 'Oats 2027');
  assert.equal(L.suggestName('Oats 2024', 'Trials', 'Season 2027'), 'Oats 2027');
  assert.equal(L.suggestName('Oats 2026', 'Season 2026', 'Permanent'), 'Oats 2026', 'no year in the target: no change');
  assert.equal(L.suggestName('Oats 2026', 'Season 2026', 'Season 2026 copy'), 'Oats 2026');
});

test('names: many at once, and through a CSV', () => {
  assert.equal(L.renamed('26 North barley', { find: '26', replace: '27', suffix: '_ML' }), '27 North barley_ML');
  assert.equal(L.renamed('27 Oats', { prefix: '27 ' }), '27 Oats', 'a prefix is not put on twice');
  assert.equal(L.renamed('x', { find: 'x' }), 'x', 'never an empty name');
  const csv = L.namesCsv(ws, 'g1');
  assert.ok(csv.startsWith('﻿id,season,name,new_name,category\r\na,Season 2026,26 North barley,,Plots\r\n'), csv);
  assert.equal(csv.trim().split('\r\n').length, 4);
  const filled = csv.replace('26 North barley,,', '26 North barley,"27 North, barley",').replace('Lindmark outline,,', 'Lindmark outline,Outline,');
  const out = L.namesFromCsv(ws, filled);
  assert.deepEqual(out, { changes: [{ id: 'a', from: '26 North barley', to: '27 North, barley' }, { id: 'c', from: 'Lindmark outline', to: 'Outline' }], missed: [] });
  // a spreadsheet may save with semicolons and without the id column: the name finds the layer
  const byName = L.namesFromCsv(ws, 'name;new_name\r\nSoil probes;Probes\r\nNobody;X\r\n26 North barley;\r\n');
  assert.deepEqual(byName, { changes: [{ id: 'd', from: 'Soil probes', to: 'Probes' }], missed: ['Nobody'] });
  assert.throws(() => L.namesFromCsv(ws, 'a,b\r\n1,2'), /new_name/);
});

test('names: find with case, whole words and patterns; cut, letters, spaces', () => {
  assert.equal(L.renamed('North barley', { find: 'NORTH', replace: 'South' }), 'South barley', 'case does not count unless asked');
  assert.equal(L.renamed('North barley', { find: 'NORTH', replace: 'South', matchCase: true }), 'North barley');
  assert.equal(L.renamed('Oat oats', { find: 'oat', replace: 'Wheat', wholeWord: true }), 'Wheat oats');
  assert.equal(L.renamed('Price $1 (a)', { find: '$1 (a)', replace: '$2' }), 'Price $2', 'plain text is not a pattern, and $ stays $');
  assert.equal(L.renamed('Plot_12_B', { find: '^Plot_(\\d+)_(\\w)$', replace: '$2-$1', regex: true }), 'B-12');
  assert.throws(() => L.findPattern({ find: '(', regex: true }), /not a pattern/);
  assert.equal(L.renamed('2026_North barley', { cutStart: 5 }), 'North barley');
  assert.equal(L.renamed('North barley_AB', { cutEnd: 3 }), 'North barley');
  assert.equal(L.renamed('ab', { cutStart: 1, cutEnd: 1 }), 'ab', 'cut to nothing keeps the name');
  assert.equal(L.renamed('north BARLEY plot', { letters: 'title' }), 'North Barley Plot');
  assert.equal(L.renamed('north BARLEY', { letters: 'sentence' }), 'North barley');
  assert.equal(L.renamed('North barley', { letters: 'upper' }), 'NORTH BARLEY');
  assert.equal(L.renamed(' North   barley  2026 ', { spaces: 'underscore' }), 'North_barley_2026');
  assert.equal(L.renamed('North_barley__2026', { spaces: 'space' }), 'North barley 2026');
  assert.equal(L.renamed('North   barley', { spaces: 'tidy' }), 'North barley');
  assert.equal(L.renamed('North barley', { pattern: '{season} {n} {name} ({old})', digits: 3 }, { n: 7, season: 'S26' }), 'S26 007 North barley (North barley)');
});

test('names: a plan for many layers, with numbers, names typed by hand, left-out layers and clashes', () => {
  const ids = ['c', 'b', 'a'];
  let p = L.renamePlan(ws, ids, { pattern: 'Field {n}', start: 10, step: 5 });
  assert.deepEqual(p.rows.map((r) => [r.id, r.to]), [['a', 'Field 10'], ['b', 'Field 15'], ['c', 'Field 20']], 'in the order of the list');
  assert.equal(p.changes.length, 3);
  assert.equal(p.clashes, 0);
  p = L.renamePlan(ws, ids, { pattern: 'Field {n}', order: 'name' }, { skip: new Set(['a']) });
  assert.deepEqual(p.rows.map((r) => [r.id, r.to]), [['a', '26 North barley'], ['b', 'Field 1'], ['c', 'Field 2']], 'by name, and a left-out layer takes no number');
  p = L.renamePlan(ws, ids, { suffix: ' x' }, { edits: { a: 'Mine', b: ' ' } });
  assert.deepEqual(p.rows.map((r) => [r.to, r.edited]), [['Mine', true], ['26 North barley_AB x', false], ['Lindmark outline x', false]]);
  p = L.renamePlan(ws, ['a', 'b'], { pattern: 'Same' });
  assert.equal(p.clashes, 2, 'two new names the same in one season');
  p = L.renamePlan(ws, ['a'], { find: '26 North barley', replace: 'lindmark OUTLINE' });
  assert.equal(p.clashes, 1, 'a name another layer of the season has already');
  assert.equal(L.renamePlan(ws, ['d'], { find: 'Soil', replace: '26 North barley' }).clashes, 0, 'another season does not count');
  p = L.renamePlan(ws, ['a'], { find: '[', regex: true });
  assert.ok(p.error && !p.changes.length);
});

test('ticks follow the search: hidden layers drop out, and an ended search leaves none', () => {
  const all = { query: '', catFilter: new Set(), searchScope: 'all' };
  const picked = new Set(['a', 'c']);
  assert.deepEqual([...L.ticksAfterSearch(ws, picked, { ...all, query: 'north' })], ['a'], 'Lindmark is out of sight, so not ticked');
  assert.deepEqual([...L.ticksAfterSearch(ws, new Set(['a', 'b']), { ...all, query: 'north' })], ['a', 'b']);
  assert.deepEqual([...L.ticksAfterSearch(ws, picked, all)], [], 'the search ended');
  assert.deepEqual([...L.ticksAfterSearch(ws, new Set(['a', 'd']), { ...all, searchScope: 'g2' })], ['d']);
  assert.deepEqual([...L.ticksAfterSearch(ws, picked, { ...all, catFilter: new Set(['boundary']) })], ['c']);
});
