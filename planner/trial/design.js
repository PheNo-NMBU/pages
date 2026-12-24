// A trial design and the shapes it stands for. Pure: no map, no page.
// The same rules as MGIS2X Manager's experiment builder (ops/experiment.py), which follows
// MiniGIS's "Editor parcel experiment"; tests/trial.test.mjs compares both on shared cases.
//
// A design ("pattern") is a plain object with the keys of DEFAULT_PATTERN. It has no position:
// build() makes it as a grid with the bottom-left plot corner at `origin`, rows running west to
// east and row numbers growing northwards. place.js puts it on the map.
// Shapes are the planner's plain features: {coords: [[x, y], ...], label, attrs}; a plot's
// coords are its four corners (top-left, top-right, bottom-right, bottom-left), not closed.

import { tx } from '../../mgis2x/i18n.js';

export class TrialError extends Error {}

export const DESIGN_SCHEMA = 'trial-design';
export const LIMITS = { rows: 10000, cols: 10000, minPlot: 0.01, maxPlot: 10000, maxGap: 10000, maxMachineWidth: 1000, maxSections: 1000 };
export const LINE_WAY = 'way', LINE_BASE = 'base', LINE_MAINTENANCE_WAY = 'maintenance_way', LINE_MAINTENANCE_BASE = 'maintenance_base';
export const PLOT_COLUMNS = ['||', 'ROW', 'COL', 'DATE', 'TIME', 'ID', 'NAME', 'AREA'];
export const SPRAY_COLUMNS = [...PLOT_COLUMNS, 'CROP', 'ACTUAL', 'TARGET', 'ACTIVE'];
export const LINE_COLUMNS = ['||', 'DATE', 'TIME', 'ID', 'NAME', 'LENGTH'];
export const VALUE_KEYS = ['parcel_width', 'parcel_length', 'way_width', 'base_width'];

export const DEFAULT_PATTERN = Object.freeze({
  name: 'Default', advanced_mode: false, rows: 10, cols: 5,
  use_parcel_width_pattern: false, parcel_width: 5, parcel_width_pattern: null,
  use_parcel_length_pattern: false, parcel_length: 5, parcel_length_pattern: null,
  use_way_width_pattern: false, way_width: 2.5, way_width_pattern: null,
  use_base_width_pattern: false, base_width: 0, base_width_pattern: null,
  irrigation_experiment: false, irrigation_pre_bed_start: 0, irrigation_pre_bed_end: 0, irrigation_distance_to_swath: 0,
  use_machine_pattern: false, machine_pattern: null,
  maintenance_ways: false, maintenance_ways_distance_to_parcels: 0, maintenance_ways_allow_in_parcels: false,
});

export const DEFAULT_OPTIONS = Object.freeze({
  lines: true, parcelId: 2100, baseId: 1101, wayId: 1102, maintenanceBaseId: 1103, maintenanceWayId: 1104,
  alleyName: 'Alley', wayName: 'Way', maintenanceName: 'Maintenance', now: null,
});

const num = (v, fallback) => { const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v); return Number.isFinite(n) ? n : fallback; };

function valuesPattern(v) {
  if (!v || typeof v !== 'object' || !Array.isArray(v.counts_and_values)) return null;
  return {
    name: String(v.name ?? ''),
    counts_and_values: v.counts_and_values.map((c) => ({ count: Math.trunc(num(c?.count, 1)), value: num(c?.value, 0), active: c?.active !== false })),
    special_value_active: !!v.special_value_active, special_value: num(v.special_value, 0),
  };
}

/** A complete pattern from any object: unknown keys dropped, bad values replaced by the defaults. */
export function normalizePattern(d = {}) {
  const out = {};
  for (const [k, def] of Object.entries(DEFAULT_PATTERN)) {
    const v = d?.[k];
    if (k === 'machine_pattern') out[k] = v && typeof v === 'object' ? { name: String(v.name ?? ''), working_width: num(v.working_width, 1), section_count: Math.trunc(num(v.section_count, 1)) } : null;
    else if (k.endsWith('_pattern') && !k.startsWith('use_')) out[k] = valuesPattern(v);
    else if (v === undefined || v === null) out[k] = def;
    else if (typeof def === 'boolean') out[k] = !!v;
    else if (k === 'rows' || k === 'cols') out[k] = Math.trunc(num(v, def));
    else if (typeof def === 'number') out[k] = num(v, def);
    else out[k] = String(v);
  }
  return out;
}

