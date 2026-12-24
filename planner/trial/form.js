// The builder's form: what was typed <-> a design. Pure, so the rules can be tested without a page.
// There is no basic / advanced switch as in MiniGIS: advanced mode is on when a size is a sequence
// or a path between columns is given, which builds the same shapes.

import { tx } from '../../mgis2x/i18n.js';
import { TrialError, valuesFromText, valuesToText } from './design.js';
import { DEFAULT_NUMBERING, normalizeDesign } from './record.js';

const text = (v) => String(v ?? '').trim();

/** The form values (all text, as typed) that show a design. */
export function formFromDesign(design) {
  const d = normalizeDesign(design), p = d.pattern, adv = p.advanced_mode;
  const size = (fixed, use, pat) => valuesToText(use && pat ? pat : fixed);
  const way = p.use_way_width_pattern ? p.way_width_pattern : null, m = p.machine_pattern;
  return {
    name: p.name, kind: p.irrigation_experiment ? 'spray' : 'plot', rows: String(p.rows), cols: String(p.cols),
    width: size(p.parcel_width, adv && p.use_parcel_width_pattern, p.parcel_width_pattern),
    length: size(p.parcel_length, adv && p.use_parcel_length_pattern, p.parcel_length_pattern),
    way: size(p.way_width, p.use_way_width_pattern, p.way_width_pattern),
    base: size(adv ? p.base_width : 0, adv && p.use_base_width_pattern, p.base_width_pattern),
    firstWay: way && way.special_value_active ? valuesToText(way.special_value) : '',
    machine: !!(p.use_machine_pattern && m), machineName: m ? m.name : '', machineWidth: m ? valuesToText(m.working_width) : '3', sections: m ? String(m.section_count) : '1',
    maint: p.maintenance_ways, maintDistance: valuesToText(p.maintenance_ways_distance_to_parcels), maintInside: p.maintenance_ways_allow_in_parcels,
    runIn: valuesToText(p.irrigation_pre_bed_start), runOut: valuesToText(p.irrigation_pre_bed_end), lane: valuesToText(p.irrigation_distance_to_swath),
    rowsPerBlock: d.rows_per_block ? String(d.rows_per_block) : '', blockGap: d.block_gap ? valuesToText(d.block_gap) : '',
    numbering: { ...d.numbering, first: String(d.numbering.first), step: String(d.numbering.step) },
    gcp: !!d.gcp, gcpDistance: valuesToText(d.gcp ? d.gcp.distance : 2), gcpSpacing: d.gcp?.spacing ? valuesToText(d.gcp.spacing) : '',
  };
}

/**
 * The design a form stands for. Throws TrialError naming the field: err.field is the form key.
 * @returns {{pattern, rows_per_block, block_gap, numbering}}
 */
export function designFromForm(f) {
  const fail = (field, label, msg) => { const e = new TrialError(`${label}: ${msg}`); e.field = field; throw e; };
  const number = (field, label, { whole = false, empty = null } = {}) => {
    const t = text(f[field]);
    if (!t && empty !== null) return empty;
    const ok = whole ? /^[+-]?\d+$/.test(t) : /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(t);
    if (!ok) fail(field, label, whole ? tx('type a whole number.') : tx('type a number.'));
    return Number(t.replace(',', '.'));
  };
  // a size whose default is nothing (a way, a path) may be left empty: that is 0
  const ZERO_WHEN_EMPTY = new Set(['way', 'base']);
  const size = (field, label) => { if (ZERO_WHEN_EMPTY.has(field) && !text(f[field])) return 0; try { return valuesFromText(f[field]); } catch (e) { return fail(field, label, e.message); } };

  const p = { name: text(f.name) || tx('Trial'), irrigation_experiment: f.kind === 'spray', rows: number('rows', tx('Rows'), { whole: true }), cols: number('cols', tx('Columns'), { whole: true }) };
  for (const [field, label, key] of [['width', tx('Plot width'), 'parcel_width'], ['length', tx('Plot length'), 'parcel_length'], ['way', tx('Way between rows'), 'way_width'], ['base', tx('Path between columns'), 'base_width']]) {
    const v = size(field, label);
    if (typeof v === 'object') { p[`use_${key}_pattern`] = true; p[`${key}_pattern`] = v; p[key] = v.counts_and_values[0].value; } else p[key] = v;
  }
  p.advanced_mode = !!(p.use_parcel_width_pattern || p.use_parcel_length_pattern || p.use_base_width_pattern || p.base_width);
  if (text(f.firstWay)) {
    if (!p.use_way_width_pattern) { p.use_way_width_pattern = true; p.way_width_pattern = { name: valuesToText(p.way_width), counts_and_values: [{ count: 1, value: p.way_width, active: true }], special_value_active: false, special_value: 0 }; }
    p.way_width_pattern = { ...p.way_width_pattern, special_value_active: true, special_value: number('firstWay', tx('First line offset'), { empty: 0 }) };
  }
  if (f.machine) {
    p.use_machine_pattern = true;
    p.machine_pattern = { name: text(f.machineName) || 'Machine', working_width: number('machineWidth', tx('Working width')), section_count: number('sections', tx('Sections'), { whole: true }) };
  }
  if (f.maint) {
    p.maintenance_ways = true;
    p.maintenance_ways_distance_to_parcels = number('maintDistance', tx('Distance to plots'), { empty: 0 });
    p.maintenance_ways_allow_in_parcels = !!f.maintInside;
  }
  if (p.irrigation_experiment) {
    p.irrigation_pre_bed_start = number('runIn', tx('Run-in'), { empty: 0 });
    p.irrigation_pre_bed_end = number('runOut', tx('Run-out'), { empty: 0 });
    p.irrigation_distance_to_swath = number('lane', tx('Lane to plots'), { empty: 0 });
  }
  const n = f.numbering || DEFAULT_NUMBERING;
  const design = normalizeDesign({ pattern: p, rows_per_block: number('rowsPerBlock', tx('Rows per block'), { whole: true, empty: 0 }), block_gap: number('blockGap', tx('Gap between blocks'), { empty: 0 }),
    numbering: { ...n, first: Number(text(n.first) || 1), step: Number(text(n.step) || 1) } });
  if (f.gcp) {
    const distance = number('gcpDistance', tx('GCP distance from the plots'), { empty: 0 }), spacing = number('gcpSpacing', tx('Most between GCPs'), { empty: 0 });
    if (distance < 0) fail('gcpDistance', tx('GCP distance from the plots'), tx('type 0 or more.'));
    if (spacing < 0) fail('gcpSpacing', tx('Most between GCPs'), tx('type 0 or more.'));
    design.gcp = { distance, spacing };
  }
  if (design.rows_per_block < 0 || !Number.isFinite(design.numbering.first)) fail('rowsPerBlock', tx('Rows per block'), tx('type a whole number.'));
  return design;
}
