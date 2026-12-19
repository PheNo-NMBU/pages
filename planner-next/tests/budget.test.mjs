import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../budget.js';

const rect = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];

test('plots that fit: a plain field, gaps, headland, turned', () => {
  const r = B.plotsThatFit(rect(100, 30), { length: 10, width: 1.5 });
  assert.equal(r.count, 200); assert.equal(r.columns, 20); assert.equal(r.longest, 10);
  assert.equal(r.sown, 3000); assert.equal(r.share, 1);
  const g = B.plotsThatFit(rect(100, 30), { length: 8, width: 1.5, gapAlong: 2, gapAcross: 0.5 });
  assert.equal(g.count, 10 * 15);
  const h = B.plotsThatFit(rect(100, 30), { length: 10, width: 1.5, headland: 5 });
  assert.equal(h.count, 9 * 13);
  const t = B.plotsThatFit(rect(100, 30), { length: 10, width: 1.5, turn: true });
  assert.equal(t.count, 3 * 66);
  for (const p of r.plots) assert.equal(p.length, 4);
});

test('an odd field: a triangle, a field with a notch, and what does not fit', () => {
  const tri = B.plotsThatFit([[0, 0], [60, 0], [0, 60]], { length: 10, width: 2 });
  assert.ok(tri.count > 60 && tri.count < 90, tri.count);
  const notch = [[0, 0], [40, 0], [40, 20], [25, 20], [25, 8], [15, 8], [15, 20], [0, 20]];
  const n = B.plotsThatFit(notch, { length: 5, width: 2 });
  assert.ok(n.plots.every((p) => !p.some(([x, y]) => x > 15.001 && x < 24.999 && y > 8.001)), 'no plot in the notch');
  assert.equal(n.count, 8 * 4 + 6 * 6);
  assert.equal(B.plotsThatFit(rect(5, 5), { length: 10, width: 2 }).count, 0);
  assert.match(B.plotsThatFit(rect(10, 10), { length: 2, width: 2, headland: 6 }).problem, /headland/);
  assert.match(B.plotsThatFit(rect(10, 10), { length: 0, width: 2 }).problem, /length/);
  assert.match(B.plotsThatFit([[0, 0], [1, 1]], { length: 1, width: 1 }).problem, /three/);
});

test('ground under plots per season', () => {
  const s = B.sownBySeason([{ season: 'A', ring: rect(10, 2) }, { season: 'A', category: 'border', ring: rect(10, 1) }, { season: 'B', category: 'research', ring: rect(2, 2) }]);
  assert.deepEqual(s, [{ season: 'A', plots: 2, area: 30, research: 20, other: 10 }, { season: 'B', plots: 1, area: 4, research: 4, other: 0 }]);
});

test('a rectangle of three taps, and plots aligned to one side or the other', () => {
  const r = B.rectFrom3([0, 0], [40, 0], [17, 10.4]);
  assert.deepEqual(r.map((p) => p.map((x) => Math.round(x * 100) / 100)), [[0, 0], [40, 0], [40, 10.4], [0, 10.4]]);
  assert.equal(B.rectFrom3([0, 0], [0, 0], [1, 1]), null);
  assert.equal(B.rectFrom3([0, 0], [10, 0], [5, 0]), null);
  const o = { length: 10, width: 3, side: [[0, 0], [40, 0]] };
  const first = B.plotsThatFit(r, { ...o, align: 'first' }), second = B.plotsThatFit(r, { ...o, align: 'second' });
  assert.equal(first.count, 12); assert.equal(second.count, 12);
  const minY = (x) => Math.min(...x.plots.flat().map((p) => p[1])), maxY = (x) => Math.max(...x.plots.flat().map((p) => p[1]));
  assert.ok(Math.abs(minY(first)) < 1e-6 && maxY(first) < 10.4 - 1e-6, 'against the first side');
  assert.ok(Math.abs(maxY(second) - 10.4) < 1e-6 && minY(second) > 1e-6, 'against the other side');
});
