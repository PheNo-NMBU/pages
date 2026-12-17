// Farms kept in the workspace (ws.farms): a name and the layer whose areas are its boundary. A field whose middle
// lies inside one of those areas belongs to that farm, which the machine export then fills in. Pure.

import { pointInPolygon } from './trial/record.js';

/** A clean list: each with an id, a name and the id of its boundary layer (or null while it has none). */
export function normalizeFarms(list) {
  const out = [], names = new Set();
  for (const f of Array.isArray(list) ? list : []) {
    const name = String(f?.name ?? '').trim().slice(0, 80);
    if (!name || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    out.push({ id: String(f.id || `farm-${out.length + 1}`), name, boundary: f.boundary ? String(f.boundary) : null });
  }
  return out;
}

/** The middle of all the shapes of a field (the mean of its points), in the field's own coordinates, or null. */
export function middleOf(layers) {
  let x = 0, y = 0, n = 0;
  for (const l of layers || []) for (const f of l.features || []) for (const p of f.coords || []) { if (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0])) { x += p[0]; y += p[1]; n++; } }
  return n ? [x / n, y / n] : null;
}

/**
 * The farm a field lies in, or null.
 * @param ws the workspace; shapes field id -> layers; convert(fromEpsg, toEpsg) -> (point) => point
 */
export function farmOfField(ws, shapes, fieldId, convert = () => (p) => p) {
  const f = ws.fields?.[fieldId], mid = middleOf(shapes?.[fieldId]);
  if (!f || !mid) return null;
  for (const farm of normalizeFarms(ws.farms)) {
    const b = farm.boundary && ws.fields?.[farm.boundary];
    if (!b || farm.boundary === fieldId) continue;
    const to = convert(f.epsg, b.epsg);
    if (!to) continue;
    const at = to(mid);
    for (const l of shapes?.[farm.boundary] || []) for (const ft of l.features || []) {
      const ring = ft.coords;
      if (Array.isArray(ring) && ring.length >= 3 && pointInPolygon(at, ring)) return farm;
    }
  }
  return null;
}

/** The one farm all these fields lie in, or null when they lie in none or in more than one. */
export function farmOfFields(ws, shapes, ids, convert) {
  const found = new Set(ids.map((id) => farmOfField(ws, shapes, id, convert)?.name || ''));
  return found.size === 1 && !found.has('') ? [...found][0] : null;
}
