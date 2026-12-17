import test from 'node:test';
import assert from 'node:assert/strict';
import { gcpPoints } from '../trial/gcp.js';

const round = (p) => p.coords[0].map((v) => Math.round(v * 1000) / 1000);

test('one GCP outside each corner, equally far from both sides', () => {
  const pts = gcpPoints([10, 20], [100, 200], 0, { distance: 2 });
  assert.deepEqual(pts.map(round), [[98, 198], [112, 198], [112, 222], [98, 222]]);
  assert.equal(pts[0].label, 'GCP 1');
});

test('a side longer than the spacing gets points spread evenly', () => {
  const pts = gcpPoints([10, 40], [0, 0], 0, { distance: 1, spacing: 25 });
  // 12 m sides: corners only; 42 m sides: split in two, one point in the middle
  assert.equal(pts.length, 6);
  assert.deepEqual(round(pts[2]), [11, 20]);
  assert.deepEqual(round(pts[5]), [-1, 20]);
});

test('turned with the trial', () => {
  const [p] = gcpPoints([10, 10], [0, 0], 90, { distance: 1 });
  assert.deepEqual(round(p), [1, -1]);
});

test('none without settings', () => {
  assert.deepEqual(gcpPoints([1, 1], [0, 0], 0, null), []);
  assert.deepEqual(gcpPoints([1, 1], [0, 0], 0, { on: false, distance: 2 }), []);
});

test('a trial with GCPs has a GCP layer, one without has none', async () => {
  const { newTrialField } = await import('../trials.js');
  const { makeRecord } = await import('../trial/record.js');
  const { STARTER_DESIGNS } = await import('../trial/starter.js');
  const rec = makeRecord({ zone: 25832, position: [600000, 6600000], ground: false });
  const plain = newTrialField('T', { design: { pattern: STARTER_DESIGNS[0].pattern }, record: rec });
  assert.ok(!plain.field.layers.some((l) => l.name === 'T_GCP'));
  const withG = newTrialField('T', { design: { pattern: STARTER_DESIGNS[0].pattern, gcp: { distance: 3, spacing: 0 } }, record: rec });
  const i = withG.field.layers.findIndex((l) => l.name === 'T_GCP');
  assert.ok(i > 0);
  assert.equal(withG.shapes[i].features.length, 4);
});
