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

test('the checkered square: 50 cm, centred on the point, turned with the field, two dark quarters', async () => {
  const { fieldAngle, gcpTarget, isGcpLayer } = await import('../trial/gcp.js');
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (const angle of [0, 30, -75]) {
    const t = gcpTarget([500010, 6600020], angle);
    t.outline.forEach((p, i) => { assert.ok(Math.abs(d(p, t.outline[(i + 1) % 4]) - 0.5) < 1e-6); assert.ok(Math.abs(d(p, [500010, 6600020]) - Math.SQRT1_2 / 2) < 1e-6); });
    const [a, b] = t.outline;
    assert.ok(Math.abs((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI - angle) < 1e-4);
    assert.equal(t.dark.length, 2);
    for (const q of t.dark) { assert.ok(q.some((p) => d(p, [500010, 6600020]) < 1e-9)); q.forEach((p, i) => assert.ok(Math.abs(d(p, q[(i + 1) % 4]) - 0.25) < 1e-6)); }
  }
  // the direction: from the plots, else from the points themselves (a quarter turn makes no difference to the square)
  const same = (a, b) => { const r = (((a - b) % 90) + 90) % 90; return Math.min(r, 90 - r) < 1e-4; };
  const points = gcpPoints([20, 50], [500000, 6600000], 17, { distance: 2, spacing: 15 }).map((f) => f.coords[0]);
  assert.ok(same(fieldAngle(null, points), 17));
  const c = Math.cos(0.5), s = Math.sin(0.5), plot = [[0, 0], [c * 2, s * 2], [c * 2 - s * 8, s * 2 + c * 8], [-s * 8, c * 8]];
  assert.ok(same(fieldAngle([{ coords: plot }], points), (0.5 * 180) / Math.PI));
  assert.ok(Math.abs(fieldAngle([{ coords: plot }], points) - (0.5 * 180) / Math.PI) < 1e-4, 'the long side lies a quarter turn away: brought back');
  assert.equal(Math.abs(fieldAngle([], [[1, 1]])), 0);
  assert.ok(isGcpLayer({ kind: 'points', name: 'Oats_GCP' }) && isGcpLayer({ kind: 'points', name: 'gcps' }));
  assert.ok(!isGcpLayer({ kind: 'points', name: 'Oats_AB points' }) && !isGcpLayer({ kind: 'plots', name: 'Oats_GCP' }));
});
