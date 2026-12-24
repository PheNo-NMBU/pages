import test from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../trial/design.js';
import { designFromForm, formFromDesign } from '../trial/form.js';
import { trialSummary, trialSvg } from '../trial/preview.js';
import { makeRecord, trialFromRecord } from '../trial/record.js';
import { STARTER_DESIGNS } from '../trial/starter.js';

test('every starter design goes into the form and comes out building the same shapes', () => {
  for (const s of STARTER_DESIGNS) {
    const form = formFromDesign({ pattern: s.pattern });
    for (const v of Object.values(form)) assert.ok(['string', 'boolean', 'object'].includes(typeof v));
    const a = D.build(s.pattern, [0, 0], {}, { now: new Date(0) }), b = D.build(designFromForm(form).pattern, [0, 0], {}, { now: new Date(0) });
    assert.deepEqual(b.plots, a.plots, s.pattern.name);
    assert.deepEqual(b.lines, a.lines, s.pattern.name);
    assert.deepEqual(b.points, a.points, s.pattern.name);
  }
});

test('typed values: sequences switch advanced mode on; blocks and numbering are kept; errors name the field', () => {
  const form = { ...formFromDesign({}), rows: '6', cols: '4', width: '8 4', firstWay: '6', rowsPerBlock: '2', blockGap: '3,5', numbering: { start: 'tl', by: 'columns', serpentine: true, first: '101', step: '1' } };
  const d = designFromForm(form);
  assert.ok(d.pattern.advanced_mode && d.pattern.use_parcel_width_pattern);
  assert.deepEqual([d.rows_per_block, d.block_gap, d.numbering.first, d.numbering.start], [2, 3.5, 101, 'tl']);
  assert.equal(d.pattern.way_width_pattern.special_value, 6);
  assert.deepEqual(formFromDesign(d), { ...form, blockGap: '3.5' });
  for (const [field, value, starts] of [['cols', 'many', 'Columns'], ['width', '1 x', 'Plot width'], ['rows', '2.5', 'Rows'], ['blockGap', 'a', 'Gap between blocks']]) {
    assert.throws(() => designFromForm({ ...form, [field]: value }), (e) => e instanceof D.TrialError && e.field === field && e.message.startsWith(starts));
  }
  const m = designFromForm({ ...formFromDesign({}), machine: true, machineWidth: '3', sections: '2', maint: true, maintDistance: '0,5', kind: 'spray', runIn: '5', runOut: '5', lane: '1.5' });
  assert.deepEqual(m.pattern.machine_pattern, { name: 'Machine', working_width: 3, section_count: 2 });
  assert.ok(m.pattern.maintenance_ways && m.pattern.irrigation_experiment);
  assert.equal(m.pattern.irrigation_distance_to_swath, 1.5);
});

test('drawing and summary', () => {
  const t = trialFromRecord({ pattern: STARTER_DESIGNS[9].pattern }, makeRecord({ zone: 25832, position: [600000, 6614000], angle: 20 }));
  const svg = trialSvg(t, { anchor: 'bl' });
  assert.equal((svg.match(/<polygon/g) || []).length, t.plots.length);
  assert.equal((svg.match(/class="tp-maint"/g) || []).length, t.lineTypes.filter((k) => k.startsWith('maintenance')).length);
  assert.ok(svg.includes('tp-anchor') && svg.includes('tp-alt') && svg.startsWith('<svg') && !svg.includes('NaN'));
  assert.equal(trialSummary(t), '72 plots · 6 rows x 12 columns · 18 x 60.5 m · plot area 864 m² · 35 lines');
  const spray = D.build(STARTER_DESIGNS[10].pattern);
  assert.ok(trialSvg(spray).includes('tp-spray') && trialSvg(spray).includes('tp-point'));
  const big = D.build({ rows: 100, cols: 50 });
  assert.equal((trialSvg(big).match(/<polygon/g) || []).length, 1);
  const marked = { ...t, plots: t.plots.map((f, i) => ({ ...f, removed: i === 0, category: i === 1 ? 'border' : 'research', label: i === 2 ? '<b>' : f.label })) };
  const s2 = trialSvg(marked);
  assert.ok(s2.includes('tp-removed') && s2.includes('tp-border') && !s2.includes('<b>'));
  assert.ok(trialSummary(marked).startsWith('71 plots'));
});

test('an empty cell whose default is nothing is taken as 0', () => {
  const f = formFromDesign({ pattern: { name: 'T', rows: 2, cols: 2, parcel_width: 1.5, parcel_length: 8, way_width: 0.5 } });
  const d = designFromForm({ ...f, way: '', base: '', maint: true, maintDistance: '', kind: 'spray', runIn: '', runOut: ' ', lane: '' });
  assert.equal(d.pattern.way_width, 0);
  assert.equal(d.pattern.maintenance_ways_distance_to_parcels, 0);
  assert.equal(d.pattern.irrigation_pre_bed_start, 0);
  assert.throws(() => designFromForm({ ...f, width: '' }));
});

