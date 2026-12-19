import test from 'node:test';
import assert from 'node:assert/strict';
import { accuracyNote, guidance, nearest, plotCorners, trialCorners } from '../stakeout.js';
import { makeRecord, normalizeDesign, trialFromRecord } from '../trial/record.js';

const design = normalizeDesign({ pattern: { rows: 2, cols: 3, parcel_width: 1.5, parcel_length: 8, way_width: 2, base_width: 0 } });
const t = trialFromRecord(design, makeRecord({ zone: 25832, position: [600000, 6600000], angle: 0, ground: false }), { lines: false });

test('the points to set out', () => {
  const c = trialCorners(t);
  assert.deepEqual(c.map((x) => x.key), ['bl', 'br', 'tr', 'tl']);
  assert.deepEqual(c[0].at.map(Math.round), [600000, 6600000]);
  assert.deepEqual(c[2].at.map((v) => Math.round(v * 10) / 10), [600004.5, 6600018]);
  const p = plotCorners(t);
  assert.equal(p.length, 16);          // 3 plots side by side share corners: 4 across, 2 rows of 2 ends
  assert.match(p[0].name, /^Corner of plot \d+$/);
  assert.deepEqual(nearest(p, [600001.4, 6600008.3]).at.map((v) => Math.round(v * 10) / 10), [600001.5, 6600008]);
  assert.equal(nearest([], [0, 0]), null);
});

test('the way to a point', () => {
  const g = guidance([100, 100], [103, 104]);
  assert.equal(g.distance, 5);
  assert.equal(g.wind, 'north-east');
  assert.equal(g.text, '5.00 m to go, towards north-east');
  assert.equal(g.parts, '4.00 m north, 3.00 m east');
  assert.equal(guidance([0, 0], [-20, 0]).text, '20.0 m to go, towards west');
  assert.equal(guidance([0, 0], [0.02, 0]).there, true);
  assert.equal(guidance([0, 0], [1, 0], 3).there, true);
  assert.equal(guidance([0, 0], [1, 0], 0.02).there, false);
});

test('what the reported accuracy is good for', () => {
  assert.equal(accuracyNote(0.02).level, 'ok');
  assert.equal(accuracyNote(0.3).level, 'warn');
  assert.match(accuracyNote(4.6).text, /about 4\.6 m.*RTK/);
  assert.equal(accuracyNote(null).level, 'warn');
});
