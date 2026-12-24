import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../model.js';
import { ImportError, parseGeoJSON } from '../importers.js';
import { readProject } from '../../mgis2x/reader.js';
import { sampleProject } from '../../mgis2x/sample.js';

const twoGroups = () => {
  let ws = M.addGroup(M.emptyWorkspace(), 'Season 2025', 'g1');
  ws = M.addGroup(ws, 'Season 2026', 'g2');
  ws = M.addFields(ws, 'g1', [{ id: 'f1', name: 'North', visible: true, layers: [{ name: 'North', kind: 'plots', columns: ['PLOT', 'ENTRY'] }, { name: 'North_AB', kind: 'ab', columns: [] }] }]);
  ws = M.addFields(ws, 'g2', [{ id: 'f2', name: 'South', visible: true, layers: [{ name: 'South', kind: 'plots', columns: ['PLOT'] }] }]);
  return ws;
};

test('groups: create with distinct colours and unique names, rename, reorder, remove', () => {
  let ws = twoGroups();
  assert.deepEqual(ws.groups.map((g) => g.style.color), [M.PALETTE[0], M.PALETTE[1]]);
  ws = M.addGroup(ws, 'Season 2026', 'g3');
  assert.equal(ws.groups[2].name, 'Season 2026 (2)');
  ws = M.renameGroup(ws, 'g3', 'Season 2025');
  assert.equal(ws.groups[2].name, 'Season 2025 (2)');
  ws = M.renameGroup(ws, 'g3', '  Trials  ');
  assert.equal(ws.groups[2].name, 'Trials');
  ws = M.moveGroup(ws, 'g3', -1);
  assert.deepEqual(ws.groups.map((g) => g.id), ['g1', 'g3', 'g2']);
  assert.equal(M.moveGroup(ws, 'g1', -1), ws);   // already first
  const [after, removed] = M.removeGroup(ws, 'g1');
  assert.deepEqual(removed, ['f1']);
  assert.deepEqual(Object.keys(after.fields), ['f2']);
  assert.equal(ws.groups.length, 3, 'the earlier workspace is unchanged');
});

test('switches: a season, one layer type in one season, one field', () => {
  let ws = twoGroups();
  const vis = (w, gid, fid, li) => M.layerVisible(w, w.groups.find((g) => g.id === gid), w.fields[fid], w.fields[fid].layers[li]);
  assert.ok(vis(ws, 'g1', 'f1', 0) && vis(ws, 'g1', 'f1', 1));
  ws = M.toggleType(ws, 'g1', 'ab');
  assert.deepEqual([vis(ws, 'g1', 'f1', 0), vis(ws, 'g1', 'f1', 1)], [true, false]);
  assert.equal(ws.groups[1].types.ab, true, 'the other season keeps its lines');
  ws = M.toggleGroup(ws, 'g1');
  assert.equal(vis(ws, 'g1', 'f1', 0), false);
  assert.equal(vis(ws, 'g2', 'f2', 0), true);
  ws = M.toggleField(M.toggleGroup(ws, 'g1'), 'f1');
  assert.equal(vis(ws, 'g1', 'f1', 0), false);
  assert.equal(M.summary(ws, [{ visible: true }, { visible: false }]), '2 of 2 seasons, 1 of 2 images');
});

test('fields move between seasons and take the new season', () => {
  let ws = M.moveField(twoGroups(), 'f1', 'g2');
  assert.deepEqual(ws.groups.map((g) => g.fields), [[], ['f2', 'f1']]);
  assert.equal(M.groupOfField(ws, 'f1').id, 'g2');
  assert.equal(M.moveField(ws, 'f1', 'nope'), ws);
  ws = M.removeField(ws, 'f1');
  assert.deepEqual([ws.groups[1].fields, Object.keys(ws.fields)], [['f2'], ['f2']]);
});

