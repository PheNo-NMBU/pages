// A trial design from plots that are already drawn: the way back from an imported field (a layer of
// plots and its AB lines, as MiniGIS writes them) to the design, placement and plot data the trial
// builder works with. Pure.
//
// The result is always checked: the trial is built again from what was found and compared with the
// plots it came from. Plots that are not one grid are refused, with a reason that names the plot.
// Sizes are metres of the map grid (`ground: false`), which is what MiniGIS uses.

import { tx, logged, locale } from '../../mgis2x/i18n.js';
import { SPRAY_COLUMNS, TrialError, build, normalizePattern } from './design.js';
import { MAX_PLOTS, DEFAULT_NUMBERING, effectivePattern, makeRecord, normalizeDesign, numbering, plotId, trialFromRecord } from './record.js';
import { CORNERS, norm } from './place.js';

/** A plot whose corner lies further than this (metres) from the rebuilt grid stops the reading. */
export const MAX_OFF = 0.1;
/** An AB line within this many metres sideways of a built line is the same line. */
const SAME_LINE = 0.05;
/** Columns the trial makes itself: never carried over, or only (as NAME_1) when they say something else. */
const DROPPED = new Set(['||', 'DATE', 'TIME', 'ID']);
const OWN = new Set(['ROW', 'COL', 'AREA', 'NUMBER', 'BLOCK', 'NAME']);
const NO_GRID = tx('The plots do not lie in straight rows and columns, or they are more than one trial.');
const LABEL_COLUMNS = ['NAME', 'PLOT', 'PLOT_ID', 'PLOTID', 'LABEL'];

const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;
const median = (list) => { const a = [...list].sort((x, y) => x - y), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };
const mean = (list) => list.reduce((s, v) => s + v, 0) / list.length;
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());

/** The corners of a ring: the closing point and points on a straight side left out. */
function cornersOf(coords) {
  let ring = coords.map((p) => [Number(p[0]), Number(p[1])]);
  ring = ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.001; });
  while (ring.length > 4) {
    let best = -1, least = 0.02;
    ring.forEach((p, i) => {
      const a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const off = l ? Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l : 0;
      if (off < least) { least = off; best = i; }
    });
    if (best < 0) break;
    ring.splice(best, 1);
  }
  return ring;
}

const turned = ([x, y], [ox, oy], angle) => { const c = Math.cos(rad(angle)), s = Math.sin(rad(angle)), dx = x - ox, dy = y - oy; return [dx * c + dy * s, dy * c - dx * s]; };

/** The direction of the plots' sides in degrees, 0 to 90: long sides count more. */
function sideAngle(rings) {
  let c = 0, s = 0;
  for (const r of rings) r.forEach((p, i) => {
    const q = r[(i + 1) % r.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]), a = 4 * Math.atan2(q[1] - p[1], q[0] - p[0]);
    c += l * Math.cos(a); s += l * Math.sin(a);
  });
  return deg(Math.atan2(s, c) / 4);
}

/** Sort intervals [low, high] into the lines of a grid: which line each is on, and the lines' median edges. */
function linesOf(spans) {
  const size = Math.min(...spans.map(([a, b]) => b - a)), order = spans.map((_, i) => i), mid = ([a, b]) => (a + b) / 2;
  order.sort((i, j) => mid(spans[i]) - mid(spans[j]));
  const at = Array(spans.length), members = [];
  order.forEach((i, k) => {
    if (!k || mid(spans[i]) - mid(spans[order[k - 1]]) > 0.3 * size) members.push([]);
    members.at(-1).push(i); at[i] = members.length - 1;
  });
  const edges = members.map((m) => [median(m.map((i) => spans[i][0])), median(m.map((i) => spans[i][1]))]);
  let spread = 0;
  spans.forEach((s, i) => { const e = edges[at[i]]; spread = Math.max(spread, Math.abs(s[0] - e[0]), Math.abs(s[1] - e[1])); });
  return { at, edges, spread };
}

