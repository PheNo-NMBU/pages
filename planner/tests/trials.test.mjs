import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import * as T from '../trials.js';
import { makeRecord } from '../trial/record.js';
import { corners } from '../trial/place.js';
import { trialFromRecord } from '../trial/record.js';

const design = { pattern: { rows: 4, cols: 12, parcel_width: 1.5, parcel_length: 8, way_width: 1 } };
const record = (over = {}) => makeRecord({ zone: 25832, position: [600000, 6614000], ...over });
const at = (n) => new Date(Date.UTC(2026, 4, 1, 8, n));

function workspace() {
  let ws = M.addGroup(M.emptyWorkspace(), 'Season 2026', 'g1');
  const made = T.newTrialField('Oats', { design, record: record() }, at(0), 'f1');
  ws = M.addFields(ws, 'g1', [made.field]);
  return { ws, shapes: made.shapes };
}

test('a trial is a field with plots and AB lines; its record holds numbers, not shapes', () => {
  const { ws, shapes } = workspace(), f = ws.fields.f1;
  assert.ok(T.isTrial(f));
  assert.deepEqual(f.layers.map((l) => [l.name, l.kind, l.count]), [['Oats', 'plots', 48], ['Oats_AB', 'ab', 19]]);
  assert.equal(shapes[0].features.length, 48);
  assert.equal(shapes[0].features[0].label, '1');
  assert.equal(f.trial.versions.length, 1);
  assert.equal(f.epsg, 25832);
  const stored = JSON.stringify(f);
  assert.ok(!stored.includes('coords') && stored.length < 4000, 'no shapes in the stored record');
  const spray = T.newTrialField('Spray', { design: { pattern: { rows: 2, cols: 2, irrigation_experiment: true, irrigation_distance_to_swath: 1 } }, record: record() });
  assert.deepEqual(spray.field.layers.map((l) => l.kind), ['plots', 'ab', 'points']);
});

test('every change of place or design is a version; undo and redo are versions too', () => {
  let { ws } = workspace(), shapes;
  [ws] = T.editTrial(ws, 'f1', { record: record({ position: [600010, 6614000] }) }, 'Moved', at(1));
  [ws] = T.editTrial(ws, 'f1', { record: record({ position: [600010, 6614000], angle: 15 }) }, 'Turned', at(2));
  assert.deepEqual(ws.fields.f1.trial.versions.map((v) => v.what), ['Placed', 'Moved', 'Turned']);
  assert.deepEqual(T.undoState(ws.fields.f1), { undo: true, redo: false });
  [ws] = T.undoTrial(ws, 'f1', at(3));
  [ws, shapes] = T.undoTrial(ws, 'f1', at(4));
  assert.equal(ws.fields.f1.trial.versions.length, 5);
  assert.deepEqual(ws.fields.f1.trial.record, record());                       // back at the start
  assert.deepEqual(shapes[0].features[0].coords[3], [600000, 6614000].map((v, i) => shapes[0].features[0].coords[3][i]));
  assert.equal(T.undoTrial(ws, 'f1'), null);
  [ws] = T.redoTrial(ws, 'f1', at(5));
  assert.equal(ws.fields.f1.trial.record.origin_e_mm, 600010000);
  [ws] = T.editTrial(ws, 'f1', { design: { pattern: { ...design.pattern, rows: 5 } } }, 'Design changed', at(6));
  assert.equal(ws.fields.f1.layers[0].count, 60);
  assert.deepEqual(T.undoState(ws.fields.f1), { undo: true, redo: false });      // a new change ends redo
  [ws] = T.restoreVersion(ws, 'f1', 0, at(7));
  assert.equal(ws.fields.f1.layers[0].count, 48);
  assert.equal(ws.fields.f1.trial.versions.length, 8);
  assert.ok(ws.fields.f1.trial.versions.at(-1).what.startsWith('Restored the version of 2026-05-01 08:00'));
});

test('undo keeps 50 steps', () => {
  let { ws } = workspace();
  for (let i = 1; i <= 55; i++) [ws] = T.editTrial(ws, 'f1', { record: record({ position: [600000 + i, 6614000] }) }, 'Moved', at(i));
  assert.equal(ws.fields.f1.trial.undo.length, 50);
  assert.equal(ws.fields.f1.trial.versions.length, 56);
});