/** The first n values of a repeating sequence. */
export function expandValues(pat, n) {
  const seq = [];
  for (const cv of pat.counts_and_values) for (let i = 0; i < Math.max(0, cv.count); i++) seq.push(Number(cv.value));
  if (!seq.length) throw new TrialError(tx`Pattern "${pat.name}" has no values.`);
  return Array.from({ length: n }, (_, i) => seq[i % seq.length]);
}

const fmt = (v) => String(Number(Number(v).toPrecision(6)));

/**
 * A size typed by the user: one number (returned as a number), or a sequence that repeats
 * (returned as a values pattern): "8 4" alternates 8 and 4, "3x1.5 6" is three of 1.5 then 6.
 * A comma is a decimal comma; values are separated by spaces or semicolons.
 */
export function valuesFromText(text, name = '') {
  const parts = String(text ?? '').replace(/;/g, ' ').split(/\s+/).filter(Boolean);
  if (!parts.length) throw new TrialError(tx('Type a size in metres.'));
  const pairs = [];
  for (const part of parts) {
    let count = '1', value = part;
    const low = part.toLowerCase(), i = low.indexOf('x');
    if (i >= 0) { count = low.slice(0, i); value = low.slice(i + 1); }
    if (!/^[+-]?\d+$/.test(count)) throw new TrialError(tx`"${part}": write a repeat as 3x1.5.`);
    const n = Number(count);
    if (n < 1) throw new TrialError(tx`"${part}": the count must be at least 1.`);
    const v = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(value) ? Number(value.replace(',', '.')) : NaN;
    if (!Number.isFinite(v)) throw new TrialError(tx`"${part}" is not a number.`);
    if (v < 0) throw new TrialError(tx`"${part}": sizes cannot be negative.`);
    pairs.push({ count: n, value: v, active: true });
  }
  if (pairs.length === 1 && pairs[0].count === 1) return pairs[0].value;
  const pat = { name: '', counts_and_values: pairs, special_value_active: false, special_value: 0 };
  pat.name = name || valuesToText(pat);
  return pat;
}

export function valuesToText(value) {
  if (value && typeof value === 'object') return value.counts_and_values.map((cv) => (cv.count === 1 ? fmt(cv.value) : `${cv.count}x${fmt(cv.value)}`)).join(' ');
  return fmt(value);
}

export const machineOf = (p) => (p.use_machine_pattern ? p.machine_pattern : null);

/** Plot width a machine dictates: working width / sections, 2 decimals. */
export function requiredPlotWidth(machine) {
  if (machine.section_count < 1) throw new TrialError(tx('The section count must be at least 1.'));
  return Math.round((machine.working_width / machine.section_count) * 100) / 100;
}

/** The width the plots must have when the design's width does not fit its machine, else null. */
export function machineWidthMismatch(p) {
  const m = machineOf(p);
  if (!m || p.advanced_mode) return null;
  const need = requiredPlotWidth(m);
  return Math.abs(p.parcel_width - need) < 1e-9 ? null : need;
}

