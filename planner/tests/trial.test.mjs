import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../trial/design.js';
import * as P from '../trial/place.js';
import { STARTER_DESIGNS } from '../trial/starter.js';

// cases written by MGIS2X Manager's Python code: both must give the same shapes
const CASES = JSON.parse(readFileSync(new URL('./fixtures/trial-cases.json', import.meta.url), 'utf8'));
const NOW = new Date(...[CASES.now[0], CASES.now[1] - 1, ...CASES.now.slice(2)]);
const TOL = 1e-6;
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= TOL, `${what}: ${a} is not ${b}`);
const nearXY = (a, b, what) => { near(a[0], b[0], what + ' x'); near(a[1], b[1], what + ' y'); };

function sameShapes(t, want, name) {
  assert.equal(t.plots.length, want.plotCount, name + ' plot count');
  nearXY(t.origin, want.origin, name + ' origin');
  nearXY(t.size, want.size, name + ' size');
  near(P.norm(t.angle - want.angle), 0, name + ' angle');
  let sx = 0, sy = 0, area = 0;
  for (const f of t.plots) { for (const [x, y] of f.coords) { sx += x; sy += y; } area += f.attrs.AREA; }
  assert.ok(Math.abs(sx - want.plotSum[0]) <= 1e-3 && Math.abs(sy - want.plotSum[1]) <= 1e-3, name + ' plot coordinates');
  near(area, want.plotSum[2], name + ' area');
  for (const w of want.plots) {
    const f = t.plots[w.i];
    assert.equal(f.coords.length, 4);
    f.coords.forEach((c, k) => nearXY(c, w.coords[k], `${name} plot ${w.i} corner ${k}`));
    assert.deepEqual(f.attrs, w.attrs, `${name} plot ${w.i} attributes`);
  }
  assert.equal(t.lines.length, want.lines.length, name + ' line count');
  want.lines.forEach((w, i) => {
    t.lines[i].coords.forEach((c, k) => nearXY(c, w.coords[k], `${name} line ${i} end ${k}`));
    assert.deepEqual(t.lines[i].attrs, w.attrs, `${name} line ${i} attributes`);
    assert.equal(t.lines[i].label, w.attrs.NAME);
  });
  assert.deepEqual(t.lineTypes, want.lineTypes, name + ' line types');
  assert.equal(t.points.length, want.points.length, name + ' point count');
  want.points.forEach((w, i) => nearXY(t.points[i].coords[0], w, `${name} point ${i}`));
}

test('build: every shared case gives the shapes the desktop app gives', () => {
  assert.ok(CASES.cases.length >= 15);
  for (const c of CASES.cases) sameShapes(D.build(c.pattern, [600000, 6600000], {}, { now: NOW }), c.built, c.name);
});

test('starter designs: the desktop set, each builds', () => {
  const names = CASES.cases.map((c) => c.name).filter((n) => !n.startsWith('x '));
  assert.deepEqual(STARTER_DESIGNS.map((d) => d.pattern.name), names);
  for (const d of STARTER_DESIGNS) {
    assert.ok(d.category && d.description);
    assert.deepEqual(D.validate(D.normalizePattern(d.pattern)), []);
    assert.deepEqual(D.normalizePattern(d.pattern), d.pattern, d.pattern.name + ' is already complete');
  }
});

test('place, pivot and line alignment match the desktop app', () => {
  const pattern = CASES.cases.find((c) => c.name === CASES.placedDesign).pattern;
  const base = D.build(pattern, [0, 0], {}, { now: NOW });
  for (const c of CASES.placed) {
    const a = c.args;
    let t, fit = null;
    if (c.name === 'place') t = P.place(base, a.position, a.angle, a.corner);
    else if (c.name === 'pivot') t = P.pivot(P.place(base, a.position, a.angle, a.corner), a.pivot, a.by);
    else if (c.name.startsWith('line')) { fit = P.alignToLine(base, a.line, a.opts); t = fit.trial; }
    else { fit = P.alignToTwoLines(base, a.line1, a.line2, a.toward); t = fit.trial; }
    sameShapes(t, c.result, c.name);
    if (fit) {
      assert.equal(fit.corner, a.corner, c.name);
      nearXY(fit.position, a.position, c.name + ' position');
      near(fit.angle, a.alignAngle, c.name + ' angle');
      if (a.skew !== undefined) near(fit.skew, a.skew, c.name + ' skew');
    }
  }
});

test('a placement is three numbers and makes the same trial again', () => {
  const base = D.build(STARTER_DESIGNS[3].pattern, [0, 0], {}, { now: NOW });
  const moved = P.pivot(P.place(base, [500, 900], 17, 'br'), 'tl', -40);
  for (const corner of P.CORNERS) {
    const where = P.placementOf(moved, corner);
    const again = P.place(base, where.position, where.angle, where.corner);
    moved.plots.forEach((f, i) => f.coords.forEach((c, k) => nearXY(again.plots[i].coords[k], c, `${corner} plot ${i}`)));
  }
  assert.throws(() => P.place(base, [0, 0], 0, 'middle'), D.TrialError);
  assert.throws(() => P.alignToTwoLines(base, [[0, 0], [1, 1]], [[0, 1], [1, 2]]), /parallel/);
  assert.throws(() => P.alignToLine(base, [[3, 3], [3, 3]]), /no length/);
});

