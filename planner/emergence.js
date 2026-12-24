// After sowing: how much green a drone picture shows inside each planned plot, which plots are
// thin, and whether the sown plots lie beside the plan. Pure: the picture is reached through a
// function that gives the colour at a place, so the same code runs on stored tiles and in tests.

import { tx } from '../mgis2x/i18n.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const median = (list) => { const s = [...list].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };

/** Excess green (2g - r - b over the sum): the usual way to tell young plants from soil in a colour picture. */
export const GREEN_LIMIT = 0.1;
export function isGreen(r, g, b) {
  const sum = r + g + b;
  return sum >= 30 && (2 * g - r - b) / sum > GREEN_LIMIT;
}

/** Places inside a four-cornered plot, an even grid that keeps `margin` (a share of each side) away from the edges. */
export function plotSamples(coords, nu = 12, nv = 6, margin = 0.1) {
  const [a, b, c, d] = coords, out = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const s = margin + (1 - 2 * margin) * (i + 0.5) / nu, t = margin + (1 - 2 * margin) * (j + 0.5) / nv;
    out.push([(1 - s) * ((1 - t) * a[0] + t * b[0]) + s * ((1 - t) * d[0] + t * c[0]), (1 - s) * ((1 - t) * a[1] + t * b[1]) + s * ((1 - t) * d[1] + t * c[1])]);
  }
  return out;
}

/** Green share of one plot, moved by `shift` metres. {green, seen, total}; seen counts places the picture covers. */
export function coverOf(coords, sample, shift = [0, 0], margin = 0.1, nu = 12, nv = 6) {
  let green = 0, seen = 0, total = 0;
  for (const [x, y] of plotSamples(coords, nu, nv, margin)) {
    total++;
    const p = sample(x + shift[0], y + shift[1]);
    if (!p || p[3] === 0) continue;
    seen++;
    if (isGreen(p[0], p[1], p[2])) green++;
  }
  return { green, seen, total };
}

export const THIN_SHARE = 0.5;       // a plot is thin when it shows less than this share of the median
export const LITTLE_GREEN = 5;       // below this median (percent) the picture cannot judge single plots
export const SHIFT_REACH = 1;        // metres searched to each side
export const SHIFT_STEP = 0.1;
export const SHIFT_GAIN = 1;         // percent points more green needed before a shift is believed

/**
 * @param {{id: string, label: string, coords: number[][], removed?: boolean, category?: string}[]} plots in the trial's zone
 * @param {(x: number, y: number) => number[]|null} sample colour [r, g, b, a] at a place, null outside the picture
 * @returns {{plots: {id, label, cover: number|null}[], measured: number, outside: number, median: number|null,
 *            thin: {id, label, cover}[], shift: {east: number, north: number, gain: number}|null, notes: string[]}}
 */
export function compareWithPlan(plots, sample) {
  const live = plots.filter((f) => !f.removed && f.coords?.length === 4);
  const rows = live.map((f) => {
    const c = coverOf(f.coords, sample);
    return { id: f.id, label: f.label, cover: c.seen >= c.total * 0.8 ? Math.round(1000 * c.green / c.seen) / 10 : null };
  });
  const got = rows.filter((r) => r.cover !== null), mid = median(got.map((r) => r.cover));
  const notes = [], out = { plots: rows, measured: got.length, outside: rows.length - got.length, median: mid, thin: [], shift: null, notes };
  if (!got.length) { notes.push(tx('The picture does not cover this trial.')); return out; }
  if (out.outside) notes.push(tx`${out.outside} plot${out.outside === 1 ? ' lies' : 's lie'} outside the picture and ${out.outside === 1 ? 'was' : 'were'} not measured.`);
  if (mid < LITTLE_GREEN) { notes.push(tx('Very little green is seen. The picture may be too early, or not in natural colour, so single plots are not judged.')); return out; }
  out.thin = got.filter((r) => r.cover < mid * THIN_SHARE).sort((a, b) => a.cover - b.cover);

  // Do the sown plots lie beside the plan? Slide the plan along and across the plots and see where it holds most green.
  const p0 = live[0].coords, along = sub(p0[0], p0[3]), across = sub(p0[2], p0[3]);
  const u = along.map((v) => v / Math.hypot(...along)), w = across.map((v) => v / Math.hypot(...across));
  // close enough together that a step of the search moves a row of places over the plot's edge
  const nu = Math.min(120, Math.max(12, Math.ceil(Math.hypot(...along) / SHIFT_STEP))), nv = Math.min(30, Math.max(6, Math.ceil(Math.hypot(...across) / SHIFT_STEP)));
  const few = got.length > 60 ? got.filter((_, i) => i % Math.ceil(got.length / 60) === 0) : got, byId = new Map(live.map((f) => [f.id, f]));
  const mean = (shift) => { let g = 0, s = 0; for (const r of few) { const c = coverOf(byId.get(r.id).coords, sample, shift, 0.02, nu, nv); g += c.green; s += c.seen; } return s ? 100 * g / s : 0; };
  const base = mean([0, 0]);
  // The sown plot is often smaller than the planned one, so the most green is held over a stretch: take its middle.
  const best = (axis, from) => {
    const n = Math.round(SHIFT_REACH / SHIFT_STEP), vals = [];
    for (let k = -n; k <= n; k++) vals.push(mean([from[0] + axis[0] * k * SHIFT_STEP, from[1] + axis[1] * k * SHIFT_STEP]));
    let top = n;
    vals.forEach((v, i) => { if (v > vals[top] + 1e-9) top = i; });
    let lo = top, hi = top;
    while (lo > 0 && vals[lo - 1] >= vals[top] - 0.25) lo--;
    while (hi < vals.length - 1 && vals[hi + 1] >= vals[top] - 0.25) hi++;
    if (lo <= n && n <= hi) return { d: 0, v: vals[n] };
    const mid = Math.round((lo + hi) / 2);
    return { d: (mid - n) * SHIFT_STEP, v: vals[mid] };
  };
  const a = best(w, [0, 0]), first = [w[0] * a.d, w[1] * a.d], b = best(u, first);
  const shift = [first[0] + u[0] * b.d, first[1] + u[1] * b.d], gain = b.v - base;
  if (Math.hypot(...shift) >= SHIFT_STEP - 1e-9 && gain >= SHIFT_GAIN) {
    const edge = Math.abs(a.d) >= SHIFT_REACH - 1e-9 || Math.abs(b.d) >= SHIFT_REACH - 1e-9;
    out.shift = { east: Math.round(shift[0] * 100) / 100, north: Math.round(shift[1] * 100) / 100, gain: Math.round(gain * 10) / 10, atLimit: edge };
  }
  return out;
}

