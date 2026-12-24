// A stored trial: design + placement record + plot data. Plot shapes are never stored; they are
// worked out here, by the method named METHOD, every time. Pure.
//
// The placement record holds whole numbers only:
//   {method, zone, corner, origin_e_mm, origin_n_mm, bearing_udeg, ground, note, final}
// zone          EPSG code of the UTM zone the numbers are in
// corner        which grid corner the origin is: bl (row 1, column 1), br, tr or tl
// origin_*_mm   that corner's easting and northing, whole millimetres
// bearing_udeg  direction the columns advance in (from column 1 towards the last column),
//               clockwise from grid north, whole micro-degrees, 0 to 359,999,999
// ground        true: typed sizes are metres on the ground (multiplied by the projection's scale
//               factor at the origin); false: metres in the map grid, which is what MiniGIS does

import { tx, locale } from '../../mgis2x/i18n.js';
import { epsgInfo, utmScaleFactor, utmToLonLat } from '../../mgis2x/utm.js';
import { TrialError, build, dimensions, expandValues, normalizePattern, validate } from './design.js';
import { CORNERS, corners, norm, place } from './place.js';
import { normalizeGcp } from './gcp.js';

export const METHOD = 'trial/1';
export const MAX_PLOTS = 20000;
export const START_CORNERS = CORNERS;
export const CATEGORIES = ['research', 'border', 'other'];
export const DEFAULT_NUMBERING = Object.freeze({ start: 'bl', by: 'rows', serpentine: false, first: 1, step: 1 });
const UDEG = 1e6, FULL = 360 * UDEG;

// ---- design: the pattern plus blocks and numbering ------------------------------------------------------

const SIZE_LISTS = ['parcel_widths', 'base_widths', 'parcel_lengths', 'way_widths'];

/** Size lists read from a file, or null: widths and paths per column, lengths and ways per row, metres. */
export function normalizeSizes(sizes) {
  if (!sizes || typeof sizes !== 'object') return null;
  const out = {};
  for (const key of SIZE_LISTS) out[key] = Array.isArray(sizes[key]) && sizes[key].length && sizes[key].every((v) => Number.isFinite(Number(v))) ? sizes[key].map(Number) : null;
  return SIZE_LISTS.some((k) => out[k]) ? out : null;
}

/**
 * A complete design: {pattern, rows_per_block, block_gap, numbering, sizes}. Bad values fall back to
 * defaults. `sizes` is null unless plot data brought its own sizes; those then win over the typed ones.
 */
export function normalizeDesign(d = {}) {
  const n = { ...DEFAULT_NUMBERING, ...(d.numbering || {}) };
  const int = (v, def) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : def);
  return {
    pattern: normalizePattern(d.pattern || {}),
    rows_per_block: Math.max(0, int(d.rows_per_block, 0)),
    block_gap: Number.isFinite(Number(d.block_gap)) ? Math.max(0, Number(d.block_gap)) : 0,
    numbering: {
      start: START_CORNERS.includes(n.start) ? n.start : 'bl', by: n.by === 'columns' ? 'columns' : 'rows',
      serpentine: !!n.serpentine, first: int(n.first, 1), step: int(n.step, 1) || 1,
    },
    sizes: normalizeSizes(d.sizes),
    ...(normalizeGcp(d.gcp) ? { gcp: normalizeGcp(d.gcp) } : {}),
  };
}

/** Block number of a row (from 1); 1 for every row when the design has no blocks. */
export const blockOf = (design, row) => (design.rows_per_block > 0 ? Math.floor((row - 1) / design.rows_per_block) + 1 : 1);

/**
 * The pattern that is built: the design's pattern, with the block gap added to the way after the
 * last row of every block. Blocks are written as a way sequence, so everything else stays one rule.
 */
export function effectivePattern(design) {
  const d = normalizeDesign(design), p = d.pattern;
  if (!(d.rows_per_block > 0 && d.block_gap > 0) || d.rows_per_block >= p.rows) return p;
  const ways = p.use_way_width_pattern && p.way_width_pattern ? expandValues(p.way_width_pattern, p.rows + 1) : Array(p.rows + 1).fill(p.way_width);
  const old = p.use_way_width_pattern ? p.way_width_pattern : null;
  const first = old && old.special_value_active ? old.special_value : ways[0];   // the guidance lines start as before
  for (let r = 1; r <= p.rows; r++) if (r % d.rows_per_block === 0 && r < p.rows) ways[r - 1] += d.block_gap;
  return { ...p, use_way_width_pattern: true, way_width_pattern: { name: 'blocks', counts_and_values: ways.map((value) => ({ count: 1, value, active: true })), special_value_active: true, special_value: first } };
}

