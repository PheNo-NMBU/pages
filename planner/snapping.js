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

// How far things catch, in pixels on the screen: up to `far` for a corner with little around it, always from `near`;
// `usual` is for what cannot be seen (extensions, directions) and for a tap on a point already drawn.
// A finger covers more of the map than a pointer does.
const REACH = {
  mouse: { near: 9, usual: 12, far: 24 },
  touch: { near: 15, usual: 22, far: 40 },
  drag: { near: 9, usual: 12, far: 16 },       // the corners of a trial being dragged: four at once, and seen while it moves
};
const RIVAL = 0.55;                    // what catches must be this much nearer than the next corner, or the next line beside it: between them there is room
const LINE_FAR = 0.7;                  // a line or a midpoint never catches from as far as a corner
const ON_LINE = 0.35;                  // a point this much nearer to an edge than to a far corner is meant for the edge

/** The reach of a pointer ('mouse', 'touch' or 'drag') in metres, at `resolution` metres to a pixel. */
export function reachFor(pointer, resolution) {
  const r = REACH[pointer] || REACH.mouse;
  return { near: r.near * resolution, usual: r.usual * resolution, far: r.far * resolution };
}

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
 * Catch a point. How far a thing catches depends on what is around the point: a corner on its own from `reach.far`, one among
 * others only while it is clearly nearer than the next, and everything from `reach.near`.
 * @param point where the finger or pointer is
 * @param geom from snapGeometry
 * @param reach {{near: number, usual: number, far: number}} metres, from reachFor
 * @param opts which kinds are on (SNAP_DEFAULT)
 * @param from the point drawn before this one, for right angle and parallel; null for a first point. It is never caught itself.
 * @returns {{point: number[], snapped: boolean, kind: string}} kind '' when nothing caught
 */