function gridAt(rings, origin, angle) {
  const local = rings.map((r) => r.map((p) => turned(p, origin, angle)));
  const span = (k) => local.map((r) => [Math.min(...r.map((p) => p[k])), Math.max(...r.map((p) => p[k]))]);
  const x = span(0), y = span(1);
  return { angle, x, y, cols: linesOf(x), rows: linesOf(y) };
}

/** What is left to turn: how far the middles of the plots drift along their own rows and columns, in degrees. */
function drift(g) {
  let up = 0, down = 0;
  const add = (lines, along, across, sign) => {
    const groups = new Map();
    lines.at.forEach((k, i) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push([mean(along[i]), mean(across[i])]); });
    for (const list of groups.values()) {
      const ma = mean(list.map((p) => p[0])), mb = mean(list.map((p) => p[1]));
      for (const [a, b] of list) { up += sign * (a - ma) * (b - mb); down += (a - ma) ** 2; }
    }
  };
  add(g.rows, g.x, g.y, 1); add(g.cols, g.y, g.x, -1);
  return down > 0 ? deg(Math.atan(up / down)) : 0;
}

const correlation = (a, b) => {
  const ma = mean(a), mb = mean(b);
  let ab = 0, aa = 0, bb = 0;
  a.forEach((v, i) => { ab += (v - ma) * (b[i] - mb); aa += (v - ma) ** 2; bb += (b[i] - mb) ** 2; });
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
};

/**
 * Which way the rows run: a grid can be read from four sides. In this order: the ROW and COL columns
 * MiniGIS writes; the AB lines, which run across the rows; the order the plots are listed in. The side
 * is then the one where the first plot lies at row 1, column 1, or else the one whose rows go north.
 */
function readFrom(angle, rings, features, labels, lines) {
  const mids = rings.map((r) => [mean(r.map((p) => p[0])), mean(r.map((p) => p[1]))]), sides = [0, 90, 180, 270].map((q) => norm(angle + q));
  const seen = (a) => { const at = mids.map((m) => turned(m, mids[0], a)); return [at.map((p) => p[0]), at.map((p) => p[1])]; };
  const column = (key) => { const list = features.map((f) => Number(f.attrs?.[key] ?? NaN)); return list.every(Number.isInteger) ? list : null; };
  const row = column('ROW'), col = column('COL');
  if (row && col && rings.length > 1) {
    const scored = sides.map((a) => { const [x, y] = seen(a), c = correlation(col, x), r = correlation(row, y); return { a, score: c + 0.9 * r, sure: Math.max(Math.abs(c), Math.abs(r)) > 0.98 }; }).sort((p, q) => q.score - p.score);
    if (scored[0].sure) return scored[0].a;
  }
  const along = (dx, dy, a) => Math.abs(Math.cos(Math.atan2(dy, dx) - rad(a))) > 0.996;   // within 5 degrees
  let first = null;
  const named = (re) => lines.filter((f) => re.test(`${text(f.label)} ${text(f.attrs?.NAME)}`) && !/maint/i.test(`${text(f.label)} ${text(f.attrs?.NAME)}`));
  const alleys = named(/alley/i), drive = alleys.length ? alleys : lines;
  if (drive.length) {
    const count = (a) => drive.filter(({ coords }) => along(coords.at(-1)[0] - coords[0][0], coords.at(-1)[1] - coords[0][1], a)).length;
    const [c0, c1] = [count(sides[0]), count(sides[1])];
    if (Math.max(c0, c1) >= 0.8 * drive.length) first = c0 > c1 ? 1 : 0;   // the rows run across the lines
  }
  if (first === null) {
    let k = 0;
    for (let i = 1; i < mids.length; i++) { const [dx, dy] = turned(mids[i], mids[i - 1], sides[0]); k += Math.abs(dx) >= Math.abs(dy) ? 1 : -1; }
    first = k >= 0 ? 0 : 1;
  }
  const numbers = labels.map((l) => (/^\d+$/.test(l) ? Number(l) : NaN)), start = numbers.every(Number.isFinite) ? numbers.indexOf(Math.min(...numbers)) : 0;
  const two = [sides[first], sides[first + 2]];
  const atStart = (a) => { const [x, y] = seen(a), near = (l) => l[start] - Math.min(...l) < 0.5 * 0.01 * (Math.max(...l) - Math.min(...l)) + 0.05; return near(x) && near(y); };
  return two.find(atStart) ?? two.find((a) => a > -90 && a <= 90) ?? two[0];
}