export const plotId = (row, col) => `r${row}c${col}`;

/**
 * Plot numbers by one rule. Returns a function (row, col) -> number; rows and columns from 1,
 * row 1 and column 1 at the bl corner.
 * start: the corner numbering begins in; by: 'rows' (along a row, then the next row) or 'columns';
 * serpentine: every second line runs backwards.
 */
export function numbering(rows, cols, rule = DEFAULT_NUMBERING) {
  const { start, by, serpentine, first, step } = { ...DEFAULT_NUMBERING, ...rule };
  const fromTop = start === 'tl' || start === 'tr', fromRight = start === 'br' || start === 'tr';
  return (row, col) => {
    const r = fromTop ? rows - row : row - 1, c = fromRight ? cols - col : col - 1;   // steps from the start corner
    const [line, pos, len] = by === 'columns' ? [c, r, rows] : [r, c, cols];
    return first + step * (line * len + (serpentine && line % 2 === 1 ? len - 1 - pos : pos));
  };
}

// ---- placement record -----------------------------------------------------------------------------------

const mod = (a, n) => ((a % n) + n) % n;
/** Bearing of the column direction (clockwise from north) for a grid turned `angle` degrees counter-clockwise. */
export const bearingOfAngle = (angle) => mod(90 - angle, 360);
export const angleOfBearing = (bearing) => norm(90 - bearing);

/** A record from plain values; lengths rounded to millimetres, the bearing to micro-degrees. */
export function makeRecord({ zone, corner = 'bl', position, angle = 0, ground = true, note = '', final = false }) {
  if (!CORNERS.includes(corner)) throw new TrialError(tx`Unknown corner "${corner}".`);
  return {
    method: METHOD, zone, corner,
    origin_e_mm: Math.round(position[0] * 1000), origin_n_mm: Math.round(position[1] * 1000),
    bearing_udeg: mod(Math.round(bearingOfAngle(angle) * UDEG), FULL),
    ground: !!ground, note: String(note || '').slice(0, 4000), final: !!final,
  };
}

/** The same placement named by another corner (the trial does not move by more than rounding). */
export function recordAtCorner(design, record, corner) {
  const t = trialFromRecord(design, record, { lines: false });
  return { ...makeRecord({ zone: record.zone, corner, position: corners(t)[corner], angle: angleOfBearing(record.bearing_udeg / UDEG), ground: record.ground, note: record.note, final: record.final }), bearing_udeg: record.bearing_udeg };
}

/** Problems of a record, as messages. Empty = fine. */
export function validateRecord(r) {
  const out = [], whole = (v) => Number.isInteger(v);
  if (r?.method !== METHOD) out.push(tx`This trial was placed by "${r?.method}", which this version does not know.`);
  if (epsgInfo(r?.zone)?.kind !== 'utm') out.push(tx('The trial needs a UTM zone.'));
  if (!CORNERS.includes(r?.corner)) out.push(tx('The corner must be bl, br, tr or tl.'));
  if (!whole(r?.origin_e_mm) || !whole(r?.origin_n_mm)) out.push(tx('The origin must be whole millimetres.'));
  if (!whole(r?.bearing_udeg) || r.bearing_udeg < 0 || r.bearing_udeg >= FULL) out.push(tx('The bearing must be between 0 and 359.999999 degrees.'));
  return out;
}

/** Scale factor used for a record: 1 for grid metres. */
export function scaleOf(record) {
  if (!record.ground) return 1;
  const info = epsgInfo(record.zone);
  return info?.kind === 'utm' ? utmScaleFactor(record.origin_e_mm / 1000, record.origin_n_mm / 1000, info.zone, info.south) : 1;
}

/**
 * The trial's shapes from its design and placement record.
 * @param {{lines?: boolean, now?: Date, overrides?: object, data?: object}} opts
 *        overrides: size lists read from a file; data: plot data by id (see applyData)
 * @returns the built trial of design.js, placed, plus {record, scale, design, plots[].id, attrs.NUMBER, attrs.BLOCK}
 */
