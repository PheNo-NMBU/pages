// Shapes drawn by hand on the map: which layers they may go to, what a finished shape needs, and what ends the adding.
// Pure: no DOM, no map.

import { tx } from '../mgis2x/i18n.js';

export const DRAW_KINDS = [
  { key: 'plots', label: tx('Area'), noun: 'area', sub: tx('A shape with corners: a field edge, a building, a wet spot'), need: 3 },
  { key: 'lines', label: tx('Line'), noun: 'line', sub: tx('A path, a pipe, a fence; as many bends as you like'), need: 2 },
  { key: 'points', label: 'Point', noun: 'point', sub: tx('A sensor, a well, a gate'), need: 1 },
];
export const DRAWN_SOURCE = 'drawn here';
export const kindOf = (key) => DRAW_KINDS.find((k) => k.key === key) || DRAW_KINDS[0];

/** The corners as they are kept: no point twice in a row, and an area is not closed by repeating its first point. */
export function cleanCoords(kind, coords) {
  const out = [];
  for (const p of coords || []) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const last = out.at(-1);
    if (last && Math.abs(last[0] - p[0]) < 1e-6 && Math.abs(last[1] - p[1]) < 1e-6) continue;
    out.push([p[0], p[1]]);
  }
  if (kind === 'plots' && out.length > 1 && Math.abs(out[0][0] - out.at(-1)[0]) < 1e-6 && Math.abs(out[0][1] - out.at(-1)[1]) < 1e-6) out.pop();
  return kind === 'points' ? out.slice(0, 1) : out;
}

/** '' when the shape can be kept, else what is wrong with it. */
export function shapeProblem(kind, coords) {
  const c = cleanCoords(kind, coords), k = kindOf(kind);
  if (c.length < k.need) return kind === 'plots' ? tx('An area needs at least three corners.') : kind === 'lines' ? tx('A line needs at least two points.') : tx('Tap the map to set the point.');
  if (kind === 'plots' && Math.abs(ringArea(c)) < 1e-6) return tx('These corners lie on one line, so the area is empty.');
  return '';
}

export function ringArea(c) {
  let a = 0;
  for (let i = 0; i < c.length; i++) { const p = c[i], q = c[(i + 1) % c.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}
export function pathLength(c, closed = false) {
  let d = 0;
  for (let i = 1; i < c.length; i++) d += Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1]);
  if (closed && c.length > 2) d += Math.hypot(c[0][0] - c.at(-1)[0], c[0][1] - c.at(-1)[1]);
  return d;
}
/** What a shape measures, as text: '1 250 m², 150 m around' or '84.2 m'. Coordinates in metres. */
export function measureText(kind, coords) {
  const c = cleanCoords(kind, coords), n = (v) => (v >= 100 ? Math.round(v).toLocaleString('en').replace(/,/g, ' ') : v.toFixed(1));
  if (kind === 'plots' && c.length >= 3) return tx`${n(Math.abs(ringArea(c)))} m², ${n(pathLength(c, true))} m around`;
  if (kind === 'lines' && c.length >= 2) return `${n(pathLength(c))} m`;
  return '';
}

/**
 * The layers a hand-drawn shape of this kind can be added to: layers from files or drawn here, never a trial, never AB lines.
 * Groups that are not tied to a season come first.
 * @returns {{key, fieldId, n, groupId, group, label, count, columns, epsg, permanent}[]}
 */
export function drawTargets(ws, kind) {
  const out = [];
  const groups = [...ws.groups.filter((g) => g.permanent), ...ws.groups.filter((g) => !g.permanent)];
  for (const g of groups) for (const id of g.fields) {
    const f = ws.fields[id];
    if (!f || f.trial) continue;
    f.layers.forEach((l, n) => {
      if (l.kind !== kind) return;
      out.push({ key: `${id}|${n}`, fieldId: id, n, groupId: g.id, group: g.name, label: f.layers.length > 1 ? `${f.name}: ${l.name}` : f.name, count: l.count, columns: l.columns || [], epsg: f.epsg, permanent: !!g.permanent });
    });
  }
  return out;
}

/** One shape as it is kept in a layer. Empty values are left out. */
export function newFeature(kind, coords, label = '', attrs = {}) {
  const a = {};
  for (const [k, v] of Object.entries(attrs || {})) { const t = String(v ?? '').trim(); if (t) a[k] = t; }
  return { coords: cleanCoords(kind, coords), label: String(label || '').trim(), attrs: a };
}

/** A name for the next shape: 'Area 4' after three areas. */
export function nextLabel(kind, features) {
  const noun = kindOf(kind).label, used = new Set((features || []).map((f) => f.label));
  for (let i = (features || []).length + 1; ; i++) if (!used.has(`${noun} ${i}`)) return `${noun} ${i}`;
}

// What the user does while a layer is being added to. Looking around, switching things on and off and styling
// belong to drawing; starting other work ends it. Menus are neither: what is picked from them decides.
const KEEPS = new Set(['search', 'pick', 'pick-mode', 'pick-all', 'pick-none', 'pick-group', 'g-zoom', 'f-zoom', 'g-expand', 'g-toggle', 'f-toggle', 't-toggle', 'perm-toggle',
  'i-compact', 'i-toggle', 'i-opacity', 'i-zoom', 'cat-filter', 'g-style', 'g-menu', 'f-menu', 'l-menu', 'lg-menu', 'lg-toggle', 'l-toggle', 'lg-all', 'bg', 'draw', 'draw-done', 'pick-section', 'expand-all', 'i-group', 'i-gmenu', 'i-gzoom', 'i-gexpand', 'i-gtoggle', 'i-menu', 'i-sort', 'f-expand', 'fl-toggle']);
const ENDS = new Set(['new-trial', 'new-guide', 'bin', 'bulk', 'order', 'cats-manage', 'zone', 'export', 'import', 'workspace', 'builder', 'table-other', 'remove', 'move', 'copy', 'names-in', 'flight', 'fill', 'stake']);
/** Does adding to a layer go on after this action? Unknown actions do not end it: better to stay than to drop the user's work mode. */
export function keepsEditing(act) {
  if (KEEPS.has(act)) return true;
  return !ENDS.has(act);
}
