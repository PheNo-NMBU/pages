import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../guides.js';
import { emptyWorkspace, serializeWorkspace, parseWorkspace } from '../model.js';

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-9);

test('guides are added with a name, kept in a workspace file, renamed, reversed and removed', () => {
  let ws = G.addGuide(emptyWorkspace(), { a: [600000, 6600000], b: [600000, 6600100] }, 25832, '', 'l1');
  ws = G.addGuide(ws, { a: [600000, 6600000], b: [600050, 6600000] }, 25832, '', 'l2');
  assert.deepEqual(ws.guides.map((g) => g.name), ['Line 1', 'Line 2']);
  assert.deepEqual(G.guideInfo(ws.guides[0]), { length: 100, bearing: 0 });
  assert.equal(G.guideText(ws.guides[1]), '50.00 m · bearing 90.0°');
  assert.throws(() => G.addGuide(ws, { a: [1, 1], b: [1, 1] }, 25832), /two different points/);
  const back = parseWorkspace(serializeWorkspace(ws, {})).workspace;
  assert.deepEqual(back.guides, ws.guides);
  ws = G.reverseGuide(G.renameGuide(ws, 'l1', ' North edge '), 'l1');
  assert.equal(ws.guides[0].name, 'North edge');
  assert.equal(G.guideInfo(ws.guides[0]).bearing, 180);
  assert.deepEqual(G.removeGuide(ws, 'l1').guides.map((g) => g.id), ['l2']);
});

test('parallel and perpendicular lines: left of the direction is positive', () => {
  const g = { a: [0, 0], b: [0, 10] };     // runs north; left is west
  const p = G.parallelLine(g, 3);
  assert.ok(near(p.a, [-3, 0]) && near(p.b, [-3, 10]));
  assert.ok(near(G.parallelLine(g, -3).a, [3, 0]));
  const q = G.perpendicularLine(g, 'b', 5);
  assert.ok(near(q.a, [0, 10]) && near(q.b, [-5, 10]));
  assert.ok(near(G.perpendicularLine(g, 'a').b, [-10, 0]));
});

test('nearest piece of a line and snapping', () => {
  const s = G.nearestSegment([[0, 0], [10, 0], [10, 10]], [11, 4]);
  assert.deepEqual([s.a, s.b, s.distance], [[10, 0], [10, 10], 1]);
  assert.equal(G.nearestSegment([[1, 1]], [0, 0]), null);
  const targets = [0, 0, 10, 0, 10, 10];
  assert.deepEqual(G.snap([9.5, 0.4], targets, 1), { point: [10, 0], snapped: true });
  assert.deepEqual(G.snap([5, 5], targets, 1), { point: [5, 5], snapped: false });
});

test('guide lines in groups: listed together, switched on and off together', async () => {
  const G = await import('../guides.js');
  const M = await import('../model.js');
  let ws = M.emptyWorkspace();
  ws = G.addGuide(ws, { a: [0, 0], b: [10, 0] }, 25832, 'Edge', 'l1');
  ws = G.addGuide(ws, { a: [0, 5], b: [10, 5] }, 25832, 'Tram', 'l2', 'North field');
  ws = G.addGuide(ws, { a: [0, 9], b: [10, 9] }, 25832, 'Far', 'l3');
  ws = G.setGuideGroup(ws, 'l3', ' North field ');
  assert.deepEqual(G.guideGroups(ws).map((g) => [g.name, g.guides.map((x) => x.id), g.on]), [['North field', ['l2', 'l3'], true], ['', ['l1'], true]]);
  assert.equal(G.visibleGuides(ws), ws.guides, 'nothing off: the same list');
  ws = G.toggleGuideGroup(ws, 'North field');
  assert.deepEqual(G.visibleGuides(ws).map((g) => g.id), ['l1']);
  assert.equal(G.guideGroups(ws)[0].on, false);
  ws = G.renameGuideGroup(ws, 'North field', 'Nord');
  assert.deepEqual([ws.guidesOff, ws.guides[1].group], [['Nord'], 'Nord'], 'a renamed group stays off');
  ws = G.toggleGuideGroup(ws, 'Nord', true);
  ws = G.toggleGuideGroup(ws, '');
  assert.deepEqual(G.visibleGuides(ws).map((g) => g.id), ['l2', 'l3']);
  assert.equal('group' in G.setGuideGroup(ws, 'l2', '').guides[1], false);
  assert.deepEqual(G.ungroupGuides(ws, 'Nord').guides.map((g) => g.group), [undefined, undefined, undefined]);
  assert.deepEqual(G.removeGuideGroup(ws, 'Nord').guides.map((g) => g.id), ['l1']);
});

test('one line is hidden, lines and groups get colours, everything goes off and on', async () => {
  const G = await import('../guides.js');
  let w = { guides: [], guidesOff: [] };
  w = G.addGuide(w, { a: [0, 0], b: [10, 0] }, 25832, 'A', 'l1', 'Edges');
  w = G.addGuide(w, { a: [0, 5], b: [10, 5] }, 25832, 'B', 'l2', 'Edges');
  w = G.addGuide(w, { a: [0, 9], b: [10, 9] }, 25832, 'C', 'l3');
  assert.deepEqual(G.visibleGuides(w).map((g) => [g.id, g.color]), [['l1', undefined], ['l2', undefined], ['l3', undefined]]);
  w = G.toggleGuide(w, 'l2');
  assert.deepEqual(G.visibleGuides(w).map((g) => g.id), ['l1', 'l3']);
  w = G.setGuideGroupColor(G.setGuideColor(w, 'l1', '#ec4647'), 'Edges', '#257de0');
  assert.deepEqual(G.visibleGuides(G.toggleGuide(w, 'l2')).map((g) => g.color), ['#ec4647', '#257de0', undefined]);
  assert.equal(G.guideColor(G.setGuideColor(w, 'l1', ''), w.guides[0]), '#ec4647', 'the old workspace is not changed');
  const off = G.toggleAllGuides(w, false);
  assert.equal(G.visibleGuides(off).length, 0);
  assert.equal(G.visibleGuides(G.toggleAllGuides(off, true)).length, 3, 'the line hidden on its own comes back too');
});