// ---- sizes ----------------------------------------------------------------------------------------------

/** A size as it was typed: rounded to centimetres, else millimetres, when that changes nothing over `n` plots. */
function nice(v, n, spread) {
  for (const d of [2, 3, 4]) { const r = Number(v.toFixed(d)); if (Math.abs(r - v) <= Math.max(0.002 / n, spread / 2)) return r; }
  return Number(v.toFixed(6));
}

/** Nearly equal values made equal. */
function alike(values, spread) {
  const tol = Math.max(0.003, Math.min(0.03, 3 * spread)), groups = [];
  for (const v of [...values].sort((a, b) => a - b)) { const g = groups.at(-1); if (g && v - g[0] <= tol) g.push(v); else groups.push([v]); }
  const made = groups.map((g) => [g[0], g.at(-1), Math.max(0, nice(mean(g), values.length, spread))]);
  return values.map((v) => made.find(([a, b]) => v >= a && v <= b)[2]);
}

/** The shortest list that repeats to `values`. */
function period(values) {
  for (let k = 1; k < values.length; k++) if (values.every((v, i) => v === values[i % k])) return values.slice(0, k);
  return values;
}

/** Set a size of the pattern: one number, or a sequence that repeats. */
function setSize(p, key, list) {
  p[key] = list[0];
  if (list.length === 1) return;
  const runs = [];
  for (const value of list) { if (runs.at(-1)?.value === value) runs.at(-1).count++; else runs.push({ count: 1, value, active: true }); }
  p[`use_${key}_pattern`] = true;
  p[`${key}_pattern`] = { name: runs.map((r) => (r.count > 1 ? `${r.count}x${r.value}` : r.value)).join(' '), counts_and_values: runs, special_value_active: false, special_value: 0 };
}

// ---- lines ----------------------------------------------------------------------------------------------

/** Compare drawn lines with built ones, both in the grid's own axes. */
function compareLines(drawn, built) {
  const flat = (l) => Math.abs(l[1][0] - l[0][0]) >= Math.abs(l[1][1] - l[0][1]) ? 1 : 0;   // the axis it does not run along
  const same = (a, b) => {
    const k = flat(a), j = 1 - k;
    if (flat(b) !== k || Math.abs(a[0][k] - b[0][k]) > SAME_LINE || Math.abs(a[1][k] - b[1][k]) > SAME_LINE) return null;
    const [a0, a1] = [a[0][j], a[1][j]].sort((x, y) => x - y), [b0, b1] = [b[0][j], b[1][j]].sort((x, y) => x - y);
    return a1 < b0 || b1 < a0 ? null : Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1));
  };
  const ends = drawn.map((a) => { const d = built.map((b) => same(a, b)).filter((v) => v !== null); return d.length ? Math.min(...d) : null; });
  const lost = ends.filter((e) => e === null).length, added = built.filter((b) => !drawn.some((a) => same(a, b) !== null)).length;
  return { lost, added, uneven: ends.filter((e) => e !== null && e > SAME_LINE).length };
}

/**
 * What the AB lines say about the design: where the first line lies, the machine, maintenance lines or
 * a spray lane. Several designs are built and the one whose lines fit best is taken; without lines, or
 * when nothing fits, the plain design stays.
 */