test('sizes as text', () => {
  for (const [text, want] of Object.entries(CASES.texts)) {
    const v = D.valuesFromText(text);
    assert.equal(D.valuesToText(v), want.text, text);
    assert.deepEqual(typeof v === 'number' ? v : D.expandValues(v, 7), want.expand, text);
  }
  for (const bad of CASES.badTexts) assert.throws(() => D.valuesFromText(bad), D.TrialError, `"${bad}"`);
});

test('problems are named; a machine that does not fit is reported with the width that does', () => {
  const p = D.normalizePattern({ rows: 0, cols: 3, parcel_width: 0, use_machine_pattern: true });
  const msgs = D.validate(p);
  assert.ok(msgs.some((m) => m.startsWith('Rows')) && msgs.some((m) => m.startsWith('Plot width')) && msgs.includes('Give a machine.'));
  assert.throws(() => D.build(p), D.TrialError);
  const m = D.normalizePattern({ parcel_width: 2, use_machine_pattern: true, machine_pattern: { name: 'Drill', working_width: 3, section_count: 2 } });
  assert.equal(D.machineWidthMismatch(m), 1.5);
  assert.equal(D.machineWidthMismatch({ ...m, parcel_width: 1.5 }), null);
  assert.equal(D.build({ rows: 2, cols: 2 }, [0, 0], {}, { lines: false }).lines.length, 0);
});

test('values read from a file win over the design; a short list is refused', () => {
  const t = D.build({ rows: 2, cols: 3 }, [0, 0], { parcel_widths: [1, 2, 3], parcel_lengths: [4, 6] });
  assert.deepEqual(t.size, [6, 12.5]);
  assert.throws(() => D.build({ rows: 2, cols: 3 }, [0, 0], { parcel_widths: [1, 2] }), /2 values given, 3 needed/);
});

test('design files: written, read back, and other files refused', () => {
  const text = D.serializeDesigns(STARTER_DESIGNS, new Date(0));
  assert.deepEqual(D.parseDesigns(text), STARTER_DESIGNS);
  const loose = D.parseDesigns(JSON.stringify({ schema: 'trial-design', version: 1, designs: [{ pattern: { name: 'Mine', rows: '4', cols: 'x', extra: 1 } }] }));
  assert.equal(loose[0].pattern.rows, 4);
  assert.equal(loose[0].pattern.cols, 5);
  assert.ok(!('extra' in loose[0].pattern));
  for (const bad of ['', '{}', '{"schema":"pheno-planner-workspace"}', '{"schema":"trial-design","version":1,"designs":[]}']) assert.throws(() => D.parseDesigns(bad), D.TrialError);
  assert.throws(() => D.parseDesigns('{"schema":"trial-design","version":2,"designs":[]}'), /newer version/);
});

test('into the corner of two lines: any corner of the trial goes where they meet, inside the same quarter', () => {
  const base = D.build(STARTER_DESIGNS[3].pattern, [0, 0], {}, { now: NOW });
  // a skew corner of a field, rows of either line; the trial must lie in the quarter towards `toward`
  for (const [l1, l2, toward] of [
    [[[0, 0], [10, 0]], [[0, 0], [0, 10]], [5, 5]],
    [[[0, 0], [10, 0]], [[0, 0], [0, 10]], [5, -5]],
    [[[100, 50], [130, 70]], [[100, 50], [80, 80]], [100, 80]],
  ]) {
    for (const corner of P.CORNERS) {
      const fit = P.alignToTwoLines(base, l1, l2, toward, corner), c = P.corners(fit.trial);
      assert.equal(fit.corner, corner);
      assert.ok(Math.hypot(c[corner][0] - fit.position[0], c[corner][1] - fit.position[1]) < 1e-6, `${corner} sits where the lines meet`);
      // the middle of the trial lies in the quarter between the two rays that hold `toward`
      const mid = [(c.bl[0] + c.tr[0]) / 2, (c.bl[1] + c.tr[1]) / 2], cross = P.intersection(l1, l2);
      const side = (line, p) => Math.sign((line[1][0] - line[0][0]) * (p[1] - cross[1]) - (line[1][1] - line[0][1]) * (p[0] - cross[0]));
      assert.equal(side(l1, mid), side(l1, toward), `${corner}: same side of the first line`);
      assert.equal(side(l2, mid), side(l2, toward), `${corner}: same side of the second line`);
      // the rows follow one of the two lines
      const rows = P.bearing(c.bl, c.br), along = P.bearing(...(fit.rowsAlong === 1 ? l1 : l2));
      assert.ok(Math.abs(Math.sin(((rows - along) * Math.PI) / 180)) < 1e-9, `${corner}: rows along line ${fit.rowsAlong}`);
    }
  }
  // without a corner, as before: rows along the first line
  assert.equal(P.alignToTwoLines(base, [[0, 0], [10, 0]], [[0, 0], [0, 10]], [5, 5]).corner, 'bl');
});
