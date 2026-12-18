import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import * as W from '../mgiswrite.js';
import { readProject } from '../../mgis2x/reader.js';
import { sampleProject } from '../../mgis2x/sample.js';

const random = (() => { let n = 1; return () => [n++, 2, 3, 4]; })();
const sq = (x, y, s = 2) => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
const plots = { name: '26 North barley', kind: 'plots', columns: ['||', 'ENTRY', 'AREA', 'REP'], features: [
  { coords: sq(600000, 6600000), label: '101', attrs: { '||': 9, ENTRY: 'Line 1', AREA: 8.25, REP: 1 } },
  { coords: sq(600003, 6600000), label: '102', attrs: { ENTRY: 'Line 2', AREA: 9, REP: null } },
  { coords: sq(600006, 6600000), label: '', attrs: {}, removed: true }] };
const ab = { name: '26 North barley_AB', kind: 'ab', columns: [], features: [{ coords: [[600001, 6599990], [600001, 6600010]], label: 'A1', attrs: {} }] };
const posts = { name: 'Sign posts', kind: 'points', columns: ['TEXT'], features: [{ coords: [[600010, 6600010]], label: '', attrs: { TEXT: 'Gate' } }] };
const labels = { name: 'Prj_Label', kind: 'labels', features: [{ coords: [[600020, 6600020]], label: 'Demo farm', attrs: {} }] };

test('columnKind and cellText: whole numbers, decimals with a point, text, empty cells', () => {
  assert.equal(W.columnKind([1, 2, null]), 'int');
  assert.equal(W.columnKind([1, 2.5, '']), 'float');
  assert.equal(W.columnKind([1, 'a']), 'str');
  assert.equal(W.columnKind([null, '']), 'str');
  assert.equal(W.cellText(8.25, 'float'), '8.25');
  assert.equal(W.cellText(3, 'int'), '3');
  assert.equal(W.cellText(null, 'str'), '');
});

test('writeProject: what is written is read back the same', () => {
  const r = W.writeProject({ name: 'Season 2026', epsg: 25832, folders: [{ name: null, layers: [labels] }, { name: 'North', layers: [plots, ab, posts] }] }, { random });
  assert.equal(r.layers, 4);
  assert.equal(r.shapes, 5);
  const p = readProject(r.bytes, 'x.mgis2x');
  assert.equal(p.name, 'Season 2026');
  assert.equal(p.epsg, 25832);
  assert.deepEqual(p.layers.map((l) => [l.sourceName, l.type, l.count, l.folder]), [['Prj_Label', 'label', 1, ''], ['26 North barley.shp', 'polygon', 2, 'North'], ['26 North barley_AB.shp', 'polyline', 1, 'North'], ['Sign posts.shp', 'point', 1, 'North']]);
  assert.deepEqual(p.layers[1].columns, [{ name: '||', type: 'Int32' }, { name: 'ENTRY', type: 'String' }, { name: 'AREA', type: 'Double' }, { name: 'REP', type: 'Int32' }]);
  const f = p.features(1);
  assert.deepEqual(f[0].attrs, { '||': 1, ENTRY: 'Line 1', AREA: 8.25, REP: 1 });
  assert.deepEqual(f[1].attrs, { '||': 2, ENTRY: 'Line 2', AREA: 9, REP: null });
  assert.equal(f[0].label, '101');
  assert.deepEqual(f[0].coords, [...sq(600000, 6600000), [600000, 6600000]]);     // closed, as MiniGIS stores a ring
  assert.deepEqual(p.features(2)[0], { coords: ab.features[0].coords, label: 'A1', attrs: { '||': 1 } });
  assert.deepEqual(p.features(3)[0].attrs, { '||': 1, TEXT: 'Gate' });
  assert.deepEqual(p.features(0)[0], { coords: [[600020, 6600020]], label: 'Demo farm', attrs: {} });
});

test('writeProject: two layers of one name get different names; an empty folder is not written', () => {
  const r = W.writeProject({ name: 'x', epsg: 25832, folders: [{ name: 'A', layers: [posts, posts] }, { name: 'Empty', layers: [{ ...posts, features: [] }] }] }, { random });
  const p = readProject(r.bytes);
  assert.deepEqual(p.layers.map((l) => l.sourceName), ['Sign posts.shp', 'Sign posts (2).shp']);
  assert.deepEqual([...new Set(p.layers.map((l) => l.folder))], ['A']);
});

