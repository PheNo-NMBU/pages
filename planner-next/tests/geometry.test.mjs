import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../geometry.js';
import { ringArea } from '../drawing.js';

const close = (a, b, tol = 1e-6) => assert.ok(a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) < tol), `${JSON.stringify(a)} != ${JSON.stringify(b)}`);
const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
const area = (r) => Math.abs(ringArea(r));

test('offset lines: left and right, sharp corners, cut-off spikes', () => {
  close(G.offsetLine([[0, 0], [10, 0]], 2), [[0, 2], [10, 2]]);
  close(G.offsetLine([[0, 0], [10, 0]], -2), [[0, -2], [10, -2]]);
  close(G.offsetLine([[0, 0], [10, 0], [10, 10]], 1), [[0, 1], [9, 1], [9, 10]]);
  const spike = G.offsetLine([[0, 0], [10, 0], [0, 0.5]], -1);
  assert.equal(spike.length, 4, 'a very sharp corner is cut off');
});

test('areas grown and shrunk; too far in is nothing', () => {
  close(G.offsetRing(sq, 1), [[-1, -1], [11, -1], [11, 11], [-1, 11]]);
  close(G.offsetRing([...sq].reverse(), 1), [[-1, 11], [11, 11], [11, -1], [-1, -1]]);
  close(G.offsetRing(sq, -2), [[2, 2], [8, 2], [8, 8], [2, 8]]);
  assert.equal(G.offsetRing(sq, -6), null);
  assert.equal(G.offsetRing([[0, 0], [1, 0]], 1), null);
});

test('buffer zones around an area, a line, a point and several shapes', () => {
  assert.equal(area(G.bufferOf([{ kind: 'plots', coords: sq }], 2)), 196);
  const strip = G.bufferOf([{ kind: 'lines', coords: [[0, 0], [10, 0]] }], 1);
  assert.ok(Math.abs(area(strip) - 24) < 1e-9, area(strip));
  const bent = G.bufferOf([{ kind: 'lines', coords: [[0, 0], [10, 0], [10, 10]] }], 1);
  assert.ok(G.pointInRing([10, -0.5], bent) && G.pointInRing([10.5, 10.5], bent) && !G.pointInRing([5, 2], bent));
  assert.ok(Math.abs(area(G.bufferOf([{ kind: 'points', coords: [[0, 0]] }], 1)) - Math.PI) < 0.03);
  const two = G.bufferOf([{ kind: 'plots', coords: sq }, { kind: 'plots', coords: sq.map(([x, y]) => [x + 20, y]) }], 1);
  assert.ok(Math.abs(area(two) - 32 * 12) < 1e-9);
  assert.equal(G.bufferOf([], 1), null);
  assert.equal(G.bufferOf([{ kind: 'plots', coords: sq }], 0), null);
});

test('hull, inside, crossing, convex', () => {
  close(G.convexHull([[0, 0], [5, 5], [10, 0], [10, 10], [0, 10], [3, 2]]), [[0, 0], [10, 0], [10, 10], [0, 10]]);
  assert.deepEqual([G.pointInRing([5, 5], sq), G.pointInRing([10, 5], sq), G.pointInRing([11, 5], sq)], [true, true, false]);
  assert.equal(G.piecesCross([0, 0], [10, 10], [0, 10], [10, 0]), true);
  assert.equal(G.piecesCross([0, 0], [10, 0], [10, 0], [10, 10]), false);
  assert.equal(G.simpleProblem([[0, 0], [10, 10], [10, 0], [0, 10]]), 'Its edges cross.');
  assert.equal(G.simpleProblem(sq), '');
  assert.deepEqual([G.isConvex(sq), G.isConvex([[0, 0], [10, 0], [10, 10], [5, 3], [0, 10]])], [true, false]);
});

