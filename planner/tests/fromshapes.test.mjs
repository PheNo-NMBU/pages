// Plots and AB lines back to a trial design (trial/fromshapes.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { foundText, trialFromShapes } from '../trial/fromshapes.js';
import { labelProblems, makeRecord, normalizeDesign, trialFromRecord } from '../trial/record.js';
import { designFromForm, formFromDesign } from '../trial/form.js';
import { newTrialField } from '../trials.js';
import { fieldsFromProject } from '../model.js';
import { readProject } from '../../mgis2x/reader.js';
import { sampleProject } from '../../mgis2x/sample.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/trial-cases.json', import.meta.url))).cases;
const ZONE = 25832;
const placed = (design, angle = 0) => trialFromRecord(design, makeRecord({ zone: ZONE, position: [600000, 6600000], angle, ground: false }));
const read = (t, more = {}) => trialFromShapes({ plots: t.plots, lines: t.lines, columns: ['||', 'ROW', 'COL', 'DATE', 'TIME', 'ID', 'NAME', 'AREA', ...(t.spray ? ['CROP', 'ACTUAL', 'TARGET', 'ACTIVE'] : [])], zone: ZONE, ...more });
const plain = (t) => t.plots.map((f) => ({ coords: f.coords, label: f.label, attrs: {} }));
const furthest = (a, b) => Math.max(...a.map((f, i) => Math.max(...f.coords.map((p, k) => Math.hypot(p[0] - b[i].coords[k][0], p[1] - b[i].coords[k][1])))));

for (const c of cases) test(`a trial made with the MiniGIS rules is read back: ${c.name}`, () => {
  for (const angle of [0, 27.345678, -63.2, 91, 180]) {
    const t = placed({ pattern: c.pattern }, angle), got = read(t), again = trialFromRecord(got.design, got.record);
    assert.deepEqual([got.found.rows, got.found.cols, got.found.missing], [t.pattern.rows, t.pattern.cols, 0]);
    assert.ok(furthest(t.plots, again.plots) < 0.002, `${angle}: ${furthest(t.plots, again.plots)}`);
    assert.deepEqual([got.found.lines.lost, got.found.lines.added, got.found.lines.uneven], [0, 0, 0], `lines at ${angle}: ${JSON.stringify(got.found.lines)}`);
    assert.equal(again.lines.length, t.lines.length);
    assert.equal(got.found.numbered, true);
    assert.deepEqual(got.data.plots, t.spray ? got.data.plots : {});
    assert.equal(got.design.sizes, null);   // sizes can be typed over in the builder
    assert.deepEqual(designFromForm(formFromDesign(got.design)), got.design);
  }
});

const grid = (pattern = {}, more = {}) => normalizeDesign({ pattern: { rows: 4, cols: 6, parcel_width: 1.5, parcel_length: 8, way_width: 2, ...pattern }, ...more });

test('without ROW and COL columns the AB lines, or else the order of the plots, tell which way the rows run', () => {
  const t = placed(grid(), 20);
  for (const lines of [t.lines, []]) {
    const got = read(t, { plots: plain(t), lines, columns: [] });
    assert.deepEqual([got.found.rows, got.found.cols], [4, 6]);
    assert.ok(furthest(t.plots, trialFromRecord(got.design, got.record).plots) < 0.002);
  }
  // the plots listed in another order: the lines still tell, the numbers follow the labels
  const mixed = plain(t).reverse(), got = read(t, { plots: mixed, columns: [] });
  assert.deepEqual([got.found.rows, got.found.cols, got.found.numbered], [4, 6, true]);
  assert.deepEqual(trialFromRecord(got.design, got.record).plots.map((f) => f.label), t.plots.map((f) => f.label));
});

test('numbering rules are found; other labels are kept as they are', () => {
  for (const rule of [{ start: 'tl', by: 'rows', serpentine: true, first: 101, step: 1 }, { start: 'br', by: 'columns', serpentine: false, first: 10, step: 10 }]) {
    const t = placed(grid({}, { numbering: rule }), 33), got = read(t, { plots: plain(t) }), again = trialFromRecord(got.design, got.record, { data: got.data });
    assert.equal(got.found.numbered, true);
    const label = (list, p) => list.find((f) => Math.hypot(f.coords[3][0] - p[0], f.coords[3][1] - p[1]) < 0.01 || Math.hypot(f.coords[1][0] - p[0], f.coords[1][1] - p[1]) < 0.01)?.label;
    for (const f of t.plots) assert.equal(label(again.plots, f.coords[3]), f.label);
  }
  // 101..106, 201..206: a number per row is no rule of the builder, so these stay as labels, without a complaint
  const t = placed(grid()), plots = t.plots.map((f) => ({ ...f, label: String(f.attrs.ROW * 100 + f.attrs.COL) })), got = read(t, { plots });
  assert.deepEqual([got.found.numbered, got.found.labels], [false, 24]);
  const again = trialFromRecord(got.design, got.record, { data: got.data });
  assert.deepEqual(again.plots.map((f) => f.label), plots.map((f) => f.label));
  assert.deepEqual(labelProblems(again), []);
});

