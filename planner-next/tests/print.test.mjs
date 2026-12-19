import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../print.js';

test('a page at a fixed scale: paper, ground and pixels agree', () => {
  const l = P.layout({ paper: 'A4', landscape: true, scale: 500 });
  assert.deepEqual(l.page, [297, 210]);
  assert.deepEqual(l.mapMm, [277, 152]);
  assert.deepEqual(l.groundM.map((x) => Math.round(x * 1000) / 1000), [138.5, 76]);
  assert.equal(l.dpi, 96);
  assert.deepEqual(l.px, [1047, 574]);
  assert.ok(Math.abs(l.resolution * l.px[0] - l.groundM[0]) < 1e-9);
  const p = P.layout({ paper: 'A3', landscape: false, scale: 1000, dpi: 300 });
  assert.equal(P.layout({ paper: 'A3', landscape: true, scale: 1000 }).dpi, 96);
  assert.deepEqual(p.page, [297, 420]); assert.deepEqual(p.mapMm, [277, 362]);
  assert.ok(Math.max(...p.px) <= 4000 && p.dpi < 300, 'large paper draws fewer dots per inch');
  assert.ok(Math.abs(p.px[1] - 362 / 25.4 * p.dpi) < 1);
});

test('the scale that fits, scale bars, texts', () => {
  assert.equal(P.fitScale(100, 50, [277, 152]), 500);
  assert.equal(P.fitScale(140, 50, [277, 152]), 750);
  assert.equal(P.fitScale(30, 10, [277, 152]), 200);
  assert.equal(P.fitScale(80000, 10, [277, 152]), 290000);
  assert.deepEqual(P.scaleBar(500, 60), { metres: 20, mm: 40, steps: 4 });
  assert.deepEqual(P.scaleBar(1000, 60), { metres: 50, mm: 50, steps: 5 });
  assert.deepEqual(P.scaleBar(200, 60), { metres: 10, mm: 50, steps: 4 });
  assert.equal(P.scaleText(10000), '1:10 000');
  assert.equal(P.barText(20), '20 m'); assert.equal(P.barText(2000), '2 km');
});
