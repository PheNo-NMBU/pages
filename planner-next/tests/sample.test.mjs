import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleBoundaryGeoJSON, sampleGuide, sampleTrial, SAMPLE_ZONE } from '../sample.js';
import { parseGeoJSON } from '../importers.js';
import { newTrialField } from '../trials.js';
import { trialFromRecord, applyData, pointInPolygon } from '../trial/record.js';

test('sample: the boundary is one polygon in the sample zone', () => {
  const p = parseGeoJSON(sampleBoundaryGeoJSON(), 'b');
  assert.equal(p.epsg, SAMPLE_ZONE);
  assert.equal(p.layers.length, 1);
  assert.equal(p.layers[0].kind, 'plots');
  assert.equal(p.layers[0].features.length, 1);
});

test('sample: the trial has every variety once in each replicate and lies inside the boundary', () => {
  const s = sampleTrial();
  const made = newTrialField(s.name, { design: s.design, data: s.data, record: s.record });
  assert.ok(made.field.trial);
  const t = applyData(trialFromRecord(made.field.trial.design, s.record), s.data);
  assert.equal(t.plots.length, 80);
  for (let r = 1; r <= 4; r++) assert.equal(new Set(t.plots.filter((p) => p.id.startsWith(`r${r}c`)).map((p) => p.attrs.VARIETY)).size, 20);
  const ring = parseGeoJSON(sampleBoundaryGeoJSON(), 'b').layers[0].features[0].coords;
  for (const p of t.plots) for (const c of p.coords) assert.ok(pointInPolygon(c, ring), `plot ${p.id} is inside`);
});

test('sample: the guide line runs along the south edge', () => {
  const g = sampleGuide();
  assert.equal(g.a[1], g.b[1]);
  assert.ok(g.b[0] > g.a[0]);
});
