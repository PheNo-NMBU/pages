// Plane geometry on shapes in metres: offset copies, buffer zones, overlaps, cutting an area with a
// line and joining shapes. Rings are lists of [x, y] without the first point repeated. Pure.

import { tx } from '../mgis2x/i18n.js';
import { ringArea } from './drawing.js';

const EPS = 1e-9;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const near = (a, b, tol) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;

/** Drop points that repeat the one before (and the last when it repeats the first in a ring). */
export function tidy(pts, closed = false, tol = 1e-6) {
  const out = [];
  for (const p of pts) if (!out.length || !near(out.at(-1), p, tol)) out.push([p[0], p[1]]);
  if (closed && out.length > 1 && near(out[0], out.at(-1), tol)) out.pop();
  return out;
}

/** Where the lines through p1-p2 and p3-p4 meet, or null when they are parallel. */
function meet(p1, p2, p3, p4) {
  const d1 = sub(p2, p1), d2 = sub(p4, p3), den = cross(d1, d2);
  if (Math.abs(den) < EPS * Math.hypot(...d1) * Math.hypot(...d2)) return null;
  const t = cross(sub(p3, p1), d2) / den;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

/**
 * A line moved sideways by d metres: positive to the left of its direction, negative to the right.
 * Corners are kept sharp unless they would reach out more than four times d; those are cut off.
 */
export function offsetLine(pts, d, closed = false) {
  const p = tidy(pts, closed), n = p.length;
  if (n < 2 || d === 0) return p.map((q) => q.slice());
  const segs = [], count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = p[i], b = p[(i + 1) % n], v = sub(b, a), len = Math.hypot(...v), nx = -v[1] / len * d, ny = v[0] / len * d;
    segs.push([[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny]]);
  }
  const out = [], limit = Math.abs(d) * 4;
  const join = (s1, s2, corner) => {
    const m = meet(s1[0], s1[1], s2[0], s2[1]);
    if (m && Math.hypot(m[0] - corner[0], m[1] - corner[1]) <= limit) out.push(m);
    else out.push(s1[1], s2[0]);
  };
  if (closed) { for (let i = 0; i < segs.length; i++) join(segs[(i - 1 + segs.length) % segs.length], segs[i], p[i]); }
  else {
    out.push(segs[0][0]);
    for (let i = 1; i < segs.length; i++) join(segs[i - 1], segs[i], p[i]);
    out.push(segs.at(-1)[1]);
  }
  return tidy(out, closed);
}

/**
 * An area grown (d > 0) or shrunk (d < 0) by d metres all round.
 * @returns {number[][]|null} null when it shrinks to nothing or turns inside out
 */
export function offsetRing(ring, d) {
  const r = tidy(ring, true);
  if (r.length < 3) return null;
  const a0 = ringArea(r), left = a0 > 0 ? -d : d;      // outward is to the right of a ring drawn anticlockwise
  const out = offsetLine(r, left, true), a1 = ringArea(out);
  if (out.length < 3 || Math.sign(a1) !== Math.sign(a0) || (d < 0 && Math.abs(a1) >= Math.abs(a0))) return null;
  if (out.length === r.length) {      // every edge must still run the way it did: else it turned inside out
    for (let i = 0; i < r.length; i++) {
      const v = sub(r[(i + 1) % r.length], r[i]), w = sub(out[(i + 1) % out.length], out[i]);
      if (v[0] * w[0] + v[1] * w[1] <= 0) return null;
    }
  }
  if (d < 0 && simpleProblem(out)) return null;
  return out;
}

/** The convex hull of points, anticlockwise. */
export function convexHull(points) {
  const p = [...points].map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const turn = (o, a, b) => cross(sub(a, o), sub(b, o));
  const lower = [], upper = [];
  for (const q of p) { while (lower.length >= 2 && turn(lower.at(-2), lower.at(-1), q) <= 0) lower.pop(); lower.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && turn(upper.at(-2), upper.at(-1), q) <= 0) upper.pop(); upper.push(q); }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** A circle as a ring of `sides` points. */
export function circle(c, r, sides = 32) {
  return Array.from({ length: sides }, (_, i) => [c[0] + r * Math.cos(2 * Math.PI * i / sides), c[1] + r * Math.sin(2 * Math.PI * i / sides)]);
}