/** Problems that stop a build, as messages for the user. Empty = fine. */
export function validate(p) {
  const out = [];
  const rng = (label, v, lo, hi) => { if (!(lo <= v && v <= hi)) out.push(tx`${label} must be between ${fmt(lo)} and ${fmt(hi)}.`); };
  const adv = p.advanced_mode;
  rng(tx('Rows'), p.rows, 1, LIMITS.rows);
  rng(tx('Columns'), p.cols, 1, LIMITS.cols);
  if (!(adv && p.use_parcel_width_pattern)) rng(tx('Plot width'), p.parcel_width, LIMITS.minPlot, LIMITS.maxPlot);
  if (!(adv && p.use_parcel_length_pattern)) rng(tx('Plot length'), p.parcel_length, LIMITS.minPlot, LIMITS.maxPlot);
  if (!p.use_way_width_pattern) rng(tx('Way between rows'), p.way_width, 0, LIMITS.maxGap);
  if (adv && !p.use_base_width_pattern) rng(tx('Path between columns'), p.base_width, 0, LIMITS.maxGap);
  for (const [used, pat, label] of [
    [adv && p.use_parcel_width_pattern, p.parcel_width_pattern, tx('plot width')], [adv && p.use_parcel_length_pattern, p.parcel_length_pattern, tx('plot length')],
    [p.use_way_width_pattern, p.way_width_pattern, 'way'], [adv && p.use_base_width_pattern, p.base_width_pattern, 'path']]) {
    if (!used) continue;
    if (!pat) out.push(tx`Give a ${label} sequence.`);
    else if (!pat.counts_and_values.some((cv) => cv.count > 0)) out.push(tx`The ${label} sequence "${pat.name}" has no values.`);
  }
  if (p.irrigation_experiment) {
    rng(tx('Run-in'), p.irrigation_pre_bed_start, 0, LIMITS.maxGap);
    rng(tx('Run-out'), p.irrigation_pre_bed_end, 0, LIMITS.maxGap);
    rng(tx('Lane distance'), p.irrigation_distance_to_swath, 0, LIMITS.maxGap);
  }
  if (p.use_machine_pattern) {
    if (!p.machine_pattern) out.push(tx('Give a machine.'));
    else {
      rng(tx('Machine width'), p.machine_pattern.working_width, 0.01, LIMITS.maxMachineWidth);
      rng(tx('Sections'), p.machine_pattern.section_count, 1, LIMITS.maxSections);
    }
  }
  if (p.maintenance_ways) rng(tx('Distance to plots'), p.maintenance_ways_distance_to_parcels, 0, LIMITS.maxGap);
  return out;
}

/**
 * The four value lists a grid is built from. `overrides` (lists read from a file) win.
 * @returns {{parcel_widths: number[], base_widths: number[], parcel_lengths: number[], way_widths: number[]}}
 *          widths per column; lengths and ways per row plus one spare
 */
export function dimensions(p, overrides = {}) {
  const { rows, cols } = p, adv = p.advanced_mode;
  const resolve = (given, n, usePattern, pat, fixed, label, spare) => {
    if (given && given.length) {
      const vals = given.map(Number);
      if (spare && vals.length === n - 1) vals.push(vals[0]);
      if (vals.length < n) throw new TrialError(tx`${label}: ${vals.length} values given, ${n} needed.`);
      return vals.slice(0, n);
    }
    if (usePattern) {
      if (!pat) throw new TrialError(tx`Give a ${label.toLowerCase()} sequence.`);
      return expandValues(pat, n);
    }
    return Array(n).fill(Number(fixed));
  };
  return {
    parcel_widths: resolve(overrides.parcel_widths, cols, adv && p.use_parcel_width_pattern, p.parcel_width_pattern, p.parcel_width, tx('Plot width'), false),
    base_widths: resolve(overrides.base_widths, cols, adv && p.use_base_width_pattern, p.base_width_pattern, adv ? p.base_width : 0, tx('Path'), false),
    parcel_lengths: resolve(overrides.parcel_lengths, rows + 1, adv && p.use_parcel_length_pattern, p.parcel_length_pattern, p.parcel_length, tx('Plot length'), true),
    way_widths: resolve(overrides.way_widths, rows + 1, p.use_way_width_pattern, p.way_width_pattern, p.way_width, tx('Way'), true),
  };
}

const sum = (a, from, to) => { let s = 0; for (let i = from; i < to; i++) s += a[i]; return s; };
const round2 = (v) => Math.round(v * 100) / 100;
const pad = (n, digits) => String(n).padStart(digits, '0');
const two = (n) => String(n).padStart(2, '0');

/** (width, height) of the plot grid itself, without lines, before turning. */
export function gridSize(p, dims) {
  return [sum(dims.parcel_widths, 0, p.cols) + sum(dims.base_widths, 0, p.cols - 1), sum(dims.parcel_lengths, 0, p.rows) + sum(dims.way_widths, 0, p.rows - 1)];
}

/**
 * Build the plots and lines of a design with its bottom-left plot corner at `origin`, not turned.
 * @returns {{pattern, origin: number[], angle: number, dims, size: number[], spray: boolean,
 *            plots: object[], lines: object[], points: object[], lineTypes: string[], plotColumns: string[], lineColumns: string[]}}
 */
