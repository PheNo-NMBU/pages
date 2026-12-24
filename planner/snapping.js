// Catching a point being drawn on what is already on the map: ends and corners, crossings, midpoints, edges,
// the extension of a line, the foot of a right angle, and the direction parallel or square to a line nearby.
// Pure: no DOM, no map. Coordinates are metres in one system.

import { tx } from '../mgis2x/i18n.js';

export const SNAP_KINDS = [
  { key: 'ends', label: tx('Ends and corners'), sub: tx('The end of a line, the corner of a plot or an area') },
  { key: 'cross', label: tx('Crossings'), sub: tx('Where two lines or edges cross') },
  { key: 'mids', label: tx('Midpoints'), sub: tx('The middle of an edge or a line piece') },
  { key: 'edges', label: tx('Edges and lines'), sub: tx('The nearest point on a line or an edge') },
  { key: 'extend', label: tx('Extensions'), sub: tx('Straight on past the end of a line') },
  { key: 'right', label: tx('Right angle'), sub: tx('Square onto a line, and square to a line nearby while drawing') },
  { key: 'parallel', label: tx('Parallel'), sub: tx('The same direction as a line nearby while drawing') },
];
export const SNAP_DEFAULT = { on: true, ends: true, cross: true, mids: true, edges: true, extend: true, right: true, parallel: true };
export const SNAP_NAMES = { end: tx('end or corner'), cross: tx('crossing'), mid: tx('midpoint'), edge: tx('on the line'), extend: tx('extension'), foot: tx('right angle'), parallel: tx('parallel'), square: tx('right angle') };
const ANGLE = 3 * Math.PI / 180;       // how near a direction must be to be taken for parallel or square
const EXTEND_MIN = 60;                 // metres a line is extended at least, and
const EXTEND_FACTOR = 3;               // at most this many times its own length past each end

/** Settings as kept, with what is missing filled in. */
export const snapOptions = (saved) => ({ ...SNAP_DEFAULT, ...(saved && typeof saved === 'object' ? saved : {}) });

/**
 * What can be caught, from the shapes on the map.
 * @param shapes {{coords: number[][], closed?: boolean}[]} a point has one coordinate
 * @returns {{vertices: number[], segments: number[]}} flat: x, y, ... and ax, ay, bx, by, ...
 */
export function snapGeometry(shapes) {
  const vertices = [], segments = [];
  for (const s of shapes) {
    const c = s.coords, n = c.length;
    for (const p of c) vertices.push(p[0], p[1]);
    for (let i = 0; i + 1 < n; i++) segments.push(c[i][0], c[i][1], c[i + 1][0], c[i + 1][1]);
    if (s.closed && n > 2 && (c[0][0] !== c[n - 1][0] || c[0][1] !== c[n - 1][1])) segments.push(c[n - 1][0], c[n - 1][1], c[0][0], c[0][1]);
  }
  return { vertices, segments };
}

const d2 = (ax, ay, bx, by) => (ax - bx) * (ax - bx) + (ay - by) * (ay - by);

/**
 * Catch a point.
 * @param point where the finger or pointer is
 * @param geom from snapGeometry
 * @param reach metres within which things catch
 * @param opts which kinds are on (SNAP_DEFAULT)
 * @param from the point drawn before this one, for right angle and parallel; null for a first point
 * @returns {{point: number[], snapped: boolean, kind: string}} kind '' when nothing caught
 */
