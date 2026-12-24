// Fill the field: the largest grid of a trial's design that fits inside the field outline, keeping
// a headland free along the edge and staying clear of marked obstacles. Pure.
//
// The field is turned so the trial lies straight, cut into small squares, and the largest free
// rectangle of squares is taken. The grid that fits it is then built and checked plot by plot.

import { tx } from '../mgis2x/i18n.js';
import { angleOfBearing, makeRecord, pointInPolygon, recordAtCorner, trialFromRecord } from './trial/record.js';

const UDEG = 1e6;
const rad = (d) => d * Math.PI / 180;

function distToRing(p, ring) {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], ex = b[0] - a[0], ey = b[1] - a[1], l2 = ex * ex + ey * ey;
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ey) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * ex, p[1] - a[1] - t * ey));
  }
  return best;
}

/** Bearing (clockwise from north, 0 to 180) of the longest side of a ring. */
export function longestSideBearing(ring) {
  let best = 0, len = -1;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l > len) { len = l; best = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI; }
  }
  return ((best % 180) + 180) % 180;
}

/** The largest rectangle of free squares: {c0, r0, cols, rows} or null. free[r][c] is true where a square is free. */
export function largestFreeRectangle(free) {
  const R = free.length, C = R ? free[0].length : 0, heights = new Array(C).fill(0);
  let best = null;
  for (let r = 0; r < R; r++) {
    for (let c = 0; c < C; c++) heights[c] = free[r][c] ? heights[c] + 1 : 0;
    const stack = [];
    for (let c = 0; c <= C; c++) {
      const hgt = c < C ? heights[c] : 0;
      let start = c;
      while (stack.length && stack.at(-1)[1] >= hgt) {
        const [s, hh] = stack.pop(), area = hh * (c - s);
        if (area > 0 && (!best || area > best.cols * best.rows)) best = { c0: s, r0: r - hh + 1, cols: c - s, rows: hh };
        start = s;
      }
      stack.push([start, hgt]);
    }
  }
  return best;
}

const withGrid = (design, rows, cols) => ({ ...design, pattern: { ...design.pattern, rows, cols } });

/**
 * @param design a trial's design (rows and columns are what gets changed)
 * @param record its placement: zone, anchor corner, ground setting and note are kept
 * @param {number[][]} outline ring in the trial's zone
 * @param {{headland?: number, bearing?: number, obstacles?: number[][][], clearance?: number, maxPlots?: number}} o
 *        bearing: direction the columns advance in; left out, the trial keeps the direction it has
 * @returns {{design, record, rows, cols, plots, size: number[], bearing: number}|{problem: string}}
 */
export function fillField(design, record, outline, o = {}) {
  if (!outline || outline.length < 3) return { problem: tx('Mark a field outline first.') };
  const headland = Math.max(0, Number(o.headland) || 0), clearance = Math.max(0, Number(o.clearance) || 0), obstacles = o.obstacles || [];
  const bearing = o.bearing ?? record.bearing_udeg / UDEG, angle = angleOfBearing(bearing), ca = Math.cos(rad(angle)), sa = Math.sin(rad(angle));
  const c0 = [outline.reduce((a, p) => a + p[0], 0) / outline.length, outline.reduce((a, p) => a + p[1], 0) / outline.length];
  const toLocal = ([x, y]) => [(x - c0[0]) * ca + (y - c0[1]) * sa, -(x - c0[0]) * sa + (y - c0[1]) * ca];
  const toWorld = ([x, y]) => [c0[0] + x * ca - y * sa, c0[1] + x * sa + y * ca];
  const ring = outline.map(toLocal), blocks = obstacles.map((r) => r.map(toLocal));
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), wide = Math.max(...xs) - x0, high = Math.max(...ys) - y0;
  const cell = Math.max(0.25, Math.max(wide, high) / 400), C = Math.ceil(wide / cell), R = Math.ceil(high / cell), keep = cell * 0.75;
  const free = [];
  for (let r = 0; r < R; r++) {
    const row = new Array(C);
    for (let c = 0; c < C; c++) {
      const p = [x0 + (c + 0.5) * cell, y0 + (r + 0.5) * cell];
      row[c] = pointInPolygon(p, ring) && distToRing(p, ring) >= headland + keep
        && blocks.every((b) => !pointInPolygon(p, b) && distToRing(p, b) >= clearance + keep);
    }
    free.push(row);
  }
  const rect = largestFreeRectangle(free);
  if (!rect) return { problem: tx('Nothing fits: the headland takes the whole field.') };
  const W = rect.cols * cell, H = rect.rows * cell;
  const flat = { ...makeRecord({ zone: record.zone, position: [0, 0], angle: 0, ground: record.ground }) };
  const sizeOf = (rows, cols) => { try { return trialFromRecord(withGrid(design, rows, cols), flat, { lines: false }).size; } catch { return null; } };
  const limit = o.maxPlots || 20000;
  let cols = 0, rows = 0;
  for (let n = 1; n <= 1000; n++) { const s = sizeOf(1, n); if (!s || s[0] > W) break; cols = n; }
  for (let n = 1; n <= 1000 && n * Math.max(cols, 1) <= limit; n++) { const s = sizeOf(n, 1); if (!s || s[1] > H) break; rows = n; }
  if (!rows || !cols) return { problem: tx`Not even one plot fits: the largest free piece is ${W.toFixed(1)} m by ${H.toFixed(1)} m in this direction.` };
  for (let tries = 0; tries < 6 && rows && cols; tries++) {
    const d = withGrid(design, rows, cols), size = sizeOf(rows, cols);
    const bl = toWorld([x0 + rect.c0 * cell + (W - size[0]) / 2, y0 + rect.r0 * cell + (H - size[1]) / 2]);
    const placed = { ...makeRecord({ zone: record.zone, corner: 'bl', position: bl, angle, ground: record.ground, note: record.note }) };
    const t = trialFromRecord(d, placed, { lines: false });
    const bad = t.plots.some((f) => f.coords.some((p) => !pointInPolygon(p, outline) || obstacles.some((b) => pointInPolygon(p, b))));
    if (!bad) return { design: d, record: recordAtCorner(d, placed, record.corner), rows, cols, plots: rows * cols, size, bearing: ((bearing % 360) + 360) % 360 };
    if (size[0] / W > size[1] / H) cols--; else rows--;     // ground scale can make the grid a touch larger than planned
  }
  return { problem: tx('No grid could be placed inside the outline.') };
}

/** The best of several directions: most plots wins, the earlier direction on a tie. */
export function fillFieldBest(design, record, outline, o, bearings) {
  let best = null;
  for (const b of bearings) {
    const r = fillField(design, record, outline, { ...o, bearing: b });
    if (!r.problem && (!best || best.problem || r.plots > best.plots)) best = r;
    else if (!best) best = r;
  }
  return best;
}