const dirs = (e, n) => [Math.abs(e) >= 0.05 ? `${Math.abs(e).toFixed(2)} m ${e > 0 ? tx('east') : tx('west')}` : '', Math.abs(n) >= 0.05 ? `${Math.abs(n).toFixed(2)} m ${n > 0 ? tx('north') : tx('south')}` : ''].filter(Boolean).join(tx(' and '));

/** The findings as lines to read: [{level: 'ok'|'warn'|'info', text}] */
export function compareFindings(r) {
  const out = [];
  if (r.median !== null) out.push({ level: 'info', text: tx`Green cover is ${r.median.toFixed(1)} % in the middle plot of ${r.measured} measured.` });
  if (r.median !== null && r.median >= LITTLE_GREEN) {
    if (r.thin.length) out.push({ level: 'warn', text: tx`${r.thin.length} plot${r.thin.length === 1 ? ' is' : 's are'} thin (less than half of that): ${r.thin.slice(0, 12).map((p) => `${p.label || p.id} (${p.cover.toFixed(0)} %)`).join(', ')}${r.thin.length > 12 ? tx(' and more') : ''}.` });
    else out.push({ level: 'ok', text: tx('No plot is thin: all show at least half of that.') });
    if (r.shift) out.push({ level: 'warn', text: tx`The sown plots seem to lie ${dirs(r.shift.east, r.shift.north)} of the plan${r.shift.atLimit ? tx(' or more (the search stops at 1 m)') : ''}: the plan holds ${r.shift.gain.toFixed(1)} points more green there.` });
    else out.push({ level: 'ok', text: tx('The sown plots lie where the plan has them, as far as the green shows (searched 1 m each way in steps of 0.1 m).') });
  }
  for (const n of r.notes) out.push({ level: 'info', text: n });
  return out;
}

/**
 * Which level of a stored picture to read, and which tiles: the finest level whose tiles over the
 * box stay within `maxTiles`. Levels go from full size (0) to the smallest.
 * @param {{width: number, height: number, tile: number, levels: object[]}} meta
 * @param {{originX, originY, resX, resY}} geo
 * @param {number[]} box [minX, minY, maxX, maxY] in the picture's coordinate system
 * @returns {{level: number, res: number[], tiles: number[][]}|null} null when the box misses the picture
 */
export function tilesFor(meta, geo, box, maxTiles = 48) {
  for (let level = 0; level < meta.levels.length; level++) {
    const k = 2 ** level, rx = geo.resX * k, ry = geo.resY * k, size = meta.tile, L = meta.levels[level];
    const c0 = Math.max(0, Math.floor((box[0] - geo.originX) / rx / size)), c1 = Math.min(L.cols - 1, Math.floor((box[2] - geo.originX) / rx / size));
    const r0 = Math.max(0, Math.floor((geo.originY - box[3]) / ry / size)), r1 = Math.min(L.rows - 1, Math.floor((geo.originY - box[1]) / ry / size));
    if (c1 < c0 || r1 < r0) return null;
    if ((c1 - c0 + 1) * (r1 - r0 + 1) > maxTiles) continue;
    const tiles = [];
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) tiles.push([c, r]);
    return { level, res: [rx, ry], tiles };
  }
  return null;
}

/** A colour reader over decoded tiles: pixels is a Map of "col/row" -> {data, width, height} (RGBA). */
export function tileSampler(geo, pick, size, pixels) {
  return (x, y) => {
    const px = Math.floor((x - geo.originX) / pick.res[0]), py = Math.floor((geo.originY - y) / pick.res[1]);
    if (px < 0 || py < 0) return null;
    const t = pixels.get(`${Math.floor(px / size)}/${Math.floor(py / size)}`);
    if (!t) return null;
    const ix = px % size, iy = py % size;
    if (ix >= t.width || iy >= t.height) return null;
    const o = (iy * t.width + ix) * 4;
    return [t.data[o], t.data[o + 1], t.data[o + 2], t.data[o + 3]];
  };
}