test('buildMgisExport: one season, every season, what is outside seasons, everything', () => {
  let ws = { ...M.emptyWorkspace(), zone: 25832 };
  const shapes = {};
  const names = ['Season 2025', 'Season 2026'];
  for (const [i, name] of names.entries()) {
    ws = M.addGroup(ws, name, `g${i}`);
    for (const { field, shapes: s } of M.fieldsFromProject(readProject(sampleProject()), 25832)) { ws = M.addFields(ws, `g${i}`, [field]); shapes[field.id] = s; }
  }
  ws = M.addGroup(ws, 'Sensors', 'gp', true);
  ws = M.addFields(ws, 'gp', [{ id: 'fp', name: 'Sign posts', visible: true, epsg: 25832, layers: [{ name: 'Sign posts', kind: 'points', count: 1, columns: ['TEXT'] }] }]);
  shapes.fp = [{ features: posts.features }];
  ws = M.addFields(ws, 'gp', [{ id: 'fx', name: 'Odd', visible: true, epsg: 9999, layers: [{ name: 'Odd', kind: 'points', count: 1, columns: [] }] }]);
  shapes.fx = [{ features: posts.features }];
  const per = Object.values(ws.fields).filter((f) => ws.groups[0].fields.includes(f.id)).reduce((n, f) => n + f.layers.length, 0);

  const one = W.buildMgisExport(ws, shapes, 'season', { groupId: 'g1', random });
  assert.deepEqual(one.files.map((f) => f.name), ['Season 2026.mgis2x']);
  const back = readProject(one.files[0].bytes);
  assert.equal(back.layers.length, per);
  assert.equal(M.fieldsFromProject(back, 25832).length, ws.groups[1].fields.length, 'the fields come back as they were grouped');

  const each = W.buildMgisExport(ws, shapes, 'seasons', { random });
  assert.deepEqual(each.files.map((f) => f.name), ['Season 2025.mgis2x', 'Season 2026.mgis2x']);

  const perm = W.buildMgisExport(ws, shapes, 'permanent', { random });
  assert.deepEqual(perm.files.map((f) => f.name), ['Not tied to a season.mgis2x']);
  assert.deepEqual(readProject(perm.files[0].bytes).layers.map((l) => [l.sourceName, l.folder]), [['Sign posts.shp', 'Sensors']]);
  assert.match(perm.notes.join(' '), /Odd: its coordinate system/);

  const all = W.buildMgisExport(ws, shapes, 'all', { random });
  const p = readProject(all.files[0].bytes);
  assert.equal(p.layers.length, per * 2 + 1);
  assert.deepEqual([...new Set(p.layers.map((l) => l.folder))], ['Season 2025', 'Season 2026', 'Sensors']);
  assert.equal(new Set(p.layers.map((l) => l.sourceName.toLowerCase())).size, p.layers.length, 'no name twice in one file');
});

test('buildMgisExport: one layer, or ticked layers from one or several seasons', () => {
  let ws = { ...M.emptyWorkspace(), zone: 25832 };
  const shapes = {};
  for (const [i, name] of ['Season 2025', 'Season 2026'].entries()) {
    ws = M.addGroup(ws, name, `g${i}`);
    for (const { field, shapes: s } of M.fieldsFromProject(readProject(sampleProject()), 25832)) { ws = M.addFields(ws, `g${i}`, [field]); shapes[field.id] = s; }
  }
  const [a, b] = ws.groups[1].fields, c = ws.groups[0].fields[0];

  const one = W.buildMgisExport(ws, shapes, 'fields', { fieldIds: [a], random });
  assert.deepEqual(one.files.map((f) => f.name), [`${ws.fields[a].name}.mgis2x`]);
  const p1 = readProject(one.files[0].bytes);
  assert.equal(p1.name, ws.fields[a].name);
  assert.equal(p1.epsg, 25832);
  assert.equal(p1.layers.length, ws.fields[a].layers.length);
  assert.ok(p1.layers.every((l) => l.folder === ''), 'a layer of one season sits at the top of the project');
  assert.deepEqual(M.fieldsFromProject(p1, 25832).map((x) => x.field.name), [ws.fields[a].name], 'it opens again as the same layer');

  const two = W.buildMgisExport(ws, shapes, 'fields', { fieldIds: [b, a], random });
  assert.deepEqual(two.files.map((f) => f.name), ['Season 2026.mgis2x']);
  assert.deepEqual(M.fieldsFromProject(readProject(two.files[0].bytes), 25832).map((x) => x.field.name), [ws.fields[a].name, ws.fields[b].name], 'in the order of the list');

  const mixed = W.buildMgisExport(ws, shapes, 'fields', { fieldIds: [a, c], random });
  assert.deepEqual(mixed.files.map((f) => f.name), ['Chosen layers.mgis2x']);
  assert.deepEqual([...new Set(readProject(mixed.files[0].bytes).layers.map((l) => l.folder))], ['Season 2025', 'Season 2026']);

  assert.equal(W.buildMgisExport(ws, shapes, 'fields', { fieldIds: [], random }).files.length, 0);
});