test('missing plots become places without a plot, and columns are kept', () => {
  const t = placed(grid(), -12), plots = t.plots.filter((f) => ![2, 9, 24].includes(f.attrs.NUMBER)).map((f, i) => ({ coords: [...f.coords, f.coords[0]], label: f.label, attrs: { ROW: f.attrs.ROW, COL: f.attrs.COL, SORT: `S${i}`, AREA: 99, NAME: '' } }));
  const got = read(t, { plots, columns: ['ROW', 'COL', 'SORT', 'AREA', 'NAME'] });
  assert.deepEqual([got.found.plots, got.found.missing], [21, 3]);
  assert.deepEqual(got.data.columns, ['SORT', 'AREA_1']);   // ROW and COL say the same as the trial's own; this AREA does not
  assert.deepEqual(Object.keys(got.data.plots).filter((k) => got.data.plots[k].removed), ['r1c2', 'r2c3', 'r4c6']);
  assert.deepEqual(got.data.plots.r1c1, { attrs: { SORT: 'S0', AREA_1: 99 } });
  const { field, shapes } = newTrialField('Back', got);
  assert.equal(field.layers[0].count, 21);
  assert.equal(shapes[0].features.filter((f) => !f.removed).length, 21);
});

test('blocks are found as blocks', () => {
  const t = placed(grid({ rows: 9 }, { rows_per_block: 3, block_gap: 1.5 }), 5), got = read(t);
  assert.deepEqual([got.design.rows_per_block, got.design.block_gap, got.design.pattern.way_width], [3, 1.5, 2]);
  assert.deepEqual([got.found.lines.lost, got.found.lines.added], [0, 0]);
});

test('shapes rounded to a centimetre are read with the sizes they were drawn with', () => {
  const t = placed(grid({ rows: 12, cols: 20 }), 41.7), round = (f) => ({ ...f, attrs: {}, coords: f.coords.map((p) => p.map((v) => Math.round(v * 100) / 100)) });
  const got = read(t, { plots: t.plots.map(round), lines: t.lines.map(round), columns: [] }), p = got.design.pattern;
  assert.deepEqual([p.parcel_width, p.parcel_length, p.way_width, p.base_width], [1.5, 8, 2, 0]);
  assert.ok(got.found.off < 0.012);
  assert.equal(got.found.lines.lost, 0);
});

test('what is not one grid of rectangles is refused, naming the plot', () => {
  const t = placed(grid(), 10), change = (i, fn) => plain(t).map((f, k) => (k === i ? { ...f, coords: fn(f.coords) } : f));
  const refuses = (plots, re) => assert.throws(() => read(t, { plots, columns: [] }), (e) => re.test(e.message), re);
  refuses([], /no plots/);
  refuses(change(4, (c) => c.slice(0, 3)), /Plot "5" is not a rectangle/);
  refuses(change(4, (c) => c.map(([x, y]) => [x + 0.3, y])), /plot "5" is 0\.\d\d m away/);
  refuses([...plain(t), { ...plain(t)[0], label: 'twice' }], /Plot "twice" lies on the same place as plot "1"/);
  refuses([...plain(t), ...plain(placed(grid(), 55)).map((f) => ({ ...f, coords: f.coords.map(([x, y]) => [x + 200, y]) }))], /grid|straight|overlap/);
});

test('every field of the MiniGIS sample opens as a trial', () => {
  const items = fieldsFromProject(readProject(sampleProject(), 'sample'), ZONE).filter((x) => x.field.layers[0].kind === 'plots');
  assert.equal(items.length, 4);
  for (const { field, shapes } of items) {
    const got = trialFromShapes({ plots: shapes[0].features, lines: shapes[1].features, columns: field.layers[0].columns, zone: ZONE, name: field.name });
    assert.equal(got.found.plots, shapes[0].features.length);
    assert.equal(got.found.missing, 0);
    assert.ok(got.found.off < 0.002);
    assert.deepEqual([got.found.lines.lost, got.found.numbered], [0, true]);
    assert.deepEqual([got.design.pattern.parcel_width, got.design.pattern.parcel_length, got.design.pattern.base_width, got.design.pattern.way_width], [2, 6, 0.5, 1]);
    const text = foundText(got.found).join(' ');
    assert.match(text, /rows of \d+ plots/); assert.match(text, /Every plot comes out at the same place/); assert.match(text, /ENTRY/);
  }
});
