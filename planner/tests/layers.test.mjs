import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import * as L from '../layers.js';

const field = (id, name, extra = {}) => ({ id, name, visible: true, epsg: 25832, layers: [], ...extra });
let ws = M.addGroup(M.addGroup({ ...M.emptyWorkspace(), zone: 25832 }, 'Season 2026', 'g1'), 'Permanent', 'g2');
ws = M.addFields(ws, 'g1', [field('a', '26 North barley'), field('b', '26 North barley_AB', { category: 'tractor' }), field('c', 'Vollebekk outline', { category: 'boundary' })]);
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
  const filled = csv.replace('26 North barley,,', '26 North barley,"27 North, barley",').replace('Vollebekk outline,,', 'Vollebekk outline,Outline,');
  const out = L.namesFromCsv(ws, filled);
  assert.deepEqual(out, { changes: [{ id: 'a', from: '26 North barley', to: '27 North, barley' }, { id: 'c', from: 'Vollebekk outline', to: 'Outline' }], missed: [] });
  // a spreadsheet may save with semicolons and without the id column: the name finds the layer
  const byName = L.namesFromCsv(ws, 'name;new_name\r\nSoil probes;Probes\r\nNobody;X\r\n26 North barley;\r\n');
  assert.deepEqual(byName, { changes: [{ id: 'd', from: 'Soil probes', to: 'Probes' }], missed: ['Nobody'] });
  assert.throws(() => L.namesFromCsv(ws, 'a,b\r\n1,2'), /new_name/);
});