test('style: one colour for all, or separate; fill on, off and its opacity; dashed AB lines', () => {
  let ws = twoGroups();
  const g = () => ws.groups[0];
  assert.deepEqual(M.effectiveStyle(g(), 'plots'), { stroke: '#0f766e', width: 2, fill: 'rgba(15, 118, 110, 0.25)', dash: null, cap: 'butt', size: 0, shape: '' });
  ws = M.setStyle(ws, 'g1', { polygon: { fill: false } });
  assert.equal(M.effectiveStyle(g(), 'plots').fill, null);
  ws = M.setStyle(ws, 'g1', { polygon: { fill: true, opacity: 50, color: '#ff0000' }, line: { color: '#00ff00', width: 4 }, point: { color: '#0000ff', shape: 'square' } });
  assert.equal(M.effectiveStyle(g(), 'plots').stroke, '#0f766e', 'one-colour mode ignores the separate colours');
  ws = M.setStyle(ws, 'g1', { mode: 'separate' });
  assert.equal(M.effectiveStyle(g(), 'plots').fill, 'rgba(255, 0, 0, 0.5)');
  assert.deepEqual([M.effectiveStyle(g(), 'lines').stroke, M.effectiveStyle(g(), 'lines').width, M.effectiveStyle(g(), 'lines').dash], ['#00ff00', 4, null]);
  assert.deepEqual(M.effectiveStyle(g(), 'ab').dash, [8, 6]);
  assert.notEqual(M.effectiveStyle(g(), 'ab').stroke.toLowerCase(), M.effectiveStyle(g(), 'plots').stroke.toLowerCase());
  assert.deepEqual([M.effectiveStyle(g(), 'points').fill, M.effectiveStyle(g(), 'points').shape], ['#0000ff', 'square']);
  assert.equal(ws.groups[1].style.polygon.opacity, 25, 'the other season is untouched');
});

test('labels: MiniGIS label, a column, or none', () => {
  let ws = twoGroups();
  const f = { label: '101', attrs: { ENTRY: 'Line 18', EMPTY: null } };
  assert.equal(M.labelText(ws.groups[0], f), '101');
  ws = M.setStyle(ws, 'g1', { label: { source: 'attr:ENTRY' } });
  assert.equal(M.labelText(ws.groups[0], f), 'Line 18');
  ws = M.setStyle(ws, 'g1', { label: { source: 'attr:EMPTY' } });
  assert.equal(M.labelText(ws.groups[0], f), '');
  ws = M.setStyle(ws, 'g1', { label: { source: 'none' } });
  assert.equal(M.labelText(ws.groups[0], f), '');
  assert.deepEqual(M.labelColumns(ws, ws.groups[0]), ['PLOT', 'ENTRY']);
});

test('a MiniGIS project becomes fields: plots with their AB lines, points, labels', () => {
  const p = readProject(sampleProject(), 'Demo.mgis2x');
  const fields = M.fieldsFromProject(p, p.epsg, 'Demo.mgis2x');
  assert.deepEqual(fields.map((f) => f.field.name), ['26 Demo North barley', '26 Demo North wheat', '26 Demo South oats', '26 Demo Øst havre', 'Sign posts', 'Prj_Label']);
  const barley = fields[0];
  assert.deepEqual(barley.field.layers.map((l) => [l.kind, l.count]), [['plots', 48], ['ab', 12]]);
  assert.equal(barley.field.epsg, 25832);
  assert.equal(barley.shapes[0].features[0].label, '101');
  assert.deepEqual(fields[4].field.layers.map((l) => l.kind), ['points']);
  assert.deepEqual(fields[5].field.layers.map((l) => l.kind), ['labels']);
  assert.equal(new Set(fields.map((f) => f.field.id)).size, 6);
});