export function build(pattern, origin = [0, 0], overrides = {}, options = {}) {
  const p = normalizePattern(pattern), opt = { ...DEFAULT_OPTIONS, ...options };
  const problems = validate(p);
  if (problems.length) throw new TrialError(problems.join(' '));
  const dims = dimensions(p, overrides);
  const [x0, y0] = [Number(origin[0]), Number(origin[1])];
  const now = opt.now || new Date();
  const date = `${two(now.getDate())}.${two(now.getMonth() + 1)}.${now.getFullYear()}`, time = `${two(now.getHours())}:${two(now.getMinutes())}`;
  const spray = p.irrigation_experiment;
  const t = { pattern: p, origin: [x0, y0], angle: 0, dims, size: gridSize(p, dims), spray, plots: [], lines: [], points: [], lineTypes: [],
    plotColumns: spray ? SPRAY_COLUMNS : PLOT_COLUMNS, lineColumns: LINE_COLUMNS };

  const rowsY = [], colsX = [];
  for (let r = 0, y = y0; r < p.rows; r++) { rowsY.push([y, y + dims.parcel_lengths[r]]); y += dims.parcel_lengths[r] + dims.way_widths[r]; }
  for (let c = 0, x = x0; c < p.cols; c++) { colsX.push([x, x + dims.parcel_widths[c]]); x += dims.parcel_widths[c] + dims.base_widths[c]; }

  const point = (x, y, first = false) => { const f = { coords: [[x, y]], label: '', attrs: {} }; first ? t.points.unshift(f) : t.points.push(f); };
  let number = 0;
  rowsY.forEach(([bottom, top], r) => {
    colsX.forEach(([left, right], c) => {
      number++;
      const attrs = { '||': number, ROW: r + 1, COL: c + 1, DATE: date, TIME: time, ID: opt.parcelId, NAME: null, AREA: round2((right - left) * (top - bottom)) };
      if (spray) Object.assign(attrs, { CROP: null, ACTUAL: null, TARGET: null, ACTIVE: true });
      t.plots.push({ coords: [[left, top], [right, top], [right, bottom], [left, bottom]], label: '', attrs });
    });
    if (spray && opt.lines) { const lx = x0 - p.irrigation_distance_to_swath; point(lx, bottom); point(lx, top); }
  });
  if (!opt.lines) return t;

  const ids = { [LINE_WAY]: opt.wayId, [LINE_BASE]: opt.baseId, [LINE_MAINTENANCE_WAY]: opt.maintenanceWayId, [LINE_MAINTENANCE_BASE]: opt.maintenanceBaseId };
  const add = (a, b, name, type) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!(length > 0)) return;
    t.lines.push({ coords: [a, b], label: name, attrs: { '||': t.lines.length + 1, DATE: date, TIME: time, ID: ids[type], NAME: name, LENGTH: pyRound(length) } });
    t.lineTypes.push(type);
  };
  const { rows, cols } = p;

  if (spray) {   // the lane of a spray trial: two master lines and the lane's end points
    const ax = x0 - p.irrigation_distance_to_swath, ay = y0 - p.irrigation_pre_bed_start;
    const right = x0 + sum(dims.parcel_widths, 0, cols) + sum(dims.base_widths, 0, cols);
    const top = y0 + sum(dims.parcel_lengths, 0, rows) + sum(dims.way_widths, 0, rows - 1) + Math.max(dims.way_widths[rows - 1], p.irrigation_pre_bed_end);
    point(ax, ay, true); point(ax, top);
    add([ax, ay], [ax, top], opt.alleyName, LINE_BASE);
    add([ax, ay], [right, ay], opt.wayName, LINE_WAY);
  } else {       // master lines, one way line per gap, and the alley lines
    const machine = machineOf(p);
    const width = machine ? machine.working_width : 1, sections = machine ? machine.section_count : 1;
    const way = p.use_way_width_pattern ? p.way_width_pattern : null;
    const firstWay = way && way.special_value_active ? way.special_value : dims.way_widths[0];
    const ax = x0 + 0.5 * (machine ? width : dims.parcel_widths[0]), ay = y0 - 0.5 * firstWay;
    const totalW = sum(dims.parcel_widths, 0, cols) + sum(dims.base_widths, 0, cols);
    const rest = cols % sections;
    const right = rest ? x0 + 0.5 * width + totalW - (sum(dims.parcel_widths, cols - rest, cols) + sum(dims.base_widths, cols - rest, cols)) : x0 + totalW;
    const top = y0 + sum(dims.parcel_lengths, 0, rows) + sum(dims.way_widths, 0, rows);
    add([ax, ay], [ax, top], opt.alleyName, LINE_BASE);
    add([ax, ay], [right, ay], opt.wayName, LINE_WAY);
    let digits = String(rows).length;
    for (let n = 0; n <= rows; n++) {
      const y = n === 0 ? ay : rowsY[n - 1][1] + dims.way_widths[n - 1] / 2;
      add([ax, y], [right, y], `${opt.wayName} ${pad(n, digits)}`, LINE_WAY);
    }
    digits = String(cols).length;
    colsX.forEach(([left], c) => {
      if (!machine) { const x = left + 0.5 * dims.parcel_widths[c]; add([x, ay], [x, top], `${opt.alleyName} ${pad(c, digits)}`, LINE_BASE); }
      else if (sections > 1) { if (c % sections === 0) { const x = left + 0.5 * width; add([x, ay], [x, top], `${opt.alleyName} ${pad(c, digits)}`, LINE_BASE); } }
      else for (let k = 0; k < Math.trunc(dims.parcel_widths[c] / width); k++) { const x = left + k * width + 0.5 * width; add([x, ay], [x, top], `${opt.alleyName} ${pad(c, digits)}-${k}`, LINE_BASE); }
    });
  }

  if (p.maintenance_ways) {   // a line at distance d outside every row and column edge
    const d = p.maintenance_ways_distance_to_parcels, allow = p.maintenance_ways_allow_in_parcels;
    const xLo = colsX[0][0] - d, xHi = colsX.at(-1)[1] + d, yLo = rowsY[0][0] - d, yHi = rowsY.at(-1)[1] + d;
    const way = `${opt.maintenanceName}_${opt.wayName}`, alley = `${opt.maintenanceName}_${opt.alleyName}`;
    rowsY.forEach(([bottom, top], r) => {
      if (allow || r === 0 || dims.way_widths[r - 1] >= d) add([xLo, bottom - d], [xHi, bottom - d], `${way} ${r * 2}`, LINE_MAINTENANCE_WAY);
      if (allow || r === rows - 1 || dims.way_widths[r] >= d) add([xLo, top + d], [xHi, top + d], `${way} ${r * 2 + 1}`, LINE_MAINTENANCE_WAY);
    });
    colsX.forEach(([left, right], c) => {
      if (allow || c === 0 || dims.base_widths[c - 1] >= d) add([left - d, yLo], [left - d, yHi], `${alley} ${c * 2}`, LINE_MAINTENANCE_BASE);
      if (allow || c === cols - 1 || dims.base_widths[c] >= d) add([right + d, yLo], [right + d, yHi], `${alley} ${c * 2 + 1}`, LINE_MAINTENANCE_BASE);
    });
  }
  return t;
}