export function snapPoint(point, geom, reach, opts = SNAP_DEFAULT, from = null) {
  const miss = { point, snapped: false, kind: '' };
  if (!opts.on || !geom) return miss;
  const [px, py] = point, r2 = reach * reach, V = geom.vertices, S = geom.segments;
  const hit = (x, y, kind) => ({ point: [x, y], snapped: true, kind });
  const spots = [];

  if (opts.ends) {
    let best = -1, d = r2;
    for (let i = 0; i + 1 < V.length; i += 2) { const q = d2(V[i], V[i + 1], px, py); if (q <= d) { d = q; best = i; } }
    if (best >= 0) spots.push({ x: V[best], y: V[best + 1], kind: 'end', q: d * 0.4 });
  }

  // the line pieces near the point: on them (edges) or on their extension
  const near = [];
  for (let i = 0; i + 3 < S.length; i += 4) {
    const ax = S[i], ay = S[i + 1], bx = S[i + 2], by = S[i + 3], vx = bx - ax, vy = by - ay, len2 = vx * vx + vy * vy;
    if (len2 < 1e-12) continue;
    const t = ((px - ax) * vx + (py - ay) * vy) / len2, fx = ax + t * vx, fy = ay + t * vy, off2 = d2(fx, fy, px, py);
    if (off2 > r2) continue;
    const len = Math.sqrt(len2), past = t < 0 ? -t * len : t > 1 ? (t - 1) * len : 0;
    if (past > Math.max(EXTEND_MIN, EXTEND_FACTOR * len)) continue;
    near.push({ ax, ay, bx, by, vx, vy, len, t, fx, fy, off2, on: t >= 0 && t <= 1 });
    if (near.length > 400) break;
  }

  if (opts.cross && near.length > 1) {
    let best = null, d = r2;
    const list = near.slice(0, 24);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], den = a.vx * b.vy - a.vy * b.vx;
      if (Math.abs(den) < 1e-9 * a.len * b.len) continue;
      const t = ((b.ax - a.ax) * b.vy - (b.ay - a.ay) * b.vx) / den, x = a.ax + t * a.vx, y = a.ay + t * a.vy;
      if (!opts.extend && !(a.on && b.on)) continue;
      const q = d2(x, y, px, py);
      if (q <= d) { d = q; best = [x, y]; }
    }
    if (best) spots.push({ x: best[0], y: best[1], kind: 'cross', q: d * 0.6 });
  }

  if (opts.mids) {
    let best = null, d = r2;
    for (const s of near) { const mx = (s.ax + s.bx) / 2, my = (s.ay + s.by) / 2, q = d2(mx, my, px, py); if (q <= d) { d = q; best = [mx, my]; } }
    if (best) spots.push({ x: best[0], y: best[1], kind: 'mid', q: d });
  }
  // of an end, a crossing and a midpoint within reach the nearest wins; an end and a crossing count as somewhat nearer
  if (spots.length) { const b = spots.reduce((a, c) => (c.q < a.q ? c : a)); return hit(b.x, b.y, b.kind); }

  if (opts.right && from) {       // the foot of the right angle from the last point onto a line nearby
    let best = null, d = r2;
    for (const s of near) {
      if (!s.on && !opts.extend) continue;
      const t = ((from[0] - s.ax) * s.vx + (from[1] - s.ay) * s.vy) / (s.len * s.len), x = s.ax + t * s.vx, y = s.ay + t * s.vy, q = d2(x, y, px, py);
      if (q <= d && d2(x, y, from[0], from[1]) > 1e-6) { d = q; best = [x, y]; }
    }
    if (best) return hit(best[0], best[1], 'foot');
  }

  if (opts.edges) {
    let best = null, d = r2;
    for (const s of near) if (s.on && s.off2 <= d) { d = s.off2; best = s; }
    if (best) return hit(best.fx, best.fy, 'edge');
  }
  if (opts.extend) {
    let best = null, d = r2;
    for (const s of near) if (!s.on && s.off2 <= d) { d = s.off2; best = s; }
    if (best) return hit(best.fx, best.fy, 'extend');
  }

  // nothing to stand on: keep the direction of a line nearby, or square to it
  if (from && (opts.parallel || opts.right)) {
    const dx = px - from[0], dy = py - from[1], dist = Math.hypot(dx, dy);
    if (dist > reach) {
      const ang = Math.atan2(dy, dx), wide2 = Math.max(reach * 12, 30) ** 2;
      let best = null, bestDiff = ANGLE;
      for (let i = 0; i + 3 < S.length; i += 4) {
        const ax = S[i], ay = S[i + 1], bx = S[i + 2], by = S[i + 3];
        // a line counts when it is near the point or near where the drawing came from
        const mx = (ax + bx) / 2, my = (ay + by) / 2, half2 = d2(ax, ay, bx, by) / 4;
        if (Math.min(d2(mx, my, px, py), d2(mx, my, from[0], from[1])) > wide2 + half2 + 2 * Math.sqrt(wide2 * half2)) continue;
        const base = Math.atan2(by - ay, bx - ax);
        for (const [turn, kind] of [[0, 'parallel'], [Math.PI / 2, 'square']]) {
          if ((kind === 'parallel' && !opts.parallel) || (kind === 'square' && !opts.right)) continue;
          let diff = Math.abs(ang - base - turn) % Math.PI;
          if (diff > Math.PI / 2) diff = Math.PI - diff;
          if (diff < bestDiff - 1e-9 || (best && kind === 'parallel' && best.kind === 'square' && diff < bestDiff + 1e-9)) { bestDiff = Math.min(diff, bestDiff); best = { dir: base + turn, kind }; }
        }
      }
      if (best) {
        const ux = Math.cos(best.dir), uy = Math.sin(best.dir), along = dx * ux + dy * uy;
        return hit(from[0] + along * ux, from[1] + along * uy, best.kind);
      }
    }
  }
  return miss;
}