export function trialFromRecord(design, record, opts = {}) {
  const d = normalizeDesign(design);
  const problems = validateRecord(record);
  if (problems.length) throw new TrialError(problems.join(' '));
  const p = effectivePattern(d);
  if (p.rows * p.cols > MAX_PLOTS) throw new TrialError(tx`A trial can have at most ${MAX_PLOTS.toLocaleString(locale('en'))} plots; this one has ${(p.rows * p.cols).toLocaleString(locale('en'))}.`);
  let t = build(p, [0, 0], opts.overrides || d.sizes || {}, { lines: opts.lines !== false, now: opts.now || null });
  const k = scaleOf(record);
  if (k !== 1) {
    const s = (feats) => feats.map((f) => ({ ...f, coords: f.coords.map(([x, y]) => [x * k, y * k]) }));
    t = { ...t, plots: s(t.plots), lines: s(t.lines), points: s(t.points), size: [t.size[0] * k, t.size[1] * k] };
  }
  t = place(t, [record.origin_e_mm / 1000, record.origin_n_mm / 1000], angleOfBearing(record.bearing_udeg / UDEG), record.corner);
  const number = numbering(p.rows, p.cols, d.numbering);
  t.plots = t.plots.map((f) => {
    const { ROW, COL } = f.attrs, n = number(ROW, COL);
    return { ...f, id: plotId(ROW, COL), label: String(n), attrs: { ...f.attrs, NUMBER: n, BLOCK: blockOf(d, ROW) } };
  });
  t.plotColumns = [...t.plotColumns, 'NUMBER', 'BLOCK'];
  Object.assign(t, { design: d, record, scale: k });
  return opts.data ? applyData(t, opts.data) : t;
}

// ---- plot data ------------------------------------------------------------------------------------------

/**
 * Lay plot data onto a built trial. data = {columns: string[], plots: {[id]: {label?, category?, removed?, attrs?}}}
 * A plot's NAME and map label become its label; removed plots stay in the list, marked, and keep their number.
 */
export function applyData(t, data) {
  const cols = (data.columns || []).filter((c) => !t.plotColumns.includes(c));
  const plots = t.plots.map((f) => {
    const d = data.plots?.[f.id];
    if (!d) return { ...f, category: 'research', removed: false };
    const label = d.label ? String(d.label) : f.label;
    return { ...f, label, category: CATEGORIES.includes(d.category) ? d.category : 'research', removed: !!d.removed,
      attrs: { ...f.attrs, ...(d.attrs || {}), NAME: d.label ? label : f.attrs.NAME } };
  });
  return { ...t, plots, plotColumns: [...t.plotColumns, ...cols] };
}

/**
 * Problems with labels, as {id, message}: 1 to 40 characters, unique within the trial, and a label
 * made only of digits must not be the number of another plot.
 */
export function labelProblems(t) {
  const out = [], seen = new Map(), numbers = new Set(t.plots.map((f) => f.attrs.NUMBER));
  for (const f of t.plots) {
    if (f.removed) continue;
    const l = f.label;
    if (!l || l.length > 40) out.push({ id: f.id, message: tx`Plot ${f.attrs.NUMBER}: a label has 1 to 40 characters.` });
    else if (/^\d+$/.test(l) && Number(l) !== f.attrs.NUMBER && numbers.has(Number(l))) out.push({ id: f.id, message: tx`Plot ${f.attrs.NUMBER}: the label "${l}" is the number of another plot.` });
    if (seen.has(l)) out.push({ id: f.id, message: tx`Plots ${seen.get(l)} and ${f.attrs.NUMBER} share the label "${l}".` });
    else seen.set(l, f.attrs.NUMBER);
  }
  return out;
}

// ---- inset ----------------------------------------------------------------------------------------------

/**
 * Trim (or grow, with negative values) one plot along the trial's own axes, at export.
 * @param {number[][]} c the plot's corners: top-left, top-right, bottom-right, bottom-left
 * @param {{left?: number, right?: number, top?: number, bottom?: number}} by metres per side
 * @returns the new corners, or null when the plot would collapse
 */
export function insetPlot(c, by) {
  const [tl, tr, , bl] = c;
  const w = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]), h = Math.hypot(tl[0] - bl[0], tl[1] - bl[1]);
  const { left = 0, right = 0, top = 0, bottom = 0 } = by;
  if (!(w - left - right > 0.001) || !(h - top - bottom > 0.001)) return null;
  const ux = (tr[0] - tl[0]) / w, uy = (tr[1] - tl[1]) / w, vx = (tl[0] - bl[0]) / h, vy = (tl[1] - bl[1]) / h;
  const at = (a, b) => [bl[0] + a * ux + b * vx, bl[1] + a * uy + b * vy];
  return [at(left, h - top), at(w - right, h - top), at(w - right, bottom), at(left, bottom)];
}

/**
 * The plots as they are exported: removed plots left out, each trimmed.
 * @returns {{plots: object[], summary: string, collapsed: number}}
 */