/** Round half to even, as the desktop app does for line lengths. */
function pyRound(v) {
  const f = Math.floor(v), d = v - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

// ---- design files ---------------------------------------------------------------------------------------

/** Designs as a file both this page and MGIS2X Manager read: [{pattern, category, description}] */
export function serializeDesigns(designs, when = new Date()) {
  return JSON.stringify({ schema: DESIGN_SCHEMA, version: 1, saved: when.toISOString(),
    designs: designs.map((d) => ({ category: d.category || '', description: d.description || '', pattern: normalizePattern(d.pattern) })) }, null, 1);
}

/** @returns {{pattern, category: string, description: string}[]} or throws TrialError with a plain message */
export function parseDesigns(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new TrialError(tx('This is not a trial design file.')); }
  if (d?.schema !== DESIGN_SCHEMA || !Array.isArray(d.designs)) throw new TrialError(tx('This is not a trial design file.'));
  if (d.version !== 1) throw new TrialError(tx`This design file is from a newer version (${d.version}).`);
  const out = d.designs.filter((x) => x && typeof x.pattern === 'object' && x.pattern).map((x) => ({ pattern: normalizePattern(x.pattern), category: String(x.category || ''), description: String(x.description || '') }));
  if (!out.length) throw new TrialError(tx('This design file holds no designs.'));
  return out;
}