function fitLines(base, drawn, size, sprayColumns) {
  const [w, h] = size, tall = drawn.filter((l) => Math.abs(l[1][1] - l[0][1]) > Math.abs(l[1][0] - l[0][0]));
  const xs = tall.map((l) => (l[0][0] + l[1][0]) / 2).sort((a, b) => a - b), low = (l) => Math.min(l[0][1], l[1][1]), high = (l) => Math.max(l[0][1], l[1][1]);
  const inside = tall.filter((l) => { const x = (l[0][0] + l[1][0]) / 2; return x > 0 && x < w; });
    // lines beside the plots: maintenance lines at their distance, or the lane of a spray trial
  const beside = xs.filter((x) => x < -0.01).filter((x, i, list) => !i || x - list[i - 1] > SAME_LINE).slice(0, 2);
  const care = [{}];
  for (const x of beside) for (const allow of [false, true]) care.push({ maintenance_ways: true, maintenance_ways_distance_to_parcels: Number((-x).toFixed(3)), maintenance_ways_allow_in_parcels: allow });
  const heads = [];
  if (sprayColumns && xs.length && xs[0] <= 0.001) {
    const lane = tall.find((l) => Math.abs((l[0][0] + l[1][0]) / 2 - xs[0]) < 1e-6), r3 = (v) => Math.max(0, Number(v.toFixed(3)));
    heads.push({ ...base, irrigation_experiment: true, irrigation_distance_to_swath: r3(-xs[0]), irrigation_pre_bed_start: r3(-low(lane)), irrigation_pre_bed_end: r3(high(lane) - h) });
  }
  // the first way line lies half a way below the plots
  const ways = [base];
  if (inside.length) {
    const first = Math.max(0, Number((-2 * median(inside.map(low))).toFixed(3))), now = base.use_way_width_pattern ? base.way_width_pattern.counts_and_values[0].value : base.way_width;
    if (first <= 1000 && Math.abs(first - now) > 0.003) {
      const seq = base.use_way_width_pattern ? base.way_width_pattern : { name: String(base.way_width), counts_and_values: [{ count: 1, value: base.way_width, active: true }] };
      ways.unshift({ ...base, use_way_width_pattern: true, way_width_pattern: { ...seq, special_value_active: true, special_value: first } });
    }
  }
  // the first alley line lies half a machine from the first plot's side
  const machines = [{}], span = inside.length ? 2 * Math.min(...inside.map((l) => (l[0][0] + l[1][0]) / 2)) : 0;
  if (span > 0.01) {
    const width = Number(span.toFixed(3)), plots = Math.round(width / base.parcel_width), places = xs.filter((x, i) => x > 0 && (!i || x - xs[i - 1] > SAME_LINE)).length;
    const passes = Array.from({ length: base.cols }, (_, i) => i + 1).filter((n) => Math.ceil(base.cols / n) === places);
    for (const n of new Set([1, plots, plots - 1, plots + 1, ...passes.slice(0, 3)])) if (n >= 1) machines.push({ use_machine_pattern: true, machine_pattern: { name: `Machine ${width} m`, working_width: width, section_count: n } });
  }
  for (const way of ways) for (const m of machines) heads.push({ ...way, ...m });
  const candidates = heads.flatMap((head) => care.map((c) => ({ ...head, ...c })));
  let best = null;
  for (const p of candidates) {
    let found;
    try { found = compareLines(drawn, build(effectivePattern({ pattern: p, rows_per_block: base.block?.rows, block_gap: base.block?.gap })).lines.map((l) => l.coords)); } catch { continue; }
    const score = found.lost * 10 + found.added + found.uneven * 0.5;
    if (!best || score < best.score - 1e-9) best = { p, score, ...found };
  }
  return best;
}

// ---- labels and columns ---------------------------------------------------------------------------------

/** The numbering rule all labels follow, or null. cells: [{row, col, label}] */
function numberingOf(cells, rows, cols) {
  if (!cells.length || !cells.every((c) => /^(0|[1-9]\d*)$/.test(c.label))) return null;
  for (const by of ['rows', 'columns']) for (const serpentine of [false, true]) for (const start of CORNERS) {
    const step0 = numbering(rows, cols, { start, by, serpentine, first: 0, step: 1 }), places = cells.map((c) => [step0(c.row, c.col), Number(c.label)]);
    const a = places[0], b = places.find((p) => p[0] !== a[0]), step = b ? (b[1] - a[1]) / (b[0] - a[0]) : 1, first = a[1] - step * a[0];
    if (step > 0 && Number.isInteger(step) && Number.isInteger(first) && places.every(([k, n]) => first + step * k === n)) return { start, by, serpentine, first, step };
  }
  return null;
}