test('a final trial does not move until it is reopened; plot data can still not sneak a move in', () => {
  let { ws } = workspace();
  [ws] = T.setFinal(ws, 'f1', true, '', at(1));
  assert.throws(() => T.editTrial(ws, 'f1', { record: record({ position: [1, 1] }) }, 'Moved'), /marked final/);
  assert.throws(() => T.editTrial(ws, 'f1', { design }, 'Design changed'), /marked final/);
  [ws] = T.setFinal(ws, 'f1', false, 'wrong corner', at(2));
  assert.equal(ws.fields.f1.trial.versions.at(-1).what, 'Reopened: wrong corner');
  [ws] = T.editTrial(ws, 'f1', { record: record({ position: [600001, 6614000] }) }, 'Moved', at(3));
  assert.equal(ws.fields.f1.trial.record.origin_e_mm, 600001000);
});

test('plot data changes the plots and adds no version', () => {
  let { ws } = workspace(), shapes;
  [ws, shapes] = T.changeTrial(ws, 'f1', { data: { columns: ['ENTRY'], plots: { r1c1: { label: 'A1', attrs: { ENTRY: 'Bjarne' } } } } }, 'Labels');
  assert.equal(ws.fields.f1.trial.versions.length, 1);
  assert.equal(shapes[0].features[0].label, 'A1');
  assert.ok(ws.fields.f1.layers[0].columns.includes('ENTRY'));
});

test('bin: a deleted trial leaves the map, keeps its history and comes back', () => {
  let { ws } = workspace(), shapes;
  [ws] = T.editTrial(ws, 'f1', { record: record({ angle: 5 }) }, 'Turned', at(1));
  ws = T.binTrial(ws, 'f1', at(2));
  assert.equal(ws.fields.f1, undefined);
  assert.deepEqual(ws.groups[0].fields, []);
  assert.equal(ws.bin[0].groupName, 'Season 2026');
  [ws, shapes] = T.restoreTrial(ws, 'f1');
  assert.deepEqual(ws.groups[0].fields, ['f1']);
  assert.equal(ws.fields.f1.trial.versions.length, 2);
  assert.equal(shapes[0].features.length, 48);
  assert.deepEqual(ws.bin, []);
  const [, removed] = M.removeGroup(T.binTrial(ws, 'f1'), 'g1');
  assert.deepEqual(removed, []);
  assert.throws(() => T.restoreTrial(M.removeGroup(T.binTrial(ws, 'f1'), 'g1')[0], 'f1'), /Create a season first/);
});

test('workspace file: trials travel as numbers with their history and are built again on opening', () => {
  let { ws, shapes } = workspace();
  ws = M.addFields(ws, 'g1', [{ id: 'f2', name: 'From a file', visible: true, layers: [{ name: 'x', kind: 'plots', columns: [] }] }]);
  [ws] = T.editTrial(ws, 'f1', { record: record({ angle: 5 }) }, 'Turned', at(1));
  ws = T.binTrial(T.renameTrial(ws, 'f1', 'Oats north'), 'f1');
  [ws] = T.restoreTrial(ws, 'f1');
  const text = M.serializeWorkspace(ws, { f1: shapes, f2: [{ features: [{ coords: [[0, 0], [1, 0], [1, 1]], label: '', attrs: {} }] }] }, at(9));
  assert.ok(!JSON.parse(text).shapes.f1 && JSON.parse(text).shapes.f2);
  const back = M.parseWorkspace(text);
  assert.deepEqual(back.workspace.groups[0].fields, ['f2', 'f1']);
  assert.equal(back.workspace.fields.f1.trial.versions.length, 2);
  const built = T.allTrialShapes(back.workspace);
  assert.deepEqual(built.failed, []);
  assert.equal(built.shapes.f1[0].features.length, 48);
  assert.deepEqual(back.workspace.fields.f1.layers.map((l) => l.name), ['Oats north', 'Oats north_AB']);
  back.workspace.fields.f1.trial.record.method = 'placement/9';
  assert.deepEqual(T.allTrialShapes(back.workspace).failed, ['Oats north']);
});

