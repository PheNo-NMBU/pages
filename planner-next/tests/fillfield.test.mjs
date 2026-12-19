import test from 'node:test';
import assert from 'node:assert/strict';
import { fillField, fillFieldBest, largestFreeRectangle, longestSideBearing } from '../fillfield.js';
import { makeRecord, normalizeDesign, pointInPolygon, trialFromRecord } from '../trial/record.js';

const design = normalizeDesign({ pattern: { rows: 2, cols: 2, parcel_width: 1.5, parcel_length: 8, way_width: 2, base_width: 0 } });
const record = makeRecord({ zone: 25832, corner: 'tr', position: [600010, 6600010], angle: 0, ground: false, note: 'keep me' });
const field = [[600000, 6600000], [600100, 6600000], [600100, 6600050], [600000, 6600050]];
const inside = (r, ring) => trialFromRecord(r.design, r.record, { lines: false }).plots.every((f) => f.coords.every((p) => pointInPolygon(p, ring)));

test('the largest free rectangle of squares', () => {
  const g = ['11110', '11110', '01111', '00011'].map((s) => [...s].map((c) => c === '1'));
  assert.deepEqual(largestFreeRectangle(g), { c0: 1, r0: 0, cols: 3, rows: 3 });
  assert.equal(largestFreeRectangle([[false]]), null);
  assert.equal(longestSideBearing(field), 90);
  assert.equal(Math.round(longestSideBearing([[0, 0], [10, 10], [9, 11], [-1, 1]])), 45);
});

test('a rectangular field is filled, the headland stays free', () => {
  const r = fillField(design, record, field, { headland: 5 });
  // 90 m by 40 m free: columns of 1.5 m, rows of 8 m with 2 m ways
  assert.ok(r.cols >= 58 && r.cols <= 60, String(r.cols));
  assert.equal(r.rows, 4);
  assert.equal(r.plots, r.rows * r.cols);
  assert.deepEqual([r.record.corner, r.record.note, r.record.ground, r.record.zone], ['tr', 'keep me', false, 25832]);
  assert.ok(inside(r, [[600005, 6600005], [600095, 6600005], [600095, 6600045], [600005, 6600045]]));
  const none = fillField(design, record, field, { headland: 0 });
  assert.ok(none.plots > r.plots);
});

test('an obstacle is kept clear and the direction can be chosen', () => {
  const pond = [[600040, 6600020], [600060, 6600020], [600060, 6600050], [600040, 6600050]];
  const r = fillField(design, record, field, { headland: 2, obstacles: [pond], clearance: 1 });
  const t = trialFromRecord(r.design, r.record, { lines: false });
  assert.ok(t.plots.every((f) => f.coords.every((p) => !pointInPolygon(p, pond))));
  assert.ok(r.plots > 20);
  const turned = fillField(design, record, field, { headland: 5, bearing: 0 });
  assert.equal(turned.bearing, 0);
  assert.ok(inside(turned, field));
  const best = fillFieldBest(design, record, field, { headland: 5 }, [90, 0]);
  assert.ok(best.plots >= turned.plots && best.plots >= fillField(design, record, field, { headland: 5, bearing: 90 }).plots);
});

test('a slanted field and a field that is too small', () => {
  const slanted = [[0, 0], [70, 70], [50, 90], [-20, 20]].map(([x, y]) => [600000 + x, 6600000 + y]);
  const r = fillField(design, record, slanted, { headland: 3, bearing: longestSideBearing(slanted) });
  assert.ok(r.plots > 100, JSON.stringify(r.problem || r.plots));
  assert.ok(inside(r, slanted));
  assert.match(fillField(design, record, [[0, 0], [3, 0], [3, 3], [0, 3]], {}).problem, /Not even one plot fits/);
  assert.match(fillField(design, record, field, { headland: 30 }).problem, /headland takes the whole field/);
  assert.match(fillField(design, record, null).problem, /outline first/);
});
