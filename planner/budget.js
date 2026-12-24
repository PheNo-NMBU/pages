// How many plots fit in an area, and how much ground a season's plots take. Metres. Pure.

import { tx } from '../mgis2x/i18n.js';
import { ringArea } from './drawing.js';
import { offsetRing, pointInRing, piecesCross, tidy } from './geometry.js';

/** The direction of the longest side of a ring, as a unit vector. */
export function longestSide(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!best || l > best.l) best = { l, u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
  }
  return best ? best.u : [1, 0];
}

/**
 * A rectangle from three taps: the first two are one side, the third says how far the other side lies
 * (only its distance from that side counts). Corners in order: a, b, then the far side.
 */
export function rectFrom3(a, b, c) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
  if (!(l > 0)) return null;
  const nx = -dy / l, ny = dx / l, d = (c[0] - a[0]) * nx + (c[1] - a[1]) * ny;
  if (!(Math.abs(d) > 0)) return null;
  return [a, b, [b[0] + nx * d, b[1] + ny * d], [a[0] + nx * d, a[1] + ny * d]];
}

/** The longest side of a ring: its first corner and its direction. */
function longestEdge(ring) {
  let best = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!best || l > best.l) best = { l, a, u: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] };
  }
  return best || { a: [0, 0], u: [1, 0] };
}

function rectInside(rect, ring) {
  if (!rect.every((p) => pointInRing(p, ring))) return false;
  for (let i = 0; i < 4; i++) for (let j = 0; j < ring.length; j++) if (piecesCross(rect[i], rect[(i + 1) % 4], ring[j], ring[(j + 1) % ring.length])) return false;
  return true;
}

/**
 * Plots of length × width laid in columns along the longest side of the area (or across it with turn).
 * @param o {{length, width, gapAlong?, gapAcross?, headland?, turn?: boolean, max?: number}}
 *   gapAlong: between plots in a column; gapAcross: between columns; headland: kept free along the edge
 * @returns {{count, columns, longest, plots: number[][][], sown, area, share, problem?: string}}
 */
export function plotsThatFit(ring0, o) {
  const ring = tidy(ring0, true), L = Number(o.length), W = Number(o.width), ga = Number(o.gapAlong) || 0, gc = Number(o.gapAcross) || 0, hd = Number(o.headland) || 0;
  const area = ring.length >= 3 ? Math.abs(ringArea(ring)) : 0, none = (problem) => ({ count: 0, columns: 0, longest: 0, plots: [], sown: 0, area, share: 0, problem });
  if (ring.length < 3) return none(tx('The area needs three corners or more.'));
  if (!(L > 0 && W > 0)) return none(tx('Give the plot a length and a width.'));
  const inner = hd > 0 ? offsetRing(ring, -hd) : ring;
  if (!inner) return none(tx('Nothing is left inside the headland.'));
  // columns run along the side given (the first side of a rectangle of three taps), else along the longest side
  const edge = o.side ? { a: o.side[0], u: (() => { const dx = o.side[1][0] - o.side[0][0], dy = o.side[1][1] - o.side[0][1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; })() } : longestEdge(inner);
  let u = edge.u;
  if (o.turn) u = [-u[1], u[0]];
  const v = [-u[1], u[0]], P = (p) => [p[0] * u[0] + p[1] * u[1], p[0] * v[0] + p[1] * v[1]], back = (s, t) => [s * u[0] + t * v[0], s * u[1] + t * v[1]];
  const loc = inner.map(P), s0 = Math.min(...loc.map((p) => p[0])), s1 = Math.max(...loc.map((p) => p[0])), t0 = Math.min(...loc.map((p) => p[1])), t1 = Math.max(...loc.map((p) => p[1]));
  const stepS = L + ga, stepT = W + gc, max = o.max || 20000;
  if ((s1 - s0) / stepS * (t1 - t0) / stepT > max * 4) return none(tx('That is too many plots to count here; make the plots larger.'));
  // align 'first': the plots start at the reference side (and its first corner); 'second': at the side across from it; else the best fit
  const ref = P(edge.a), nearT0 = !o.turn ? Math.abs(ref[1] - t0) <= Math.abs(ref[1] - t1) : Math.abs(ref[0] - s0) <= Math.abs(ref[0] - s1);
  const aligned = o.align === 'first' || o.align === 'second', fromStart = (o.align === 'first') === nearT0;
  const ts = (ft) => { const out = []; if (aligned && !fromStart) for (let t = t1 - W; t >= t0 - 1e-9; t -= stepT) out.push(t); else for (let t = t0 + ft * stepT; t + W <= t1 + 1e-9; t += stepT) out.push(t); return out; };
  const ss = (fs) => { const out = []; if (aligned && !fromStart) for (let x = s1 - L; x >= s0 - 1e-9; x -= stepS) out.push(x); else for (let x = s0 + fs * stepS; x + L <= s1 + 1e-9; x += stepS) out.push(x); return out; };
  const offsets = aligned ? [0] : [0, 0.25, 0.5, 0.75];
  let best = null;
  for (const fs of offsets) for (const ft of offsets) {
    const plots = [], cols = new Map();
    for (const t of ts(ft)) for (const s of ss(fs)) {
      const rect = [back(s, t), back(s + L, t), back(s + L, t + W), back(s, t + W)];
      if (rectInside(rect, inner)) { plots.push(rect); cols.set(t, (cols.get(t) || 0) + 1); }
    }
    if (!best || plots.length > best.plots.length) best = { plots, cols };
  }
  const count = best.plots.length;
  return { count, columns: best.cols.size, longest: Math.max(0, ...best.cols.values()), plots: best.plots, sown: count * L * W, area, share: area ? count * L * W / area : 0 };
}

/**
 * Ground under plots, per season and kind of plot.
 * @param {{season: string, category?: string, ring: number[][]}[]} items
 * @returns {{season, plots, area, research, other}[]} in the order seasons first appear
 */
export function sownBySeason(items) {
  const out = new Map();
  for (const it of items) {
    const r = out.get(it.season) || { season: it.season, plots: 0, area: 0, research: 0, other: 0 };
    const a = it.ring.length >= 3 ? Math.abs(ringArea(it.ring)) : 0;
    r.plots++; r.area += a;
    if (!it.category || it.category === 'research') r.research += a; else r.other += a;
    out.set(it.season, r);
  }
  return [...out.values()];
}
