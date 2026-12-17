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