/**
 * The zone of width d around shapes: an area grows by d, a line becomes a strip 2d wide with square
 * ends, a point a circle. Several shapes: the zone around all of them together (their convex hull).
 * @param {{kind: 'plots'|'lines'|'points', coords: number[][]}[]} shapes
 */
export function bufferOf(shapes, d) {
  if (!shapes.length || !(d > 0)) return null;
  if (shapes.length === 1) {
    const s = shapes[0], c = tidy(s.coords, s.kind === 'plots');
    if (s.kind === 'plots' && c.length >= 3) return offsetRing(c, d);
    if (s.kind === 'lines' && c.length >= 2) {
      const v0 = sub(c[1], c[0]), l0 = Math.hypot(...v0), v1 = sub(c.at(-1), c.at(-2)), l1 = Math.hypot(...v1);
      const ext = [[c[0][0] - v0[0] / l0 * d, c[0][1] - v0[1] / l0 * d], ...c.slice(1, -1), [c.at(-1)[0] + v1[0] / l1 * d, c.at(-1)[1] + v1[1] / l1 * d]];
      if (c.length === 2) ext.splice(1, 0);
      const line = c.length === 2 ? [ext[0], ext.at(-1)] : ext;
      return tidy([...offsetLine(line, d), ...offsetLine(line, -d).reverse()], true);
    }
    if (c.length === 1 || s.kind === 'points') return circle(c[0], d);
  }
  const all = shapes.flatMap((s) => s.coords);
  if (all.length === 1) return circle(all[0], d);
  const hull = convexHull(all);
  if (hull.length < 3) return bufferOf([{ kind: 'lines', coords: hull }], d);
  return offsetRing(hull, d);
}

/** Is the point inside the ring (on the edge counts as inside)? */
export function pointInRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if (Math.abs(cross(sub(b, a), sub(p, a))) < 1e-9 && p[0] >= Math.min(a[0], b[0]) - 1e-9 && p[0] <= Math.max(a[0], b[0]) + 1e-9 && p[1] >= Math.min(a[1], b[1]) - 1e-9 && p[1] <= Math.max(a[1], b[1]) + 1e-9) return true;
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** Do two line pieces cross (touching at an end does not count)? */
export function piecesCross(a, b, c, d) {
  const d1 = cross(sub(b, a), sub(c, a)), d2 = cross(sub(b, a), sub(d, a)), d3 = cross(sub(d, c), sub(a, c)), d4 = cross(sub(d, c), sub(b, c));
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

/** A reason the ring is not a simple area (its edges cross), or ''. */
export function simpleProblem(ring) {
  const n = ring.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (piecesCross(ring[i], ring[(i + 1) % n], ring[j], ring[(j + 1) % n])) return tx('Its edges cross.');
  }
  return '';
}

export function isConvex(ring) {
  const n = ring.length;
  let sign = 0;
  for (let i = 0; i < n; i++) {
    const c = cross(sub(ring[(i + 1) % n], ring[i]), sub(ring[(i + 2) % n], ring[(i + 1) % n]));
    if (Math.abs(c) < EPS) continue;
    if (!sign) sign = Math.sign(c); else if (Math.sign(c) !== sign) return false;
  }
  return true;
}

/** The part of `subject` inside the convex ring `clip` (Sutherland–Hodgman). */
export function clipConvex(subject, clip) {
  const c = ringArea(clip) > 0 ? clip : [...clip].reverse();
  let out = subject.map((p) => p.slice());
  for (let i = 0; i < c.length && out.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length], inside = (p) => cross(sub(b, a), sub(p, a)) >= -EPS, input = out;
    out = [];
    for (let k = 0; k < input.length; k++) {
      const p = input[k], q = input[(k + 1) % input.length], pi = inside(p), qi = inside(q);
      if (pi) out.push(p);
      if (pi !== qi) { const m = meet(p, q, a, b); if (m) out.push(m); }
    }
  }
  return out;
}

const box = (ring) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; };

/** How much two areas overlap, in square metres. Exact when one of them is convex (plots are); else an estimate from a grid. */
export function overlapArea(a, b) {
  const ba = box(a), bb = box(b);
  if (ba[2] <= bb[0] || bb[2] <= ba[0] || ba[3] <= bb[1] || bb[3] <= ba[1]) return 0;
  if (isConvex(b)) { const r = clipConvex(a, b); return r.length >= 3 ? Math.abs(ringArea(r)) : 0; }
  if (isConvex(a)) { const r = clipConvex(b, a); return r.length >= 3 ? Math.abs(ringArea(r)) : 0; }
  const x0 = Math.max(ba[0], bb[0]), y0 = Math.max(ba[1], bb[1]), x1 = Math.min(ba[2], bb[2]), y1 = Math.min(ba[3], bb[3]), n = 60;
  let hits = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const p = [x0 + (i + 0.5) * (x1 - x0) / n, y0 + (j + 0.5) * (y1 - y0) / n]; if (pointInRing(p, a) && pointInRing(p, b)) hits++; }
  return hits * (x1 - x0) * (y1 - y0) / (n * n);
}