test('GeoJSON: types split into layers, rings opened, coordinate system read or defaulted', () => {
  const gj = { type: 'FeatureCollection', features: [
    { type: 'Feature', properties: { name: 'P1', n: 5, nested: { a: 1 } }, geometry: { type: 'Polygon', coordinates: [[[10, 60], [10.1, 60], [10.1, 60.1], [10, 60]]] } },
    { type: 'Feature', properties: { id: 7 }, geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[10, 60], [10.2, 60.2]] } },
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [10, 60, 123] } },
    { type: 'Feature', properties: {}, geometry: null },
  ] };
  const r = parseGeoJSON(JSON.stringify(gj), 'trial');
  assert.equal(r.epsg, 4326);
  assert.deepEqual(r.layers.map((l) => [l.name, l.kind, l.features.length]), [['trial', 'plots', 3], ['trial (lines)', 'lines', 1], ['trial (points)', 'points', 1]]);
  assert.equal(r.layers[0].features[0].coords.length, 3);
  assert.deepEqual([r.layers[0].features[0].label, r.layers[0].features[1].label], ['P1', '7']);
  assert.deepEqual(r.layers[0].features[0].attrs, { name: 'P1', n: 5 });
  assert.deepEqual(r.layers[2].features[0].coords, [[10, 60]]);
  assert.equal(r.skipped, 1);
  const utm = parseGeoJSON(JSON.stringify({ ...gj, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::25832' } } }));
  assert.equal(utm.epsg, 25832);
  assert.equal(parseGeoJSON(JSON.stringify({ ...gj, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } } })).epsg, 4326);
  assert.throws(() => parseGeoJSON('{nope'), ImportError);
  assert.throws(() => parseGeoJSON('{"type":"FeatureCollection","features":[]}'), /No shapes/);
  assert.throws(() => parseGeoJSON(JSON.stringify({ ...gj, crs: { type: 'name', properties: { name: 'my own grid' } } })), /coordinate system/);
});

test('workspace file: out and in again; a file from elsewhere is refused', () => {
  const ws = M.setStyle(twoGroups(), 'g2', { polygon: { opacity: 60 } });
  const shapes = { f1: [{ features: [{ coords: [[1, 2], [3, 4], [5, 6]], label: 'a', attrs: {} }] }, { features: [] }], f2: [{ features: [] }], stray: [] };
  const text = M.serializeWorkspace(ws, shapes, new Date(Date.UTC(2026, 11, 14)));
  const back = M.parseWorkspace(text);
  assert.deepEqual(back.workspace.groups.map((g) => [g.name, g.fields, g.style.polygon.opacity]), [['Season 2025', ['f1'], 25], ['Season 2026', ['f2'], 60]]);
  assert.deepEqual(Object.keys(back.shapes), ['f1', 'f2']);
  assert.throws(() => M.parseWorkspace('{"type":"FeatureCollection"}'), /not a workspace file/);
  assert.throws(() => M.parseWorkspace(text.replace('"version":1', '"version":9')), /newer version/);
  const partial = JSON.parse(text);
  delete partial.shapes.f2;   // a field whose shapes are missing is dropped, not shown empty
  assert.deepEqual(M.parseWorkspace(JSON.stringify(partial)).workspace.groups[1].fields, []);
});

test('order: seasons and layers are sorted and moved, a locked group stays', () => {
  const f = (id, name) => ({ id, name, visible: true, epsg: 25832, layers: [] });
  let w = M.addGroup(M.addGroup(M.addGroup(M.addGroup(M.emptyWorkspace(), 'Season 2027', 'b'), 'Permanent', 'p', true), 'Season 2026', 'a'), 'Season 2100', 'c');
  assert.deepEqual(M.sortGroups(w, false).groups.map((g) => g.id), ['a', 'p', 'b', 'c'], 'the group outside seasons keeps its place');
  assert.deepEqual(M.sortGroups(w, false, true).groups.map((g) => g.id), ['c', 'p', 'b', 'a']);
  w = M.addFields(w, 'b', [f('x', 'Plot 10'), f('y', 'Plot 2'), f('z', 'AB')]);
  assert.deepEqual(M.sortFields(w, 'b').groups[0].fields, ['z', 'y', 'x'], 'numbers count as numbers');
  assert.deepEqual(M.stepField(w, 'z', -1).groups[0].fields, ['x', 'z', 'y']);
  assert.deepEqual(M.stepField(w, 'x', -1).groups[0].fields, ['x', 'y', 'z'], 'the first one cannot go higher');
  const locked = M.lockGroup(w, 'b');
  assert.equal(locked.groups[0].locked, true);
  assert.deepEqual(M.sortFields(locked, 'b').groups[0].fields, ['x', 'y', 'z']);
  assert.deepEqual(M.stepField(locked, 'z', -1).groups[0].fields, ['x', 'y', 'z']);
  assert.deepEqual(M.sortGroups(locked, false).groups.map((g) => g.id), ['b', 'p', 'a', 'c'], 'the locked season stays first');
  assert.equal(M.moveGroup(locked, 'b', 1), locked);
  assert.deepEqual(M.lockGroups(w, false, true).groups.map((g) => !!g.locked), [true, false, true, true]);
});

