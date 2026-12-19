import test from 'node:test';
import assert from 'node:assert/strict';
import { axesOf, turnPoint } from '../trial/place.js';

test('a trial\'s own directions and turning around any point', () => {
  const c = { bl: [0, 0], br: [0, 10], tr: [-5, 10], tl: [-5, 0] };      // rows run north
  const a = axesOf(c);
  assert.deepEqual(a.along, [0, 1]);
  assert.deepEqual(a.across, [-1, 0]);
  assert.deepEqual(a.centre, [-2.5, 5]);
  const p = turnPoint([0, 10], [0, 0], 90);                              // north turned clockwise goes east
  assert.ok(Math.abs(p[0] - 10) < 1e-9 && Math.abs(p[1]) < 1e-9);
  assert.deepEqual(turnPoint([3, 4], [3, 4], 37), [3, 4]);
});

test('turnParallel turns in place, by the smallest turn, around the anchor or the middle', async () => {
  const { turnParallel, corners: cornersOf } = await import('../trial/place.js');
  const { trialFromRecord, makeRecord } = await import('../trial/record.js');
  const pattern = { name: 'T', rows: 2, cols: 3, parcel_width: 2, parcel_length: 8, way_width: 1 };
  const t = trialFromRecord({ pattern }, makeRecord({ zone: 25832, position: [1000, 2000], angle: 10, ground: false }), { lines: false });
  const was = cornersOf(t).bl;
  // a line at 185 degrees: parallel means 5 degrees, a turn of -5, not 175
  const r = turnParallel(t, [[0, 0], [Math.cos(Math.PI * 185 / 180), Math.sin(Math.PI * 185 / 180)]], { corner: 'bl' });
  assert.ok(Math.abs(r.angle - 5) < 1e-9 && Math.abs(r.by + 5) < 1e-9, JSON.stringify(r.angle));
  assert.ok(Math.hypot(r.position[0] - was[0], r.position[1] - was[1]) < 1e-9, 'the anchor corner stays');
  const c0 = cornersOf(t), m0 = [(c0.bl[0] + c0.tr[0]) / 2, (c0.bl[1] + c0.tr[1]) / 2];
  const m = turnParallel(t, [[0, 0], [0, 1]], { pivot: 'middle', edge: 'left' }), c1 = cornersOf(m.trial), m1 = [(c1.bl[0] + c1.tr[0]) / 2, (c1.bl[1] + c1.tr[1]) / 2];
  assert.ok(Math.hypot(m0[0] - m1[0], m0[1] - m1[1]) < 1e-9, 'the middle stays');
});