/**
 * Read plots, and the AB lines beside them, as a trial.
 * @param {{plots: {coords, label?, attrs?}[], lines?: {coords, label?, attrs?}[], columns?: string[], zone: number, name?: string}} from
 *        coordinates in the UTM zone `zone` (an EPSG code), metres
 * @returns {{design, record, data, found: {rows, cols, plots, missing, off, numbered, labels, columns: string[],
 *            lines: {total, lost, added, uneven}}}}
 *          off: the largest distance of a plot corner from the rebuilt plot, metres; numbered: the labels follow a
 *          numbering rule; labels: how many labels are kept as text instead
 * Throws TrialError with a reason for the user when the plots are not one grid.
 */
export function trialFromShapes({ plots, lines = [], columns = [], zone, name = tx('Trial') }) {
  if (!plots?.length) throw new TrialError(tx('There are no plots in this layer.'));
  if (plots.length > MAX_PLOTS) throw new TrialError(tx`A trial can have at most ${MAX_PLOTS.toLocaleString(locale('en'))} plots; this layer has ${plots.length.toLocaleString(locale('en'))}.`);
  let labels = plots.map((f) => text(f.label));
  const labelColumn = labels.some(Boolean) ? null : LABEL_COLUMNS.map((k) => columns.find((c) => c.toUpperCase() === k)).find((c) => c && plots.some((f) => text(f.attrs?.[c])));
  if (labelColumn) labels = plots.map((f) => text(f.attrs?.[labelColumn]));
  const called = (i) => (labels[i] ? tx`Plot "${labels[i]}"` : tx`Plot ${i + 1} of the layer`);

  const rings = plots.map((f) => cornersOf(f.coords)), odd = rings.findIndex((r) => r.length !== 4);
  if (odd >= 0) throw new TrialError(tx`${called(odd)} is not a rectangle${rings.filter((r) => r.length !== 4).length > 1 ? tx(', and it is not the only one') : ''}. A trial has rectangular plots only.`);
  const drawn = lines.filter((f) => f.coords?.length >= 2);
  let angle = readFrom(sideAngle(rings), rings, plots, labels, drawn), g = gridAt(rings, rings[0][0], angle);
  if (Math.min(...[...g.x, ...g.y].map(([a, b]) => b - a)) < 0.01) throw new TrialError(tx('A plot in this layer has no width.'));
  const more = drift(g);
  if (Math.abs(more) > 1e-9 && Math.abs(more) < 1) { const again = gridAt(rings, rings[0][0], angle + more); if (again.cols.spread + again.rows.spread <= g.cols.spread + g.rows.spread + 1e-9) { g = again; angle += more; } }

  const rows = g.rows.edges.length, cols = g.cols.edges.length, spread = Math.max(g.cols.spread, g.rows.spread);
  const cells = new Map();
  if (rows * cols > MAX_PLOTS || rows * cols > 4 * plots.length + 8) throw new TrialError(NO_GRID);
  plots.forEach((_, i) => {
    const id = plotId(g.rows.at[i] + 1, g.cols.at[i] + 1);
    const j = cells.get(id);
    if (j !== undefined && Math.hypot(mean(g.x[i]) - mean(g.x[j]), mean(g.y[i]) - mean(g.y[j])) > 0.2 * Math.min(g.x[i][1] - g.x[i][0], g.y[i][1] - g.y[i][0])) throw new TrialError(NO_GRID);
    if (j !== undefined) throw new TrialError(tx`${called(i)} lies on the same place as ${called(j).replace(/^\p{L}/u, (c) => c.toLowerCase())}.`);
    cells.set(id, i);
  });
  const gaps = (edges) => edges.slice(1).map((e, i) => e[0] - edges[i][1]);
  for (const [edges, what] of [[g.cols.edges, 'columns'], [g.rows.edges, 'rows']]) if (gaps(edges).some((v) => v < -0.05)) throw new TrialError(tx`The plots do not lie in one grid: some ${what} overlap.`);

  // the sizes, as simply as they can be said
  const p = { name, rows, cols }, sizes = (edges) => period(alike(edges.map(([a, b]) => b - a), spread));
  setSize(p, 'parcel_width', sizes(g.cols.edges));
  setSize(p, 'parcel_length', sizes(g.rows.edges));
  setSize(p, 'base_width', cols > 1 ? period(alike(gaps(g.cols.edges), spread)) : [0]);
  p.advanced_mode = !!(p.use_parcel_width_pattern || p.use_parcel_length_pattern || p.use_base_width_pattern || p.base_width);
  const x0 = g.cols.edges[0][0], y0 = g.rows.edges[0][0], size = [g.cols.edges.at(-1)[1] - x0, g.rows.edges.at(-1)[1] - y0];
  const localLines = drawn.map((f) => [f.coords[0], f.coords.at(-1)].map((q) => { const [x, y] = turned(q, rings[0][0], angle); return [x - x0, y - y0]; }));
  // the guidance lines end one way beyond the last row: that way belongs to the sequence when it fits it
  const across = localLines.filter((l) => { const x = (l[0][0] + l[1][0]) / 2; return Math.abs(l[1][1] - l[0][1]) > Math.abs(l[1][0] - l[0][0]) && x > 0 && x < size[0]; });
  const beyond = across.length ? median(across.map((l) => Math.max(l[0][1], l[1][1]))) - size[1] : -1, last = Math.abs(beyond) < 0.003 ? 0 : beyond;
  const between = rows > 1 ? alike(gaps(g.rows.edges), spread) : [];
  let ways = between.length ? period(between) : [last >= 0 ? nice(last, 1, 0) : 2.5], block = null;
  if (between.length && last >= 0) {
    const all = alike([...gaps(g.rows.edges), last], spread), whole = period(all);
    if (whole.length * 2 <= all.length) ways = whole;
    else if (ways.length > 1 && ways.length === between.length) ways = whole;
  }
  const k = ways.length;
  if (k > 1 && k < rows && ways.slice(0, k - 1).every((v) => v === ways[0]) && ways[k - 1] > ways[0] && !(rows % k === 0 && Math.abs(last - ways[k - 1]) < 0.005)) {
    block = { rows: k, gap: Number((ways[k - 1] - ways[0]).toFixed(6)) };
    ways = [ways[0]];
  }
  setSize(p, 'way_width', ways);

  const fields = columns.filter((c) => !DROPPED.has(c)), spray = SPRAY_COLUMNS.slice(8).every((c) => columns.includes(c));
  let pattern = normalizePattern(p), fit = null;
  if (localLines.length) { fit = fitLines({ ...pattern, block }, localLines, size, spray); if (fit) pattern = normalizePattern(fit.p); }

  const place = (id) => { const [, r, c] = /^r(\d+)c(\d+)$/.exec(id); return { row: Number(r), col: Number(c) }; };
  const labelled = [...cells].filter(([, i]) => labels[i]).map(([id, i]) => ({ ...place(id), label: labels[i] }));
  const rule = labelled.length === plots.length ? numberingOf(labelled, rows, cols) : null;
  const design = normalizeDesign({ pattern, rows_per_block: block?.rows || 0, block_gap: block?.gap || 0, numbering: rule || DEFAULT_NUMBERING });

  // place it, then take out what rounding the sizes moved
  const c = Math.cos(rad(angle)), s = Math.sin(rad(angle)), [ox, oy] = rings[0][0];
  const make = (dx, dy) => makeRecord({ zone, corner: 'bl', position: [ox + x0 * c - y0 * s + dx, oy + x0 * s + y0 * c + dy], angle, ground: false });
  let record = make(0, 0), t = trialFromRecord(design, record, { lines: false });
  const byId = () => new Map(t.plots.map((f) => [f.id, f])), middle = (list) => [mean(list.map((q) => q[0])), mean(list.map((q) => q[1]))];
  let made = byId();
  const moved = [...cells].map(([id, i]) => { const a = middle(rings[i]), b = middle(made.get(id).coords); return [a[0] - b[0], a[1] - b[1]]; });
  record = make(mean(moved.map((m) => m[0])), mean(moved.map((m) => m[1])));
  t = trialFromRecord(design, record, { lines: false });
  made = byId();
  let off = 0, worst = 0;
  for (const [id, i] of cells) for (const [one, other] of [[rings[i], made.get(id).coords], [made.get(id).coords, rings[i]]]) for (const q of one) {
    const d = Math.min(...other.map((r) => Math.hypot(q[0] - r[0], q[1] - r[1])));
    if (d > off) { off = d; worst = i; }
  }
  if (off > MAX_OFF) throw new TrialError(tx`The plots do not lie in one grid: ${called(worst).replace(/^\p{L}/u, (c) => c.toLowerCase())} is ${off.toFixed(2)} m away from where its row and column put it.`);

  // plot data: labels the numbering does not give, the columns, and places without a plot
  const same = (col) => [...cells].every(([id, i]) => {
    const v = plots[i].attrs?.[col], f = made.get(id);
    if (text(v) === '') return true;
    return col === 'NAME' ? text(v) === labels[i] : col === 'AREA' ? Math.abs(Number(v) - f.attrs.AREA) <= 0.011 : Number(v) === f.attrs[col];
  });
  const names = new Map();
  for (const col of fields) {
    if (!OWN.has(col)) { names.set(col, col); continue; }
    if (same(col)) continue;
    let k2 = 1; while (columns.includes(`${col}_${k2}`)) k2++;
    names.set(col, `${col}_${k2}`);
  }
  const data = { columns: [...names.values()], plots: {}, source: logged('the imported layer') };
  let missing = 0;
  for (let row = 1; row <= rows; row++) for (let col = 1; col <= cols; col++) {
    const id = plotId(row, col), i = cells.get(id);
    if (i === undefined) { data.plots[id] = { removed: true }; missing++; continue; }
    const entry = {}, attrs = {};
    if (!rule && labels[i]) entry.label = labels[i];
    for (const [from, to] of names) { const v = plots[i].attrs?.[from]; if (v !== undefined && v !== null) attrs[to] = v; }
    if (Object.keys(attrs).length) entry.attrs = attrs;
    if (Object.keys(entry).length) data.plots[id] = entry;
  }
  return { design, record, data, found: { rows, cols, plots: plots.length, missing, off, numbered: !!rule, labels: rule ? 0 : labels.filter(Boolean).length, columns: data.columns,
    lines: { total: drawn.length, lost: fit ? fit.lost : drawn.length, added: fit ? fit.added : 0, uneven: fit ? fit.uneven : 0 } } };
}

