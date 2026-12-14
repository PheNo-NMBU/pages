import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRecord, trialFromRecord } from '../trial/record.js';
import { distanceToRing, machineFit, trialMeasures } from '../machinefit.js';

const design = { pattern: { name: 'T', rows: 3, cols: 4, parcel_width: 1.5, parcel_length: 8, way_width: 2 }, rows_per_block: 1 };
const t = trialFromRecord(design, makeRecord({ zone: 25832, position: [600000, 6614000], angle: 30, ground: false }));

test('a trial is measured on its shapes, whatever way it is turned', () => {
  const m = trialMeasures(t);
  assert.deepEqual(m.widths, [1.5]);
  assert.deepEqual(m.lengths, [8]);
  assert.deepEqual(m.rowGaps.map((g) => [g.after, Math.round(g.gap * 1000)]), [[1, 2000], [2, 2000]]);
  assert.deepEqual(m.colGaps.map((g) => Math.round(g.gap * 1000)), [0, 0, 0]);
  assert.ok(Math.abs(m.halfLength - 14) < 1e-6);
});

test('widths against passes and sections, ways against the lift distance', () => {
  const texts = (mach, o) => machineFit(t, mach, o).map((f) => `${f.level}: ${f.text}`);
  assert.match(texts({ working_width: '1,5' })[0], /^ok: Plots of 1.50 m are one pass/);
  assert.match(texts({ working_width: 0.75 })[0], /^ok: .* 2 passes of 0.75 m/);
  assert.match(texts({ working_width: 3, sections: 4 })[0], /^ok: .* 2 of the 4 sections \(0.75 m each\)/);
  assert.match(texts({ working_width: 2, sections: 3 })[0], /^warn: .* not a whole number of passes of 2.00 m or of sections of 0.67 m/);
  assert.match(texts({ lift: 2 })[0], /^ok: Every way between rows is at least 2.00 m/);
  assert.match(texts({ lift: 3 })[0], /^warn: The way after row 1 is 2.00 m \(and 1 more are short\); the machine needs 3.00 m/);
  assert.match(texts({ lift: 9 })[1], /^warn: Plots of 8.00 m length are shorter/);
  assert.match(texts({})[0], /^info: Give the working width/);
});

test('headlands against the turning radius, measured to the field outline', () => {
  assert.equal(distanceToRing([5, 5], [0, 1], [[0, 0], [10, 0], [10, 20], [0, 20]]), 15);
  assert.equal(distanceToRing([50, 5], [0, 1], [[0, 0], [10, 0], [10, 20], [0, 20]]), null);
  const flat = trialFromRecord(design, makeRecord({ zone: 25832, position: [100, 100], ground: false }));   // 6 m wide, 28 m long, from (100,100)
  const field = [[90, 88], [120, 88], [120, 140], [90, 140]];
  const out = machineFit(flat, { turning: 5, working_width: 1.5 }, field).filter((f) => /headland/.test(f.text));
  assert.match(out[0].text, /beyond the last row is 12.00 m; turning needs about 10.75 m/);
  assert.equal(out[0].level, 'ok');
  assert.match(out[1].text, /before row 1 is 12.00 m/);
  const tight = machineFit(flat, { turning: 7 }, field).filter((f) => f.level === 'warn');
  assert.equal(tight.length, 2);
  assert.match(machineFit(flat, { turning: 5 }, null)[0].text, /Mark a field outline/);
  assert.match(machineFit(flat, { turning: 5 }, [[0, 0], [10, 0], [10, 10], [0, 10]])[0].text, /not inside the field outline/);
});