test('a new trial is centred on the map view', () => {
  const r = T.recordAtCenter(design, 25832, [600000, 6614000], false);
  const c = corners(trialFromRecord(design, r, { lines: false }));
  assert.ok(Math.abs((c.bl[0] + c.tr[0]) / 2 - 600000) < 0.001 && Math.abs((c.bl[1] + c.tr[1]) / 2 - 6614000) < 0.001);
  assert.equal(r.bearing_udeg, 90000000);
  // turned like an earlier trial: still centred, at that bearing
  const t = T.recordAtCenter(design, 25832, [600000, 6614000], false, 123.4);
  const k = corners(trialFromRecord(design, t, { lines: false }));
  assert.ok(Math.abs((k.bl[0] + k.tr[0]) / 2 - 600000) < 0.001 && Math.abs((k.bl[1] + k.tr[1]) / 2 - 6614000) < 0.001);
  assert.equal(t.bearing_udeg, 123400000);
});

test('the bearings of earlier trials, newest first, each once, in the same zone only', () => {
  let ws = M.emptyWorkspace();
  const add = (id, name, bearing, at, zone = 25832) => {
    const made = T.newTrialField(name, { design, record: { ...record(), zone, bearing_udeg: Math.round(bearing * 1e6) } }, at, id);
    ws = { ...ws, fields: { ...ws.fields, [id]: made.field } };
  };
  const day = (d) => new Date(Date.UTC(2026, 4, d));
  add('a', 'Oats', 30, day(1)); add('b', 'Barley', 120.04, day(3)); add('c', 'Wheat', 30, day(2)); add('d', 'Elsewhere', 77, day(4), 25833);
  const got = T.pastBearings(ws, 25832);
  assert.deepEqual(got.map((g) => [g.bearing, g.name]), [[120, 'Barley'], [30, 'Wheat']]);
  assert.deepEqual(T.pastBearings(ws, 25832, 'b').map((g) => g.name), ['Wheat']);
  assert.deepEqual(T.pastBearings(ws, 25834), []);
});

test('nudges moments apart are one version and one undo; a later one is a new step', () => {
  let { ws } = workspace();
  const sec = (s) => new Date(Date.UTC(2026, 4, 1, 9, 0, s));
  for (let i = 1; i <= 4; i++) [ws] = T.editTrial(ws, 'f1', { record: record({ position: [600000 + i, 6614000] }) }, 'Nudged', sec(i), true);
  let tr = ws.fields.f1.trial;
  assert.deepEqual(tr.versions.map((v) => v.what), ['Placed', 'Nudged']);
  assert.equal(tr.versions.at(-1).record.origin_e_mm, 600004000);
  assert.equal(tr.undo.length, 1);
  [ws] = T.editTrial(ws, 'f1', { record: record({ position: [600009, 6614000] }) }, 'Nudged', sec(30), true);
  assert.equal(ws.fields.f1.trial.versions.length, 3);
  [ws] = T.undoTrial(ws, 'f1', sec(31));
  [ws] = T.undoTrial(ws, 'f1', sec(32));
  assert.equal(ws.fields.f1.trial.record.origin_e_mm, 600000000);
});