test('one layer inside a field is switched off and on again', () => {
  const g = { id: 'g', name: 'S', visible: true, types: { plots: true, lines: true, ab: true, points: true, labels: true }, fields: ['a'] };
  const f = { id: 'a', name: 'North', visible: true, layers: [{ name: 'Plots', kind: 'plots', count: 2 }, { name: 'AB', kind: 'ab', count: 1 }] };
  let ws = { groups: [g], fields: { a: f } };
  ws = M.toggleLayer(ws, 'a', 1);
  assert.deepEqual(ws.fields.a.off, [1]);
  assert.equal(M.layerVisible(ws, g, ws.fields.a, ws.fields.a.layers[1]), false);
  assert.equal(M.layerVisible(ws, g, ws.fields.a, ws.fields.a.layers[0]), true);
  ws = M.toggleLayer(ws, 'a', 1);
  assert.equal('off' in ws.fields.a, false);
  assert.equal(M.layerVisible(ws, g, ws.fields.a, ws.fields.a.layers[1]), true);
  assert.equal(M.toggleLayer(ws, 'a', 7), ws);
});

test('a layer switched on is shown whatever hides it, and brings no other layer of its type along', () => {
  const layers = () => [{ name: 'Plots', kind: 'plots', count: 2 }, { name: 'AB', kind: 'ab', count: 1 }, { name: 'GCP', kind: 'points', count: 4 }];
  const g = { id: 'g', name: 'S', visible: true, types: { plots: true, lines: true, ab: false, points: false, labels: true }, fields: ['a', 'b', 'p'] };
  const start = { groups: [g], fields: { a: { id: 'a', name: 'A', visible: true, layers: layers() }, b: { id: 'b', name: 'B', visible: true, layers: layers() }, p: { id: 'p', name: 'P', visible: true, layers: [layers()[2]] } } };
  const vis = (w) => ['a', 'b', 'p'].map((k) => w.fields[k].layers.map((l) => Number(M.layerVisible(w, w.groups[0], w.fields[k], l))).join(''));
  assert.deepEqual(vis(start), ['100', '100', '0']);
  let ws = M.revealLayer(start, 'a', 2);
  assert.deepEqual(vis(ws), ['101', '100', '0']);
  assert.equal(ws.groups[0].types.points, false);
  assert.deepEqual(vis(M.revealLayer(M.toggleGroup(M.toggleField(M.toggleLayer(start, 'a', 1), 'a'), 'g'), 'a', 1)), ['110', '100', '0'], 'its own switch, its field and its season too');
  // off again leaves nothing behind
  const back = M.toggleLayer(ws, 'a', 2, false);
  assert.deepEqual(vis(back), vis(start));
  assert.equal('shown' in back.fields.a, false);
  // the type's own switch counts for all of them again, both ways
  ws = M.toggleType(ws, 'g', 'points', true);
  assert.deepEqual(vis(ws), ['101', '101', '1']);
  assert.deepEqual(vis(M.toggleType(ws, 'g', 'points', false)), vis(start));
  assert.deepEqual(vis(M.toggleType(M.revealLayer(start, 'a', 2), 'g', 'points', false)), vis(start));
  assert.deepEqual(vis(M.toggleType(M.revealLayer(start, 'a', 2), 'g', 'ab', true)), ['111', '110', '0'], 'another type leaves it alone');
  // a whole field: the season's types hold as long as something of it is seen
  assert.equal(M.fieldVisible(start, 'p'), false);
  assert.deepEqual(vis(M.revealField(start, 'p')), ['100', '100', '1']);
  assert.deepEqual(vis(M.revealField(M.toggleField(start, 'a'), 'a')), ['100', '100', '0']);
  assert.deepEqual(vis(M.revealField(M.toggleLayer(start, 'p', 0), 'p')), ['100', '100', '1']);
  // looking is not a change to a locked layer
  const locked = M.protectField(start, 'a');
  assert.equal(M.protectedChange(locked, M.revealLayer(locked, 'a', 2)), '');
});

