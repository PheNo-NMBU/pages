// Field outlines: one polygon around all plots of a layer. Computed in the project's
// own coordinates (metres) before conversion, so a rectangle stays a rectangle on the ground.

import { tx } from './i18n.js';

/** Absolute area of a ring (closed or not). */
export function polygonArea(pts) {
  const n = pts.length;
  if (n < 3) return 0;
  const [ox, oy] = pts[0];  // work near zero: map coordinates are millions of metres
  let s = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
    s += (x1 - ox) * (y2 - oy) - (x2 - ox) * (y1 - oy);
  }
  return Math.abs(s) / 2;
}

/** Convex hull, counter-clockwise, first point not repeated. */
export function convexHull(points) {
  const seen = new Set(), pts = [];
  for (const [x, y] of points) {
    const k = `${x},${y}`;
    if (!seen.has(k)) { seen.add(k); pts.push([x, y]); }
  }
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length <= 2) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower.at(-2), lower.at(-1), p) <= 0) lower.pop();
    lower.push(p);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper.at(-2), upper.at(-1), p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** The 4 corners of the smallest rectangle (any rotation) around the points. */
export function minAreaRectangle(points) {
  const real = convexHull(points);
  if (real.length < 3) return real;
  const [ox, oy] = real[0];  // work near zero, add the origin back at the end
  const hull = real.map(([x, y]) => [x - ox, y - oy]);
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const [x1, y1] = hull[i], [x2, y2] = hull[(i + 1) % hull.length];
    const ang = Math.atan2(y2 - y1, x2 - x1), c = Math.cos(ang), s = Math.sin(ang);
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * s, v = -x * s + y * c;
      if (u < umin) umin = u; if (u > umax) umax = u;
      if (v < vmin) vmin = v; if (v > vmax) vmax = v;
    }
    const area = (umax - umin) * (vmax - vmin);
    if (!best || area < best.area - 1e-12) best = { area, c, s, umin, umax, vmin, vmax };
  }
  const { c, s, umin, umax, vmin, vmax } = best;
  const back = (u, v) => [ox + u * c - v * s, oy + u * s + v * c];
  return [back(umin, vmin), back(umax, vmin), back(umax, vmax), back(umin, vmax)];
}

/**
 * Outline of a polygon layer's plots, or null when there is nothing to outline.
 * method: 'corners' (4 field corners) or 'hull'. A warning is set when the outline
 * is more than fitRatio times the summed plot area.
 */
export function fieldOutline(features, method = 'corners', fitRatio = 1.5) {
  const pts = [];
  let plotArea = 0, plots = 0;
  for (const f of features) {
    if (f.coords.length >= 3) {
      for (const p of f.coords) pts.push(p);
      plotArea += polygonArea(f.coords);
      plots++;
    }
  }
  if (!plots) return null;
  const ring = method === 'hull' ? convexHull(pts) : minAreaRectangle(pts);
  if (ring.length < 3) return null;
  const area = polygonArea(ring), ratio = plotArea > 0 ? area / plotArea : null;
  const warning = ratio !== null && ratio > fitRatio
    ? tx`outline is ${ratio.toFixed(1)}x the plot area: check for stray plots${method === 'corners' ? tx(' or use Hull') : ''}` : '';
  return { ring, method, plots, area, plotArea, ratio, warning };
}
