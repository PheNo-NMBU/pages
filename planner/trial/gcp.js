// Ground control points around a trial: one outside each corner of the plot grid, as far from both sides as asked,
// and more along a side that is longer than the spacing, spread evenly. Pure.

const rad = (d) => (d * Math.PI) / 180;

/** The GCP settings of a design, or null when it has none: { distance (m from the plots), spacing (m, 0 = corners only) }. */
export function normalizeGcp(g) {
  if (!g || g.on === false) return null;
  const distance = Number(g.distance), spacing = Number(g.spacing);
  if (!Number.isFinite(distance) || distance < 0) return null;
  return { distance, spacing: Number.isFinite(spacing) && spacing > 0 ? spacing : 0 };
}

/**
 * Where the GCPs go, in map coordinates.
 * @param size [width, height] of the plot grid in metres; origin its bottom-left corner on the map; angle in degrees
 * @returns [{ coords: [[x, y]], label, attrs }]
 */
export function gcpPoints(size, origin, angle, gcp) {
  const g = normalizeGcp(gcp);
  if (!g) return [];
  const [w, h] = size, d = g.distance, ca = Math.cos(rad(angle)), sa = Math.sin(rad(angle)), [ox, oy] = origin;
  const at = (x, y) => [ox + x * ca - y * sa, oy + x * sa + y * ca];
  // the ring around the grid, counter-clockwise from bottom-left: each side from corner to corner
  const ring = [[-d, -d], [w + d, -d], [w + d, h + d], [-d, h + d]];
  const local = [];
  for (let i = 0; i < 4; i++) {
    const a = ring[i], b = ring[(i + 1) % 4], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const parts = g.spacing ? Math.max(1, Math.ceil(len / g.spacing - 1e-9)) : 1;
    for (let k = 0; k < parts; k++) local.push([a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts]);
  }
  return local.map(([x, y], i) => ({ id: `gcp-${i + 1}`, coords: [at(x, y)], label: `GCP ${i + 1}`, attrs: { NAME: `GCP ${i + 1}`, NUMBER: i + 1 } }));
}

// ---- the target on the ground: only ever drawn, never a shape of a layer ----

/** The side of the checkered square laid out at a GCP, in metres. */
export const GCP_SIDE = 0.5;

/** Is this points layer one of GCPs? By its name, as the trial builder writes it: '<trial>_GCP'. */
export const isGcpLayer = (layer) => layer?.kind === 'points' && /(^|[^a-z])gcps?$/i.test(String(layer.name || '').trim());

/**
 * The square around a GCP, turned with the field: its outline and the two dark quarters (rings of corners, not closed).
 * @param {number} angle degrees counter-clockwise
 */
export function gcpTarget([x, y], angle = 0, side = GCP_SIDE) {
  const ca = Math.cos(rad(angle)), sa = Math.sin(rad(angle)), r = side / 2;
  const at = (u, v) => [x + (u * ca - v * sa) * r, y + (u * sa + v * ca) * r];
  return {
    outline: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)],
    dark: [[at(-1, 0), at(0, 0), at(0, 1), at(-1, 1)], [at(0, -1), at(1, -1), at(1, 0), at(0, 0)]],
  };
}

const slope = (a, b) => (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;

/** An angle brought to -45…45 degrees by quarter turns, so that a square looks the same whichever side it was measured on. */
const square = (a) => a - 90 * Math.round(a / 90);

/** The direction of a field's sides in degrees (-45…45): the longest side of its first plot, else the tightest rectangle around the points. */
export function fieldAngle(plots, points) {
  const ring = plots?.find((f) => f.coords.length >= 3)?.coords;
  if (ring) {
    let best = 0, angle = 0;
    ring.forEach((a, i) => { const b = ring[(i + 1) % ring.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best + 1e-6) { best = l; angle = slope(a, b); } });
    return square(angle);
  }
  const hull = hullOf(points || []);
  let least = Infinity, angle = 0;
  hull.forEach((a, i) => {
    const b = hull[(i + 1) % hull.length], t = slope(a, b), c = Math.cos(rad(t)), s = Math.sin(rad(t));
    const u = hull.map(([x, y]) => (x - a[0]) * c + (y - a[1]) * s), v = hull.map(([x, y]) => (y - a[1]) * c - (x - a[0]) * s);
    const area = (Math.max(...u) - Math.min(...u)) * (Math.max(...v) - Math.min(...v));
    if (area < least - 1e-6) { least = area; angle = t; }
  });
  return square(angle);
}

/** The corners of the tightest outline around points, counter-clockwise. */
function hullOf(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1) { const [a, b] = out.slice(-2); if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break; out.pop(); }
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