/** What was found, as lines for the user to check before a trial is made. */
export function foundText(found) {
  const { rows, cols, plots, missing, off, lines } = found, s = (n) => (n === 1 ? '' : 's');
  const out = [tx`${rows} row${s(rows)} of ${cols} plot${s(cols)}: ${plots} plot${s(plots)}${missing ? tx`, ${missing} place${s(missing)} without a plot` : ''}.`,
    off < 0.0015 ? tx('Every plot comes out at the same place.') : tx`Every plot comes out within ${off < 0.01 ? `${Math.ceil(off * 1000)} mm` : `${Math.ceil(off * 100)} cm`} of where it is now.`];
  if (lines.total) {
    const kept = lines.total - lines.lost;
    out.push(lines.lost ? tx`${kept} of ${lines.total} AB lines come out on the same line; ${lines.lost} do${lines.lost === 1 ? 'es' : ''} not belong to a trial design and stay${lines.lost === 1 ? 's' : ''} in the imported field.` : tx`All ${lines.total} AB lines come out on the same line${lines.uneven ? tx`; ${lines.uneven} of them end${lines.uneven === 1 ? 's' : ''} at another place` : ''}.`);
  }
  if (lines.added) out.push(tx`The builder adds ${lines.added} guidance line${s(lines.added)} of its own.`);
  if (found.numbered) out.push(tx('The plot numbers follow a rule the builder knows, so new plots get numbers too.'));
  else if (found.labels) out.push(tx('Every plot keeps its label.'));
  if (found.columns.length) out.push(tx`Plot data kept: ${found.columns.join(', ')}.`);
  return out;
}