test('plot data: labels, kinds, places without a plot, cutting on an outline, problems', () => {
  let { ws } = workspace(), shapes;
  const v0 = ws.fields.f1.trial.versions.length;
  [ws, shapes] = T.setPlots(ws, 'f1', { r1c1: { label: ' Odin ', category: 'border' }, r1c2: { removed: true } });
  assert.equal(shapes[0].features[0].label, 'Odin');
  assert.equal(shapes[0].features[0].category, 'border');
  assert.equal(shapes[0].features[1].removed, true);
  assert.equal(ws.fields.f1.layers[0].count, 47);
  assert.equal(ws.fields.f1.trial.versions.length, v0, 'plot data is not a version');
  [ws, shapes] = T.setPlots(ws, 'f1', { r1c1: { label: '', category: 'research' }, r1c2: { removed: false } });
  assert.deepEqual(ws.fields.f1.trial.data.plots, { r1c1: {}, r1c2: {} });
  assert.equal(shapes[0].features[0].label, '1');

  [ws, shapes] = T.markOuter(ws, 'f1');
  assert.equal(shapes[0].features.filter((f) => f.category === 'border').length, 2 * 12 + 2 * 2);
  [ws, shapes] = T.setAllPlots(ws, 'f1', { category: 'research' });
  assert.equal(shapes[0].features.filter((f) => f.category !== 'research').length, 0);

  const c = corners(trialFromRecord(design, record()));
  const half = [c.bl, [(c.bl[0] + c.br[0]) / 2 + 0.01, c.bl[1]], [(c.tl[0] + c.tr[0]) / 2 + 0.01, c.tl[1]], c.tl].map(([x, y], i) => [x + (i === 0 || i === 3 ? -1 : 0), y + (i < 2 ? -1 : 1)]);
  assert.match(T.trialProblems(ws, 'f1', half)[0].message, /^24 plots lie outside the field outline\. Plots 7, 8, 9/);
  let n;
  [ws, shapes, n] = T.cutOutside(ws, 'f1', shapes[0].features, half);
  assert.equal(n, 24);
  assert.equal(ws.fields.f1.layers[0].count, 24);
  assert.deepEqual(T.trialProblems(ws, 'f1', half), []);
  [ws, shapes] = T.setAllPlots(ws, 'f1', { removed: false });
  assert.equal(ws.fields.f1.layers[0].count, 48);

  const second = T.newTrialField('Barley', { design, record: record({ position: [600005, 6614004] }) }, at(1), 'f2');
  ws = M.addFields(ws, 'g1', [second.field]);
  assert.match(T.trialProblems(ws, 'f1').map((p) => p.message).join(' '), /overlap the trial "Barley"/);
  [ws] = T.setPlots(ws, 'f1', { r1c1: { label: 'A' }, r1c2: { label: 'A' } });
  assert.match(T.trialProblems(ws, 'f1').at(-1).message, /share the label "A"/);
});

test('a copy of a trial is a new open trial at the same place; a copied field gets a free name', async () => {
  const M = await import('../model.js');
  const T2 = await import('../trials.js');
  const R = await import('../trial/record.js');
  const design = { pattern: { name: 'T', rows: 2, cols: 3, parcel_width: 2, parcel_length: 10, way_width: 1 }, rows_per_block: 1 };
  const made = T2.newTrialField('Oats', { design, record: { ...R.makeRecord({ zone: 25832, position: [600000, 6614000] }), final: true }, data: { columns: ['V'], plots: { r1c1: { label: 'A' } } } }, new Date(2027, 0, 1), 'f1');
  const copy = T2.copyTrialField(made.field, 'Oats copy', new Date(2027, 0, 2), 'f2');
  assert.equal(copy.field.id, 'f2');
  assert.equal(copy.field.trial.record.final, false, 'a copy is open');
  assert.deepEqual(copy.shapes[0].features.map((f) => f.coords), made.shapes[0].features.map((f) => f.coords));
  assert.equal(copy.field.trial.versions.length, 1);
  assert.match(copy.field.trial.versions[0].what, /Copied from "Oats"/);
  copy.field.trial.data.plots.r1c1.label = 'B';
  assert.equal(made.field.trial.data.plots.r1c1.label, 'A', 'nothing is shared with the original');
  let ws = M.addGroup(M.emptyWorkspace(), 'S', 'g1');
  ws = M.addFields(ws, 'g1', [made.field]);
  assert.equal(M.freeFieldName(ws, 'g1', 'Oats'), 'Oats copy');
  assert.equal(M.freeFieldName(M.addFields(ws, 'g1', [copy.field]), 'g1', 'Oats'), 'Oats copy 2');
  assert.equal(M.freeFieldName(ws, 'g1', 'Barley'), 'Barley');
  const plain = M.copyField({ id: 'a', name: 'F', visible: false, epsg: 25832, layers: [{ name: 'F', kind: 'plots', count: 1 }] }, 'F2', 'b');
  assert.deepEqual([plain.id, plain.name, plain.visible], ['b', 'F2', true]);
  // the anchor: the same trial named by another corner does not move, and a design change keeps that corner
  const rec = R.recordAtCorner(design, made.field.trial.record, 'tr');
  const before = R.trialFromRecord(design, rec), bigger = R.trialFromRecord({ ...design, pattern: { ...design.pattern, cols: 5 } }, rec);
  const P = await import('../trial/place.js');
  assert.deepEqual(P.corners(before).tr.map((v) => Math.round(v * 1000)), P.corners(bigger).tr.map((v) => Math.round(v * 1000)));
  assert.notDeepEqual(P.corners(before).bl.map((v) => Math.round(v * 1000)), P.corners(bigger).bl.map((v) => Math.round(v * 1000)));
});