export function snapPoint(point, geom, reach, opts = SNAP_DEFAULT, from = null) {
  const miss = { point, snapped: false, kind: '' };
  if (!opts.on || !geom) return miss;
  const [px, py] = point, V = geom.vertices, S = geom.segments, { near: close, usual, far } = reach;
  const hit = (x, y, kind) => ({ point: [x, y], snapped: true, kind });
  const isFrom = (x, y) => !!from && d2(x, y, from[0], from[1]) < 1e-6;
  const spots = [];

  /** How far a spot catches: less when another corner is about as near. One closer to the spot than `close` is the same place on the screen. */
  const spotReach = (x, y) => {
    let d = Infinity;
    const c2 = close * close;
    for (let i = 0; i + 1 < V.length; i += 2) { const q = d2(V[i], V[i + 1], px, py); if (q < d && d2(V[i], V[i + 1], x, y) > c2) d = q; }
    return Math.max(close, RIVAL * Math.sqrt(d));
  };

  if (opts.ends) {
    let best = -1, d = far * far;
    for (let i = 0; i + 1 < V.length; i += 2) { const q = d2(V[i], V[i + 1], px, py); if (q <= d && !isFrom(V[i], V[i + 1])) { d = q; best = i; } }
    if (best >= 0) {
      const x = V[best], y = V[best + 1], off = Math.sqrt(d);
      if (off <= close || off <= spotReach(x, y)) spots.push({ x, y, kind: 'end', off, q: d * 0.4, sure: usual });
    }
  }

  // the line pieces near the point: on them (edges) or on their extension
  let near = [], limit = far;
  for (let i = 0; i + 3 < S.length; i += 4) {
    const ax = S[i], ay = S[i + 1], bx = S[i + 2], by = S[i + 3], vx = bx - ax, vy = by - ay, len2 = vx * vx + vy * vy;
    if (len2 < 1e-12) continue;
    const t = ((px - ax) * vx + (py - ay) * vy) / len2, fx = ax + t * vx, fy = ay + t * vy, off = Math.sqrt(d2(fx, fy, px, py));
    if (off > limit) continue;
    const len = Math.sqrt(len2), past = t < 0 ? -t * len : t > 1 ? (t - 1) * len : 0;
    if (past > Math.max(EXTEND_MIN, EXTEND_FACTOR * len)) continue;
    near.push({ ax, ay, bx, by, vx, vy, len, t, fx, fy, off, on: t >= 0 && t <= 1 });
    if (near.length >= 800) { near.sort((a, b) => a.off - b.off); near = near.slice(0, 400); limit = near[399].off; }     // far out on the map: the nearest are enough
  }
  near.sort((a, b) => b.on - a.on || a.off - b.off);

  /** How far a line catches: less when another line beside it is about as near. `all` counts extensions as lines too. */
  const lineReach = (s, all = false) => {
    let room = Infinity;
    for (let i = 0; i + 3 < S.length; i += 4) {
      const ax = S[i], ay = S[i + 1], vx = S[i + 2] - ax, vy = S[i + 3] - ay, len = Math.hypot(vx, vy);
      if (len < 1e-6 || Math.abs(vx * s.vy - vy * s.vx) > 0.5 * len * s.len) continue;       // more than 30 degrees apart: not beside it
      const off = Math.abs((px - ax) * vy - (py - ay) * vx) / len;
      if (off >= room || Math.abs((s.fx - ax) * vy - (s.fy - ay) * vx) / len <= close) continue;
      const t = ((px - ax) * vx + (py - ay) * vy) / (len * len);
      if (all ? (t < 0 ? -t : t - 1) * len <= Math.max(EXTEND_MIN, EXTEND_FACTOR * len) : t >= 0 && t <= 1) room = off;
    }
    return Math.max(close * LINE_FAR, RIVAL * room);
  };
  const lineFar = Math.max(usual, far * LINE_FAR);
  const edge = near.length && near[0].on ? near[0] : null;       // the nearest edge
  let edgeReach = -1;
  const reachOfEdge = () => (edgeReach < 0 ? (edgeReach = Math.min(lineReach(edge), lineFar)) : edgeReach);

  if (opts.cross && near.length > 1) {
    let best = null, d = far * far;
    const list = near.slice(0, 24);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], den = a.vx * b.vy - a.vy * b.vx;
      if (Math.abs(den) < 1e-9 * a.len * b.len) continue;
      const t = ((b.ax - a.ax) * b.vy - (b.ay - a.ay) * b.vx) / den, x = a.ax + t * a.vx, y = a.ay + t * a.vy;
      const u = ((b.ax - a.ax) * a.vy - (b.ay - a.ay) * a.vx) / den, real = t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9;
      if (!real && !opts.extend) continue;
      const q = d2(x, y, px, py);
      if (q <= d && (real || q <= usual * usual) && !isFrom(x, y)) { d = q; best = [x, y]; }       // where only extensions cross there is nothing to see: no further than usual
    }
    if (best) {
      const off = Math.sqrt(d);
      if (off <= close || off <= spotReach(best[0], best[1])) spots.push({ x: best[0], y: best[1], kind: 'cross', off, q: d * 0.6, sure: usual });
    }
  }

  if (opts.mids) {
    let best = null, d = lineFar * lineFar;
    for (const s of near) { const mx = (s.ax + s.bx) / 2, my = (s.ay + s.by) / 2, q = d2(mx, my, px, py); if (q <= d && !isFrom(mx, my)) { d = q; best = { x: mx, y: my, s }; } }
    if (best) {
      const off = Math.sqrt(d);
      if (off <= close || off <= Math.min(best.s.len / 4, lineReach(best.s))) spots.push({ x: best.x, y: best.y, kind: 'mid', off, q: d, sure: close });
    }
  }
  // of an end, a crossing and a midpoint within reach the nearest wins; an end and a crossing count as somewhat nearer.
  // One further off gives way to an edge right under the point: whoever follows an edge is not pulled along it
  const onEdge = (o) => opts.edges && edge && o.off > o.sure && edge.off < ON_LINE * o.off && edge.off <= reachOfEdge();
  const meant = spots.filter((o) => !onEdge(o));
  if (meant.length) { const b = meant.reduce((a, c) => (c.q < a.q ? c : a)); return hit(b.x, b.y, b.kind); }

  if (opts.right && from) {       // the foot of the right angle from the last point onto a line nearby
    let best = null, d = usual * usual;
    for (const s of near) {
      if (!s.on && !opts.extend) continue;
      const t = ((from[0] - s.ax) * s.vx + (from[1] - s.ay) * s.vy) / (s.len * s.len), x = s.ax + t * s.vx, y = s.ay + t * s.vy, q = d2(x, y, px, py);
      if (q <= d && !isFrom(x, y)) { d = q; best = { s, x, y }; }
    }
    if (best && Math.sqrt(d) <= Math.max(close, lineReach(best.s, !best.s.on))) return hit(best.x, best.y, 'foot');
  }

  if (opts.edges && edge && edge.off <= reachOfEdge() && !isFrom(edge.fx, edge.fy)) return hit(edge.fx, edge.fy, 'edge');
  if (opts.extend) {
    const best = near.find((s) => !s.on);
    if (best && best.off <= usual && best.off <= lineReach(best, true)) return hit(best.fx, best.fy, 'extend');
  }

  // nothing to stand on: keep the direction of a line nearby, or square to it
  if (from && (opts.parallel || opts.right)) {
    const dx = px - from[0], dy = py - from[1], dist = Math.hypot(dx, dy);
    if (dist > usual) {
      const ang = Math.atan2(dy, dx), wide2 = Math.max(usual * 12, 30) ** 2;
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
        // over a long way the same few degrees are many metres: a direction pulls no further than an edge does
        if (Math.abs(dx * uy - dy * ux) <= usual) return hit(from[0] + along * ux, from[1] + along * uy, best.kind);
      }
    }
  }
  return miss;
}