/**
 * Areas that overlap each other.
 * @param {{key: any, ring: number[][]}[]} items
 * @param minArea overlaps smaller than this (square metres) are left out: shared edges and rounding
 * @returns {{a: any, b: any, area: number}[]} largest first
 */
export function findOverlaps(items, minArea = 0.01) {
  const boxes = items.map((it) => box(it.ring)), cell = Math.max(1, ...boxes.map((b) => Math.max(b[2] - b[0], b[3] - b[1]))), grid = new Map(), out = [], seen = new Set();
  boxes.forEach((b, i) => {
    for (let gx = Math.floor(b[0] / cell); gx <= Math.floor(b[2] / cell); gx++) for (let gy = Math.floor(b[1] / cell); gy <= Math.floor(b[3] / cell); gy++) {
      const k = `${gx},${gy}`, list = grid.get(k) || [];
      for (const j of list) {
        const pk = j * items.length + i;
        if (seen.has(pk)) continue;
        seen.add(pk);
        const area = overlapArea(items[j].ring, items[i].ring);
        if (area > minArea) out.push({ a: items[j].key, b: items[i].key, area });
      }
      list.push(i); grid.set(k, list);
    }
  });
  return out.sort((x, y) => y.area - x.area);
}

/** Where a shape lies against a boundary: 'inside', 'crossing' or 'outside'. */
export function against(coords, boundary, closed = true) {
  const n = coords.length, m = boundary.length;
  let crossing = false;
  for (let i = 0; i < (closed ? n : n - 1) && !crossing; i++) for (let j = 0; j < m; j++) if (piecesCross(coords[i], coords[(i + 1) % n], boundary[j], boundary[(j + 1) % m])) { crossing = true; break; }
  if (crossing) return 'crossing';
  const ins = coords.map((p) => pointInRing(p, boundary));
  if (ins.every(Boolean)) return 'inside';
  return ins.some(Boolean) ? 'crossing' : 'outside';
}

/**
 * Cut an area along the line through a and b (it goes on past both).
 * @returns {number[][][]} the pieces; one piece (the ring as it was) when the line misses it
 */
export function splitRing(ring, a, b) {
  const r = tidy(ring, true), dir = sub(b, a), len = Math.hypot(...dir);
  if (r.length < 3 || len < 1e-9) return [r];
  const side = (p) => { const s = cross(dir, sub(p, a)) / len; return Math.abs(s) < 1e-7 ? 1e-7 : s; };      // a corner on the line counts as left of it
  const nodes = [];      // {p, cut?: true, t, partner}
  for (let i = 0; i < r.length; i++) {
    const p = r[i], q = r[(i + 1) % r.length], sp = side(p), sq = side(q);
    nodes.push({ p });
    if ((sp > 0) !== (sq > 0)) { const k = sp / (sp - sq), x = [p[0] + k * (q[0] - p[0]), p[1] + k * (q[1] - p[1])]; nodes.push({ p: x, cut: true, t: ((x[0] - a[0]) * dir[0] + (x[1] - a[1]) * dir[1]) / len }); }
  }
  const cuts = nodes.filter((x) => x.cut).sort((x, y) => x.t - y.t);
  if (cuts.length < 2) return [r];
  for (let i = 0; i + 1 < cuts.length; i += 2) { cuts[i].partner = cuts[i + 1]; cuts[i + 1].partner = cuts[i]; }
  const at = new Map(nodes.map((x, i) => [x, i])), used = new Set(), pieces = [];
  for (let s = 0; s < nodes.length; s++) {
    if (nodes[s].cut || used.has(s)) continue;
    const piece = [];
    let i = s, guard = 0;
    while (guard++ < nodes.length * 2) {
      if (used.has(i) && i === s && piece.length) break;
      used.add(i);
      const x = nodes[i];
      piece.push(x.p);
      if (x.cut && x.partner) { const j = at.get(x.partner); piece.push(x.partner.p); used.add(j); i = (j + 1) % nodes.length; }
      else i = (i + 1) % nodes.length;
      if (i === s) break;
    }
    const t = tidy(piece, true);
    if (t.length >= 3 && Math.abs(ringArea(t)) > 1e-6) pieces.push(t);
  }
  return pieces.length ? pieces : [r];
}

