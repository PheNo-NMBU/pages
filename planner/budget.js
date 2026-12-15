// How many plots fit in an area, and how much ground a season's plots take. Metres. Pure.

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
  if (ring.length < 3) return none('The area needs three corners or more.');
  if (!(L > 0 && W > 0)) return none('Give the plot a length and a width.');
  const inner = hd > 0 ? offsetRing(ring, -hd) : ring;
  if (!inner) return none('Nothing is left inside the headland.');
  let u = longestSide(inner);
  if (o.turn) u = [-u[1], u[0]];
  const v = [-u[1], u[0]], P = (p) => [p[0] * u[0] + p[1] * u[1], p[0] * v[0] + p[1] * v[1]], back = (s, t) => [s * u[0] + t * v[0], s * u[1] + t * v[1]];
  const loc = inner.map(P), s0 = Math.min(...loc.map((p) => p[0])), s1 = Math.max(...loc.map((p) => p[0])), t0 = Math.min(...loc.map((p) => p[1])), t1 = Math.max(...loc.map((p) => p[1]));
  const stepS = L + ga, stepT = W + gc, max = o.max || 20000;
  if ((s1 - s0) / stepS * (t1 - t0) / stepT > max * 4) return none('That is too many plots to count here; make the plots larger.');
  let best = null;
  for (const fs of [0, 0.25, 0.5, 0.75]) for (const ft of [0, 0.25, 0.5, 0.75]) {
    const plots = [], cols = new Map();
    for (let t = t0 + ft * stepT; t + W <= t1 + 1e-9; t += stepT) for (let s = s0 + fs * stepS; s + L <= s1 + 1e-9; s += stepS) {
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