test('a protected season refuses changes to its layers, but looking is free', () => {
  const f = (id, name) => ({ id, name, visible: true, epsg: 25832, layers: [{ name: 'Plots', kind: 'plots', count: 2, columns: [] }] });
  let ws = { groups: [{ id: 'g1', name: '2025', visible: true, fields: ['a', 'b'] }, { id: 'g2', name: '2026', visible: true, fields: ['c'] }], fields: { a: f('a', 'North'), b: f('b', 'South'), c: f('c', 'East') } };
  ws = M.protectGroup(ws, 'g1');
  assert.equal(ws.groups[0].protected, true);
  const withField = (w, id, patch) => ({ ...w, fields: { ...w.fields, [id]: { ...w.fields[id], ...patch } } });
  assert.equal(M.protectedChange(ws, withField(ws, 'a', { visible: false })), '');
  assert.equal(M.protectedChange(ws, withField(ws, 'a', { style: { color: '#ff0000' } })), '');
  assert.equal(M.protectedChange(ws, withField(ws, 'c', { name: 'Other' })), '');
  assert.equal(M.protectedChange(ws, withField(ws, 'a', { name: 'Other' })), '2025');
  assert.equal(M.protectedChange(ws, withField(ws, 'a', { layers: [{ name: 'Plots', kind: 'plots', count: 3, columns: [] }] })), '2025');
  assert.equal(M.protectedChange(ws, { ...ws, groups: [{ ...ws.groups[0], fields: ['a'] }, ws.groups[1]] }), '2025');
  assert.equal(M.protectedChange(ws, { ...ws, groups: [{ ...ws.groups[0], fields: ['a', 'b', 'c'] }, { ...ws.groups[1], fields: [] }] }), '2025');
  assert.equal(M.protectedChange(ws, { ...ws, groups: [ws.groups[1]] }), '2025');
  assert.equal(M.protectedChange(ws, { ...ws, groups: [{ ...ws.groups[0], fields: ['b', 'a'] }, ws.groups[1]] }), '', 'the order is not a change to the layers');
  const opened = M.protectGroup(ws, 'g1');
  assert.equal('protected' in opened.groups[0], false);
  assert.equal(M.protectedChange(ws, withField(opened, 'a', { name: 'Other' })), '');
});

test('new work goes to the latest season that is open', () => {
  const g = (id, name, extra = {}) => ({ id, name, fields: [], ...extra });
  assert.equal(M.latestSeason({ groups: [g('a', 'Season 2025'), g('b', 'Trials 2027'), g('c', '2026'), g('p', 'Fixed 2030', { permanent: true })] }), 'b');
  assert.equal(M.latestSeason({ groups: [g('a', '2025'), g('b', '2027', { protected: true })] }), 'a');
  assert.equal(M.latestSeason({ groups: [g('a', 'Lindmark 25'), g('b', 'Lindmark 26')] }), 'b');
  assert.equal(M.latestSeason({ groups: [g('a', 'Oats'), g('b', 'Barley')] }), 'a');
  assert.equal(M.latestSeason({ groups: [g('p', 'Fixed', { permanent: true })] }), null);
});