test('overlaps: exact for plots, found among many, small touches left out', () => {
  const b = sq.map(([x, y]) => [x + 7, y + 6]);
  assert.ok(Math.abs(G.overlapArea(sq, b) - 12) < 1e-9);
  assert.equal(G.overlapArea(sq, sq.map(([x, y]) => [x + 10, y])), 0);
  const L = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]];
  assert.ok(Math.abs(G.overlapArea(L, [[2, 2], [12, 2], [12, 12], [2, 12]]) - 28) < 1e-9);
  const plots = [];
  for (let i = 0; i < 30; i++) plots.push({ key: i, ring: [[i * 2, 0], [i * 2 + 2, 0], [i * 2 + 2, 8], [i * 2, 8]] });
  assert.deepEqual(G.findOverlaps(plots), [], 'side by side is no overlap');
  plots.push({ key: 'x', ring: [[3, 1], [4.5, 1], [4.5, 2], [3, 2]] });
  const found = G.findOverlaps(plots);
  assert.deepEqual(found.map((o) => [o.a, o.b].sort().join()), ['1,x', '2,x']);
  assert.ok(Math.abs(found[0].area - 1) < 1e-9 && Math.abs(found[1].area - 0.5) < 1e-9);
});

test('against a boundary: inside, crossing, outside', () => {
  const field = [[0, 0], [100, 0], [100, 50], [0, 50]];
  assert.equal(G.against(sq, field), 'inside');
  assert.equal(G.against(sq.map(([x, y]) => [x + 95, y]), field), 'crossing');
  assert.equal(G.against(sq.map(([x, y]) => [x + 200, y]), field), 'outside');
  assert.equal(G.against([[-5, 5], [105, 5]], field, false), 'crossing');
});

test('cutting an area with a line; a line at a point', () => {
  const two = G.splitRing(sq, [5, -3], [5, 20]);
  assert.equal(two.length, 2);
  assert.deepEqual(two.map(area).sort(), [50, 50]);
  assert.equal(G.splitRing(sq, [20, 0], [20, 10]).length, 1, 'a line that misses leaves it whole');
  // a U shape cut across both arms gives three pieces
  const U = [[0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10]];
  const three = G.splitRing(U, [-1, 6], [11, 6]);
  assert.equal(three.length, 3);
  assert.ok(Math.abs(three.map(area).reduce((x, y) => x + y) - area(U)) < 1e-9);
  assert.deepEqual(three.map(area).sort((x, y) => x - y), [12, 12, 48]);
  const [p, q] = G.splitLine([[0, 0], [10, 0], [10, 10]], [10.2, 4]);
  close(p, [[0, 0], [10, 0], [10, 4]]); close(q, [[10, 4], [10, 10]]);
});

test('joining areas that share an edge, and lines that meet', () => {
  const right = [[10, 0], [20, 0], [20, 10], [10, 10]];
  const m = G.mergeRings(sq, right);
  assert.equal(area(m), 200); assert.equal(m.length, 4, 'the corners on the shared edge go');
  // a T-joint: the second area's edge is only part of the first's
  const small = [[10, 2], [14, 2], [14, 6], [10, 6]];
  const t = G.mergeRings(sq, small);
  assert.equal(area(t), 116); assert.equal(t.length, 8);
  assert.equal(G.mergeRings(sq, sq.map(([x, y]) => [x + 30, y])), null);
  const halves = G.splitRing(sq, [4, -1], [4, 11]);
  assert.equal(area(G.mergeRings(halves[0], halves[1])), 100, 'what was cut joins again');
  close(G.joinLines([[0, 0], [5, 0]], [[9, 0], [5, 0]]), [[0, 0], [5, 0], [9, 0]]);
  assert.equal(G.joinLines([[0, 0], [5, 0]], [[6, 0], [9, 0]]), null);
  close(G.joinLines([[0, 0], [5, 0]], [[6, 0], [9, 0]], 2), [[0, 0], [5, 0], [6, 0], [9, 0]]);
});