test('the drawing shows the ground control points where they will lie, and makes room for them', async () => {
  const { designFromForm, formFromDesign } = await import('../trial/form.js');
  const { trialFromRecord, makeRecord } = await import('../trial/record.js');
  const { STARTER_DESIGNS: STARTERS } = await import('../trial/starter.js');
  const { trialGcps } = await import('../trial/preview.js');
  const base = formFromDesign(STARTERS[0]);
  const build = (f) => trialFromRecord(designFromForm(f), makeRecord({ zone: 25832, position: [500000, 6600000], ground: false }));
  const none = build(base);
  assert.equal(trialGcps(none).length, 0);
  assert.ok(!trialSvg(none).includes('tp-gcp'));
  const four = build({ ...base, gcp: true, gcpDistance: '2', gcpSpacing: '' });
  assert.equal(trialGcps(four).length, 4);
  const svg = trialSvg(four);
  assert.equal((svg.match(/class="tp-gcp"/g) || []).length, 4);
  assert.equal((svg.match(/class="tp-gcpnum"/g) || []).length, 4);
  // every mark lies inside the picture, and the plots are drawn smaller than without the marks
  for (const m of svg.matchAll(/class="tp-gcpring" cx="([\d.]+)" cy="([\d.]+)"/g)) assert.ok(+m[1] >= 5 && +m[1] <= 595 && +m[2] >= 5 && +m[2] <= 435, m[0]);
  assert.equal((svg.match(/class="tp-gcpdark"/g) || []).length, 4);
  const more = build({ ...base, gcp: true, gcpDistance: '2', gcpSpacing: '10' });
  assert.ok(trialGcps(more).length > 4);
  assert.equal((trialSvg(more).match(/class="tp-gcp"/g) || []).length, trialGcps(more).length);
  assert.ok(!trialSvg(four, { gcps: false }).includes('tp-gcp'));
});

test('a large trial can be read: faint lines, numbers along the edges, plots told apart, layers hidden on their own', async () => {
  const { axisStep, turnsBetter } = await import('../trial/preview.js');
  const { build } = await import('../trial/design.js');
  assert.deepEqual([[30, 20], [12, 20], [5, 20], [1.2, 20], [0.1, 25]].map(([p, n]) => axisStep(p, n)), [1, 2, 5, 20, 500]);
  const t = build({ rows: 8, cols: 97, parcel_width: 1.65, parcel_length: 5, way_width: 2.2, base_width: 0, maintenance_ways: true, maintenance_ways_distance_to_parcels: 0.5 });
  t.plots.forEach((f, i) => { f.label = String(i + 1); });
  const strength = (svg, cls) => Number(svg.match(new RegExp(`<g opacity="([\\d.]+)" stroke-width="[\\d.]+"><polyline class="${cls}"`))?.[1]);
  const far = trialSvg(t, { width: 560, height: 960 }), near = trialSvg(t, { width: 560, height: 960, view: { k: 8, x: 100, y: 450 } });
  assert.ok(far.includes('tp-thin') && strength(far, 'tp-guide') < 0.2 && strength(near, 'tp-guide') === 1 && !near.includes('tp-thin'));
  assert.ok(!far.includes('tp-num"') && near.includes('tp-num"'));
  assert.ok((near.match(/<polygon/g) || []).length < 300, 'only what is in view is drawn');
  const axis = (svg) => [...svg.slice(svg.indexOf('tp-axis')).matchAll(/<text x="([\d.-]+)" y="([\d.-]+)" text-anchor="(middle|end)"[^>]*>(\d+)</g)].map((m) => ({ x: +m[1], y: +m[2], side: m[3], n: +m[4] }));
  const top = axis(far).filter((a) => a.side === 'middle'), left = axis(far).filter((a) => a.side === 'end');
  assert.deepEqual(left.map((a) => a.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(left[0].y > left[7].y, 'row 1 lies at the bottom');
  assert.ok(top.length > 5 && top.length < 30 && top.every((a, i) => !i || a.x > top[i - 1].x));
  for (const [key, cls] of [['guides', 'tp-guide'], ['maint', 'tp-maint']]) assert.ok(far.includes(`class="${cls}"`) && !trialSvg(t, { [key]: false }).includes(`class="${cls}"`));
  // a quarter turn: the picture is larger, rows and columns change places, row 1 column 1 lies top left
  assert.ok(turnsBetter(t, 560, 960) && !turnsBetter(t, 960, 560));
  const turned = trialSvg(t, { width: 560, height: 960, turned: true, anchor: 'bl' });
  const size = (svg) => Math.abs(axis(svg).filter((a) => a.n === 8)[0][svg === turned ? 'x' : 'y'] - axis(svg).filter((a) => a.n === 1 && a.side === (svg === turned ? 'middle' : 'end'))[0][svg === turned ? 'x' : 'y']);
  assert.ok(size(turned) > size(far) * 1.4);
  assert.deepEqual(axis(turned).filter((a) => a.side === 'middle').map((a) => a.n), [1, 2, 3, 4, 5, 6, 7, 8]);
  const down = axis(turned).filter((a) => a.side === 'end');
  assert.ok(down[0].n === 1 && down[0].y < down.at(-1).y, 'column 1 on top');
  const start = turned.match(/tp-anchor" cx="([\d.]+)" cy="([\d.]+)"/);
  assert.ok(+start[1] < 280 && +start[2] < 480);
});
