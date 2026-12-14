import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../trial/design.js';
import * as P from '../trial/place.js';
import * as R from '../trial/record.js';
import { utmScaleFactor } from '../../mgis2x/utm.js';

const near = (a, b, tol = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not ${b}`);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const design = (pattern = {}, extra = {}) => ({ pattern: { rows: 4, cols: 12, parcel_width: 1.5, parcel_length: 8, way_width: 1, ...pattern }, ...extra });
const rec = (over = {}) => R.makeRecord({ zone: 25832, position: [600000, 6614000], angle: 0, ...over });

test('scale factor: published values', () => {
  near(utmScaleFactor(500000, 6600000, 32), 0.9996, 1e-9);
  near(utmScaleFactor(500000, 0, 32), 0.9996, 1e-9);
  near(utmScaleFactor(833978.56, 0, 32), 1.00098106, 1e-8);          // 3 degrees from the central meridian on the equator
  near(utmScaleFactor(320000, 6700000, 32), 1, 1e-5);                // about 180 km out
  near(utmScaleFactor(680000, 6700000, 32), utmScaleFactor(320000, 6700000, 32), 1e-9);
});

test('record: whole numbers only, and the same shapes every time', () => {
  const r = R.makeRecord({ zone: 25832, corner: 'tr', position: [600000.00049, 6614000.0006], angle: 33.33333349 });
  assert.deepEqual(r, { method: 'trial/1', zone: 25832, corner: 'tr', origin_e_mm: 600000000, origin_n_mm: 6614000001, bearing_udeg: 56666667, ground: true, note: '', final: false });
  assert.deepEqual(R.validateRecord(r), []);
  const a = R.trialFromRecord(design(), r, { now: new Date(0) }), b = R.trialFromRecord(design(), JSON.parse(JSON.stringify(r)), { now: new Date(0) });
  assert.deepEqual(a.plots, b.plots);
  assert.equal(a.plots.length, 48);
  assert.equal(new Set(a.plots.map((f) => f.id)).size, 48);
  const c = P.corners(a).tr;
  near(c[0], 600000, 1e-9); near(c[1], 6614000.001, 1e-9);
  assert.ok(R.validateRecord({ ...r, method: 'placement/1' })[0].includes('placement/1'));
  assert.equal(R.validateRecord({ ...r, zone: 4326, origin_e_mm: 1.5, bearing_udeg: 360000000, corner: 'x' }).length, 4);
  assert.throws(() => R.trialFromRecord(design(), { ...r, bearing_udeg: -1 }), D.TrialError);
});

test('bearing: columns advance clockwise from north', () => {
  assert.equal(R.bearingOfAngle(0), 90);
  assert.equal(R.bearingOfAngle(90), 0);
  assert.equal(R.bearingOfAngle(-90), 180);
  assert.equal(R.angleOfBearing(270), 180);
  const t = R.trialFromRecord(design(), rec({ angle: 90, ground: false }));   // bearing 0: column 2 is north of column 1
  const [p1, p2] = [t.plots[0], t.plots[1]].map((f) => f.coords[3]);
  near(p2[0], p1[0]); near(p2[1] - p1[1], 1.5);
});

test('a move east by 10 m changes only the easting, by 10,000', () => {
  const r = rec({ angle: 12.5 });
  const t = R.trialFromRecord(design(), r);
  const moved = R.makeRecord({ zone: 25832, position: [P.corners(t).bl[0] + 10, P.corners(t).bl[1]], angle: R.angleOfBearing(r.bearing_udeg / 1e6) });
  assert.deepEqual(moved, { ...r, origin_e_mm: r.origin_e_mm + 10000 });
});

test('ground metres: a typed 8 m plot measures 8 m on the ground; grid metres give the plain grid', () => {
  for (const position of [[500000, 6614000], [700000, 6614000], [320000, 6700000]]) {
    const r = rec({ position, angle: 20 }), k = utmScaleFactor(position[0], position[1], 32);
    const t = R.trialFromRecord(design(), r);
    near(t.scale, k, 1e-12);
    const c = t.plots[0].coords;
    near(dist(c[0], c[3]) / k, 8, 1e-9, 'length');
    near(dist(c[0], c[1]) / k, 1.5, 1e-9, 'width');
    assert.equal(t.plots[0].attrs.AREA, 12);
    const grid = R.trialFromRecord(design(), { ...r, ground: false });
    assert.equal(grid.scale, 1);
    near(dist(grid.plots[0].coords[0], grid.plots[0].coords[3]), 8, 1e-9);
    const plain = P.place(D.build(design().pattern), position, 20, 'bl');
    grid.plots.forEach((f, i) => f.coords.forEach((p, j) => { near(p[0], plain.plots[i].coords[j][0]); near(p[1], plain.plots[i].coords[j][1]); }));
  }
});

test('the same placement named by another corner does not move the trial', () => {
  const d = design(), r = rec({ angle: -47.25, position: [612345.678, 6612345.678] });
  const t = R.trialFromRecord(d, r);
  for (const corner of P.CORNERS) {
    const r2 = R.recordAtCorner(d, r, corner);
    assert.equal(r2.corner, corner);
    assert.equal(r2.bearing_udeg, r.bearing_udeg);
    const t2 = R.trialFromRecord(d, r2);
    t.plots.forEach((f, i) => f.coords.forEach((p, j) => assert.ok(dist(p, t2.plots[i].coords[j]) < 0.001, `${corner} plot ${i}`)));
  }
});

test('blocks: the gap comes after the last row of each block; the guidance lines start as before', () => {
  const d = design({ rows: 6 }, { rows_per_block: 2, block_gap: 3 });
  const t = R.trialFromRecord(d, rec({ ground: false }));
  assert.deepEqual(t.dims.way_widths.slice(0, 5), [1, 4, 1, 4, 1]);
  assert.equal(t.size[1], 6 * 8 + 1 + 4 + 1 + 4 + 1);
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((r) => R.blockOf(R.normalizeDesign(d), r)), [1, 1, 2, 2, 3, 3]);
  assert.equal(t.plots.at(-1).attrs.BLOCK, 3);
  const plain = R.trialFromRecord(design({ rows: 6 }), rec({ ground: false }));
  assert.deepEqual(t.lines[0].coords[0], plain.lines[0].coords[0]);
  assert.equal(plain.plots[0].attrs.BLOCK, 1);
  // a block gap on top of a way sequence
  const seq = design({ rows: 4, use_way_width_pattern: true, way_width_pattern: D.valuesFromText('1 2') }, { rows_per_block: 2, block_gap: 5 });
  assert.deepEqual(R.trialFromRecord(seq, rec()).dims.way_widths.slice(0, 3), [1, 7, 1]);
  assert.equal(R.effectivePattern(design({}, { rows_per_block: 4, block_gap: 3 })).use_way_width_pattern, false);   // one block: nothing to add
});

test('numbering: start corner, rows or columns first, serpentine, first number and step', () => {
  const grid = (rule) => { const n = R.numbering(2, 3, rule); return [[n(2, 1), n(2, 2), n(2, 3)], [n(1, 1), n(1, 2), n(1, 3)]]; };   // as seen on a map, row 2 on top
  assert.deepEqual(grid(), [[4, 5, 6], [1, 2, 3]]);
  assert.deepEqual(grid({ serpentine: true }), [[6, 5, 4], [1, 2, 3]]);
  assert.deepEqual(grid({ start: 'tl' }), [[1, 2, 3], [4, 5, 6]]);
  assert.deepEqual(grid({ start: 'tr', by: 'columns' }), [[5, 3, 1], [6, 4, 2]]);
  assert.deepEqual(grid({ start: 'br', by: 'columns', serpentine: true }), [[6, 3, 2], [5, 4, 1]]);
  assert.deepEqual(grid({ first: 101, step: 10 }), [[131, 141, 151], [101, 111, 121]]);
  const t = R.trialFromRecord(design({}, { numbering: { start: 'tl', first: 101 } }), rec());
  assert.equal(t.plots[0].id, 'r1c1');
  assert.equal(t.plots[0].attrs.NUMBER, 137);
  assert.equal(t.plots[0].label, '137');
  assert.equal(t.plots[0].attrs['||'], 1);                 // the MiniGIS running number is kept as it is
});

test('plot data: labels, categories and removed plots; no plot is renumbered', () => {
  const data = { columns: ['ENTRY', 'ROW'], plots: { r1c1: { label: 'Check A', attrs: { ENTRY: 'Bjarne' } }, r1c2: { removed: true }, r1c3: { category: 'border' }, r9c9: { label: 'nowhere' } } };
  const t = R.trialFromRecord(design(), rec(), { data });
  assert.deepEqual(t.plotColumns.slice(-3), ['NUMBER', 'BLOCK', 'ENTRY']);
  assert.equal(t.plots[0].label, 'Check A');
  assert.equal(t.plots[0].attrs.NAME, 'Check A');
  assert.equal(t.plots[0].attrs.ENTRY, 'Bjarne');
  assert.ok(t.plots[1].removed);
  assert.equal(t.plots[2].category, 'border');
  assert.deepEqual(t.plots.map((f) => f.attrs.NUMBER), R.trialFromRecord(design(), rec()).plots.map((f) => f.attrs.NUMBER));
  assert.equal(R.exportPlots(t).plots.length, 47);
  assert.deepEqual(R.labelProblems(t), []);
  const bad = R.trialFromRecord(design(), rec(), { data: { plots: { r1c1: { label: '7' }, r1c3: { label: 'X' }, r1c4: { label: 'X' }, r1c5: { label: 'y'.repeat(41) } } } });
  const msgs = R.labelProblems(bad).map((p) => p.message);
  assert.equal(msgs.length, 4);
  assert.ok(msgs[0].includes('number of another plot') && msgs[1].includes('share the label "X"') && msgs[2].includes('1 to 40') && msgs[3].includes('Plots 1 and 7 share the label "7"'));
});

test('inset: per side along the trial\'s own axes, undone by its opposite, refused by name when too large', () => {
  const t = R.trialFromRecord(design(), rec({ angle: 30, ground: false }));
  const out = R.exportPlots(t, { left: 0.1, right: 0.1, top: 0.25, bottom: 0.25 });
  assert.equal(out.summary, '48 plots, each 1.30 by 7.50 m, none collapse');
  const c = out.plots[0].coords, o = t.plots[0].coords;
  near(dist(c[0], c[1]), 1.3); near(dist(c[0], c[3]), 7.5);
  near(dist(c[3], o[3]), Math.hypot(0.1, 0.25));
  const back = R.insetPlot(c, { left: -0.1, right: -0.1, top: -0.25, bottom: -0.25 });
  back.forEach((p, i) => near(dist(p, o[i]), 0, 1e-9));
  assert.equal(R.insetPlot(o, { left: 0.75, right: 0.75 }), null);
  assert.throws(() => R.exportPlots(t, { left: 0.8, right: 0.8 }), /larger than half the plot/);
  assert.throws(() => R.exportPlots(t, { top: 1.5 }), /Inset top must be between -1 and 1 m/);
  assert.equal(R.exportPlots(R.trialFromRecord(design({ advanced_mode: true, use_parcel_length_pattern: true, parcel_length_pattern: D.valuesFromText('8 4') }), rec())).summary, '48 plots, 2 different sizes, none collapse');
});

test('problems are listed, not refused: outside the outline, overlap, far from the zone centre', () => {
  const t = R.trialFromRecord(design(), rec({ ground: false }));        // 18 m wide, 35 m tall at 600000, 6614000
  assert.deepEqual(R.problemsOf(t), []);
  const outline = [[599990, 6613990], [600010, 6613990], [600010, 6614100], [599990, 6614100]];
  const p = R.problemsOf(t, { outline });
  assert.equal(p[0].kind, 'outside');
  assert.equal(p[0].numbers.length, 24);                               // columns 7 to 12 reach past x = 600010, in 4 rows
  assert.deepEqual(R.problemsOf(t, { outline: [[599990, 6613990], [600100, 6613990], [600100, 6614100], [599990, 6614100]] }), []);
  const beside = R.trialFromRecord(design(), rec({ ground: false, position: [600018, 6614000] }));
  assert.deepEqual(R.problemsOf(t, { others: [{ name: 'B', trial: beside }] }), []);              // touching is not overlap
  const over = R.trialFromRecord(design(), rec({ ground: false, position: [600016.5, 6614004], angle: 10 }));
  const o = R.problemsOf(t, { others: [{ name: 'B', trial: over }] });
  assert.equal(o[0].kind, 'overlap');
  assert.ok(o[0].message.includes('"B"') && o[0].numbers.length >= 1 && o[0].numbers.length < 48);
  assert.equal(R.problemsOf(R.trialFromRecord(design(), rec({ position: [1150000, 6614000] })))[0].kind, 'far');
  assert.ok(R.pointInPolygon([1, 0], [[0, 0], [2, 0], [2, 2], [0, 2]]) && !R.pointInPolygon([3, 1], [[0, 0], [2, 0], [2, 2], [0, 2]]));
});

test('limits and designs that cannot be built', () => {
  assert.throws(() => R.trialFromRecord(design({ rows: 200, cols: 101 }), rec()), /at most 20,000 plots/);
  assert.ok(R.designProblems(design({ parcel_width: 0 }))[0].startsWith('Plot width'));
  assert.deepEqual(R.normalizeDesign({ rows_per_block: 'x', block_gap: -2, numbering: { start: 'zz', step: 0 } }).numbering, R.DEFAULT_NUMBERING);
});
