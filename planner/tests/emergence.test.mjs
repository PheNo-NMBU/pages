import test from 'node:test';
import assert from 'node:assert/strict';
import { compareFindings, compareWithPlan, isGreen, plotSamples, tileSampler, tilesFor } from '../emergence.js';

// plots 1.5 m wide and 8 m long, 0.5 m between columns, 2 m between rows; coords TL, TR, BR, BL like a built trial
const plot = (id, col, row) => { const x = col * 2, y = row * 10; return { id, label: id, coords: [[x, y + 8], [x + 1.5, y + 8], [x + 1.5, y], [x, y]] }; };
const plots = [];
for (let r = 0; r < 4; r++) for (let c = 0; c < 10; c++) plots.push(plot(`${r * 10 + c + 1}`, c, r));
const GREEN = [60, 140, 50, 255], SOIL = [120, 95, 80, 255];
// a picture where the sown plots lie `dx`, `dy` from the plan; plants cover 60 % in a fixed pattern; `bare` plots came up thin
const picture = (dx = 0, dy = 0, bare = []) => (x, y) => {
  if (x < -5 || x > 30 || y < -5 || y > 45) return null;
  const X = x - dx, Y = y - dy, col = Math.floor(X / 2), row = Math.floor(Y / 10);
  const inside = X - col * 2 >= 0 && X - col * 2 < 1.5 && Y - row * 10 >= 0 && Y - row * 10 < 8 && col >= 0 && col < 10 && row >= 0 && row < 4;
  if (!inside) return SOIL;
  const id = `${row * 10 + col + 1}`, share = bare.includes(id) ? 0.1 : 0.6;
  const h = Math.sin(Math.floor(X * 50) * 12.9898 + Math.floor(Y * 50) * 78.233) * 43758.5453;
  return h - Math.floor(h) < share ? GREEN : SOIL;
};

test('green is told from soil', () => {
  assert.equal(isGreen(...GREEN), true);
  assert.equal(isGreen(...SOIL), false);
  assert.equal(isGreen(200, 200, 200), false);
  assert.equal(isGreen(5, 9, 4), false);
  assert.equal(plotSamples(plots[0].coords).length, 72);
  assert.ok(plotSamples(plots[0].coords).every(([x, y]) => x > 0.1 && x < 1.4 && y > 0.7 && y < 7.3));
});

test('thin plots are found and a plan that fits is said to fit', () => {
  const r = compareWithPlan(plots, picture(0, 0, ['7', '23']));
  assert.equal(r.measured, 40);
  assert.ok(r.median > 50 && r.median < 70, String(r.median));
  assert.deepEqual(r.thin.map((p) => p.id).sort(), ['23', '7']);
  assert.equal(r.shift, null);
  const text = compareFindings(r).map((f) => f.text).join('\n');
  assert.match(text, /2 plots are thin/);
  assert.match(text, /lie where the plan has them/);
});

test('sowing beside the plan is measured', () => {
  const r = compareWithPlan(plots, picture(0.3, -0.5));
  assert.ok(r.shift, 'a shift is seen');
  assert.ok(Math.abs(r.shift.east - 0.3) <= 0.1 && Math.abs(r.shift.north + 0.5) <= 0.1, JSON.stringify(r.shift));
  assert.match(compareFindings(r).map((f) => f.text).join('\n'), /m east and 0\.\d+ m south of the plan/);
});

test('too little green, and plots outside the picture', () => {
  const soil = compareWithPlan(plots, () => SOIL);
  assert.equal(soil.median, 0);
  assert.deepEqual([soil.thin.length, soil.shift], [0, null]);
  assert.match(soil.notes.join(' '), /Very little green/);
  const far = compareWithPlan(plots, () => null);
  assert.equal(far.measured, 0);
  assert.match(far.notes.join(' '), /does not cover/);
  const part = compareWithPlan([...plots, plot('99', 30, 0)], picture());
  assert.equal(part.outside, 1);
  assert.equal(part.plots.find((p) => p.id === '99').cover, null);
});

test('tiles of a stored picture are picked and read', () => {
  const meta = { width: 4096, height: 4096, tile: 512, levels: [{ cols: 8, rows: 8 }, { cols: 4, rows: 4 }, { cols: 2, rows: 2 }, { cols: 1, rows: 1 }] };
  const geo = { originX: 1000, originY: 5000, resX: 0.01, resY: 0.01 };
  const fine = tilesFor(meta, geo, [1001, 4990, 1011, 4999]);
  assert.deepEqual([fine.level, fine.tiles.length, fine.tiles[0]], [0, 6, [0, 0]]);
  assert.equal(tilesFor(meta, geo, [1000, 4960, 1040, 5000], 20).level, 1);
  assert.equal(tilesFor(meta, geo, [0, 0, 10, 10]), null);
  const data = new Uint8ClampedArray(512 * 512 * 4); data.set([1, 2, 3, 255], (10 * 512 + 20) * 4);
  const s = tileSampler(geo, fine, 512, new Map([['0/0', { data, width: 512, height: 512 }]]));
  assert.deepEqual(s(1000.205, 4999.895), [1, 2, 3, 255]);
  assert.equal(s(1006, 4999), null);
  assert.equal(s(999, 4999), null);
});