export function exportPlots(t, by = {}) {
  for (const [side, v] of Object.entries(by)) if (!(Math.abs(v) <= 1)) throw new TrialError(tx`Inset ${side} must be between -1 and 1 m.`);
  const kept = t.plots.filter((f) => !f.removed), plots = [];
  let collapsed = 0;
  const sizes = new Set();
  for (const f of kept) {
    const c = insetPlot(f.coords, by);
    if (!c) { collapsed++; continue; }
    const w = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) / t.scale, h = Math.hypot(c[0][0] - c[3][0], c[0][1] - c[3][1]) / t.scale;
    sizes.add(tx`${w.toFixed(2)} by ${h.toFixed(2)} m`);
    plots.push({ ...f, coords: c });
  }
  if (collapsed && !plots.length) throw new TrialError(tx('The inset is larger than half the plot: no plot would be left.'));
  const size = sizes.size === 1 ? tx`each ${[...sizes][0]}` : tx`${sizes.size} different sizes`;
  return { plots, collapsed, summary: tx`${plots.length} plot${plots.length === 1 ? '' : 's'}, ${size}, ${collapsed ? tx`${collapsed} collapse` : tx('none collapse')}` };
}

// ---- problems shown (never refused) ---------------------------------------------------------------------

const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Is the point inside the polygon (corners in order, not closed)? Points on the edge count as inside. */
export function pointInPolygon([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (Math.abs(cross(poly[i], poly[j], [x, y])) < 1e-9 && x >= Math.min(xi, xj) - 1e-9 && x <= Math.max(xi, xj) + 1e-9 && y >= Math.min(yi, yj) - 1e-9 && y <= Math.max(yi, yj) + 1e-9) return true;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Do two convex shapes share ground? Touching edges do not count. */
export function convexOverlap(a, b) {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], nx = q[1] - p[1], ny = p[0] - q[0];
    let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
    for (const [x, y] of a) { const d = x * nx + y * ny; amin = Math.min(amin, d); amax = Math.max(amax, d); }
    for (const [x, y] of b) { const d = x * nx + y * ny; bmin = Math.min(bmin, d); bmax = Math.max(bmax, d); }
    const eps = 1e-6 * Math.hypot(nx, ny);
    if (amax <= bmin + eps || bmax <= amin + eps) return false;
  }
  return true;
}

export const frameOf = (t) => { const c = corners(t); return [c.bl, c.br, c.tr, c.tl]; };

/**
 * What is wrong with a placed trial, for showing. Each: {kind, message, numbers: up to 50 plot numbers}
 * @param {{outline?: number[][], others?: {name: string, trial: object}[]}} ctx
 *        outline: the polygon marked as the field outline; others: the other placed trials
 */
export function problemsOf(t, ctx = {}) {
  const out = [], live = t.plots.filter((f) => !f.removed);
  const list = (plots) => plots.slice(0, 50).map((f) => f.attrs.NUMBER);
  if (ctx.outline && ctx.outline.length >= 3) {
    const outside = live.filter((f) => !f.coords.every((c) => pointInPolygon(c, ctx.outline)));
    if (outside.length) out.push({ kind: 'outside', message: tx`${outside.length} plot${outside.length === 1 ? ' lies' : 's lie'} outside the field outline.`, numbers: list(outside) });
  }
  const frame = frameOf(t);
  for (const o of ctx.others || []) {
    if (!convexOverlap(frame, frameOf(o.trial))) continue;
    const theirs = o.trial.plots.filter((f) => !f.removed);
    const hit = live.filter((f) => theirs.some((g) => convexOverlap(f.coords, g.coords)));
    if (hit.length) out.push({ kind: 'overlap', message: tx`${hit.length} plot${hit.length === 1 ? '' : 's'} overlap${hit.length === 1 ? 's' : ''} the trial "${o.name}".`, numbers: list(hit) });
  }
  const info = epsgInfo(t.record?.zone);
  if (info?.kind === 'utm') {
    const far = frame.some(([x, y]) => Math.abs(utmToLonLat(x, y, info.zone, info.south)[0] - (info.zone * 6 - 183)) > 9);
    if (far) out.push({ kind: 'far', message: tx('The trial lies far from the centre of its UTM zone; sizes on the ground are less exact there.'), numbers: [] });
  }
  return out;
}

/** Problems of a design that stop it from being built, as messages. */
export function designProblems(design) {
  const d = normalizeDesign(design), p = effectivePattern(d), out = validate(p);
  if (d.sizes && !out.length) {
    try {
      dimensions(p, d.sizes);
      if ([d.sizes.parcel_widths, d.sizes.parcel_lengths].some((l) => l && l.some((v) => !(v > 0)))) out.push(tx('The plot data gives a plot width or length that is not above zero.'));
      if ([d.sizes.base_widths, d.sizes.way_widths].some((l) => l && l.some((v) => v < 0))) out.push(tx('The plot data gives a way or path below zero.'));
    } catch (e) { out.push(tx`The sizes from the plot data do not fit: ${e.message}`); }
  }
  return out;
}