test('line types, AB lines apart from the plots, reset, presets and line types for every season', () => {
  let ws = M.addGroup(M.addGroup(M.emptyWorkspace(), 'A', 'a'), 'B', 'b');
  const g = (id = 'a') => ws.groups.find((x) => x.id === id);
  // older files: true was dashed, false solid; AB lines stay dashed without a setting
  assert.deepEqual([M.lineType(true), M.lineType(false), M.lineType('dotted'), M.lineType('nonsense'), M.lineType(undefined, 'dashed')], ['dashed', 'solid', 'dotted', 'solid', 'dashed']);
  const old = { ...g(), style: { mode: 'one', color: '#0f766e', polygon: { color: '#0f766e', width: 2, fill: true, opacity: 25 }, line: { color: '#0f766e', width: 2, dash: true }, point: { color: '#0f766e', size: 8, shape: 'circle' }, label: { source: 'label', size: 12 } } };
  assert.deepEqual([M.effectiveStyle(old, 'lines').dash, M.effectiveStyle(old, 'ab').dash, M.effectiveStyle(old, 'plots').dash], [[8, 6], [8, 6], null]);
  // every palette colour gets an AB colour that is far from it
  for (const c of M.PALETTE) {
    const a = M.apartColor(c), n = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const d = Math.hypot(...n(a).map((v, i) => v - n(c)[i]));
    assert.match(a, /^#[0-9a-f]{6}$/); assert.ok(d > 120, `${c} and ${a} are ${d} apart`);
  }
  assert.match(M.apartColor('#808080'), /^#[0-9a-f]{6}$/);
  // a chosen AB colour, width and type; dotted has round ends and grows with the width
  ws = M.setStyle(ws, 'a', { ab: { color: '#ff00ff', width: 4, dash: 'dotted' }, polygon: { dash: 'dashdot', width: 3, fill: false }, line: { dash: 'long' } });
  assert.deepEqual(M.effectiveStyle(g(), 'ab'), { stroke: '#ff00ff', width: 4, fill: null, dash: [0.4, 10], cap: 'round', size: 0, shape: '' });
  assert.deepEqual([M.effectiveStyle(g(), 'plots').dash, M.effectiveStyle(g(), 'lines').dash], [[15, 7.5, 0.3, 7.5], [16, 8]]);
  // a layer's own colour moves its AB lines apart from that colour, unless the season chose one
  assert.equal(M.effectiveStyle(g('b'), 'ab', '#ff0000').stroke, M.apartColor('#ff0000'));
  assert.equal(M.effectiveStyle(g(), 'ab', '#ff0000').stroke, '#ff00ff');
  // presets: saved in the workspace, same name replaces, applied with or without colours
  ws = M.saveStylePreset(ws, 'a', ' Field map ', 'p1');
  ws = M.saveStylePreset(ws, 'b', 'field map', 'p2');
  assert.deepEqual(ws.stylePresets.map((p) => [p.id, p.name]), [['p2', 'field map']]);
  ws = M.saveStylePreset(ws, 'a', 'Bold', 'p1');
  const colourB = g('b').style.color;
  ws = M.applyStylePreset(ws, 'b', 'p1');
  assert.deepEqual([g('b').style.color, g('b').style.polygon.dash, g('b').style.polygon.fill, g('b').style.ab.dash, g('b').style.ab.color, g('b').style.line.dash], [colourB, 'dashdot', false, 'dotted', '', 'long']);
  ws = M.applyStylePreset(ws, 'b', 'p1', true);
  assert.deepEqual([g('b').style.color, g('b').style.ab.color], [g().style.color, '#ff00ff']);
  assert.equal(M.parseWorkspace(M.serializeWorkspace(ws, {})).workspace.stylePresets.length, 2);
  // reset: the default look in the colour it has; built-in presets start from the default too
  ws = M.resetStyle(ws, 'b');
  assert.deepEqual(g('b').style, M.defaultStyle(g().style.color));
  ws = M.applyStylePreset(ws, 'b', 'builtin:outline');
  assert.deepEqual([g('b').style.polygon.fill, g('b').style.polygon.width, g('b').style.color], [false, 3, g().style.color]);
  // line types and widths to every season, but not to a protected one, and no colours
  ws = M.addGroup(ws, 'C', 'c');
  ws = M.protectGroup ? M.protectGroup(ws, 'c', true) : ws;
  ws = M.lineTypesToAll(ws, 'a');
  assert.deepEqual([g('b').style.polygon.dash, g('b').style.ab.width, g('b').style.line.dash, g('b').style.polygon.fill], ['dashdot', 4, 'long', false]);
  assert.equal(g('c').style.polygon.dash, 'solid');
  assert.ok(!M.protectedChange(M.addGroup(M.emptyWorkspace(), 'x', 'x'), M.saveStylePreset(M.addGroup(M.emptyWorkspace(), 'x', 'x'), 'x', 'n')));
  ws = M.removeStylePreset(M.removeStylePreset(ws, 'p1'), 'p2');
  assert.equal('stylePresets' in ws, false);
});