/** Cut a line at the point on it nearest to p. @returns {number[][][]} two lines, or the line as it was */
export function splitLine(line, p) {
  let best = null;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], v = sub(b, a), l2 = v[0] * v[0] + v[1] * v[1];
    const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / l2)) : 0, q = [a[0] + t * v[0], a[1] + t * v[1]], d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (!best || d < best.d) best = { d, i, q };
  }
  if (!best) return [line];
  const first = tidy([...line.slice(0, best.i + 1), best.q]), second = tidy([best.q, ...line.slice(best.i + 1)]);
  return first.length >= 2 && second.length >= 2 ? [first, second] : [line];
}

/** Put the corners of one ring that lie on an edge of the other into that edge, so shared edges match corner for corner. */
function withCornersOf(ring, other, tol) {
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], v = sub(b, a), l2 = v[0] * v[0] + v[1] * v[1];
    out.push(a);
    const on = other.map((p) => ({ p, t: l2 ? ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / l2 : 0 }))
      .filter(({ p, t }) => t > 1e-6 && t < 1 - 1e-6 && Math.abs(cross(v, sub(p, a))) / Math.sqrt(l2) <= tol)
      .sort((x, y) => x.t - y.t);
    for (const { p } of on) out.push(p);
  }
  return tidy(out, true, tol / 10);
}

/**
 * Join two areas that touch along an edge into one.
 * @returns {number[][]|null} null when they share no edge
 */
export function mergeRings(r1, r2, tol = 0.01) {
  let a = withCornersOf(tidy(r1, true), r2, tol), b = withCornersOf(tidy(r2, true), r1, tol);
  if (ringArea(a) < 0) a = a.reverse();
  if (ringArea(b) < 0) b = b.reverse();
  const key = (p, q) => `${Math.round(p[0] / tol)},${Math.round(p[1] / tol)}>${Math.round(q[0] / tol)},${Math.round(q[1] / tol)}`;
  const edges = [];
  for (const r of [a, b]) for (let i = 0; i < r.length; i++) edges.push([r[i], r[(i + 1) % r.length]]);
  const all = new Set(edges.map(([p, q]) => key(p, q)));
  const kept = edges.filter(([p, q]) => !all.has(key(q, p)));      // an edge the other ring runs the other way is inside
  if (kept.length === edges.length) return null;
  const next = new Map(kept.map(([p, q]) => [`${Math.round(p[0] / tol)},${Math.round(p[1] / tol)}`, q]));
  const ring = [kept[0][0]];
  let cur = kept[0][1], guard = 0;
  while (guard++ <= kept.length && !near(cur, ring[0], tol)) { ring.push(cur); cur = next.get(`${Math.round(cur[0] / tol)},${Math.round(cur[1] / tol)}`); if (!cur) return null; }
  if (guard > kept.length) return null;
  const out = tidy(ring, true, tol / 10);
  // corners in a straight line are one edge
  const straight = out.filter((p, i) => Math.abs(cross(sub(p, out[(i - 1 + out.length) % out.length]), sub(out[(i + 1) % out.length], p))) > 1e-6 * Math.max(1, Math.hypot(...sub(out[(i + 1) % out.length], p)) ** 2));
  return straight.length >= 3 ? straight : out;
}

/**
 * Join two lines whose ends meet (or, with `reach`, whose nearest ends are that close) into one.
 * @returns {number[][]|null}
 */
export function joinLines(l1, l2, reach = 0.01) {
  const opts = [[l1, l2], [l1, [...l2].reverse()], [[...l1].reverse(), l2], [[...l1].reverse(), [...l2].reverse()]];
  let best = null;
  for (const [x, y] of opts) { const d = Math.hypot(...sub(x.at(-1), y[0])); if (!best || d < best.d) best = { d, x, y }; }
  if (best.d > reach) return null;
  return tidy([...best.x, ...best.y]);
}

/** Does this area share an edge (a piece of one, not only a corner) with that one? */
export const sharesEdge = (r1, r2, tol = 0.01) => !!mergeRings(r1, r2, tol);
