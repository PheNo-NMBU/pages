// Guide lines: straight lines the user draws on the map to lay trials along. Pure.
// A guide is {id, name, zone, a: [x, y], b: [x, y]} in the workspace's `guides` list; a and b are
// metres in the UTM zone `zone`, and the line runs from a to b.

import { tx } from '../mgis2x/i18n.js';
import { newId } from './model.js';

export const MIN_LENGTH = 0.05;
const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** {length: metres, bearing: degrees clockwise from grid north, 0 to 360} */
export function guideInfo(g) {
  const b = (Math.atan2(g.b[0] - g.a[0], g.b[1] - g.a[1]) * 180) / Math.PI;
  return { length: len(g.a, g.b), bearing: (b + 360) % 360 };
}

/** '52.30 m · bearing 12.4°' */
export function guideText(g) {
  const { length, bearing } = guideInfo(g);
  return tx`${length.toFixed(2)} m · bearing ${bearing.toFixed(1)}°`;
}

/** A workspace with one more guide line. Throws Error when the line has no length. */
export function addGuide(ws, line, zone, name = '', id = newId('l'), group = '') {
  const a = line.a.map(Number), b = line.b.map(Number);
  if (![...a, ...b].every(Number.isFinite) || len(a, b) < MIN_LENGTH) throw new Error(tx('A guide line needs two different points.'));
  const guides = ws.guides || [];
  let n = guides.length + 1;
  while (!name && guides.some((g) => g.name === `Line ${n}`)) n++;
  return { ...ws, guides: [...guides, { id, name: name.trim() || tx`Line ${n}`, zone, a, b, ...(group ? { group } : {}) }] };
}

export const removeGuide = (ws, id) => ({ ...ws, guides: (ws.guides || []).filter((g) => g.id !== id) });
export const renameGuide = (ws, id, name) => ({ ...ws, guides: (ws.guides || []).map((g) => (g.id === id && name.trim() ? { ...g, name: name.trim() } : g)) });
export const reverseGuide = (ws, id) => ({ ...ws, guides: (ws.guides || []).map((g) => (g.id === id ? { ...g, a: g.b, b: g.a } : g)) });

// Groups: a guide may carry `group`, the name of a set of lines (the lines of one field, say). The
// workspace's `guidesOff` lists the groups that are switched off; '' stands for the lines in no group.

/** The groups in the order they first appear, lines in no group last: [{name, guides, on}] */
export function guideGroups(ws) {
  const off = new Set(ws.guidesOff || []), by = new Map();
  for (const g of ws.guides || []) { const k = g.group || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(g); }
  const names = [...by.keys()].filter((k) => k !== '');
  if (by.has('')) names.push('');
  return names.map((name) => ({ name, guides: by.get(name), on: !off.has(name) }));
}

/** The guides of the groups that are switched on. */
export function visibleGuides(ws) {
  const off = new Set(ws.guidesOff || []);
  const list = ws.guides || [], colours = ws.guideColors || {};
  if (!off.size && !list.some((g) => g.off) && !Object.keys(colours).length) return list;
  // a line without a colour of its own takes its group's; one with neither is left as it is (the usual colour)
  return list.filter((g) => !g.off && !off.has(g.group || '')).map((g) => (!g.color && colours[g.group || ''] ? { ...g, color: colours[g.group || ''] } : g));
}

export const GUIDE_COLOUR = '#d97706';
export const GUIDE_COLOURS = ['#d97706', '#257de0', '#008a17', '#ec4647', '#6a4ce2', '#0e7490', '#be185d', '#111827'];
/** The colour a line is drawn in: its own, else its group's, else the usual one. */
export const guideColor = (ws, g) => g.color || ws.guideColors?.[g.group || ''] || GUIDE_COLOUR;
const mapGuide = (ws, id, fn) => ({ ...ws, guides: (ws.guides || []).map((g) => (g.id === id ? fn(g) : g)) });
/** Show or hide one line (its group's switch still hides it with the others). */
export const toggleGuide = (ws, id, on = null) => mapGuide(ws, id, (g) => { const { off: _, ...rest } = g; return (on ?? !!g.off) ? rest : { ...rest, off: true }; });
/** A colour for one line; an empty one gives it its group's colour again. */
export const setGuideColor = (ws, id, color) => mapGuide(ws, id, (g) => { const { color: _, ...rest } = g; return color ? { ...rest, color } : rest; });
/** A colour for every line of a group ('' is the lines in no group) that has none of its own. */
export function setGuideGroupColor(ws, group, color) {
  const all = { ...(ws.guideColors || {}) };
  if (color) all[group] = color; else delete all[group];
  return { ...ws, guideColors: all };
}
/** Switch every line and every group on, or all groups off. */
export function toggleAllGuides(ws, on) {
  return { ...ws, guidesOff: on ? [] : [...new Set((ws.guides || []).map((g) => g.group || ''))], guides: on ? (ws.guides || []).map((g) => { const { off: _, ...rest } = g; return rest; }) : ws.guides };
}

export function setGuideGroup(ws, id, group) {
  const name = String(group || '').trim();
  return { ...ws, guides: (ws.guides || []).map((g) => { if (g.id !== id) return g; const { group: _, ...rest } = g; return name ? { ...rest, group: name } : rest; }) };
}

export function toggleGuideGroup(ws, group, on = null) {
  const off = new Set(ws.guidesOff || []), want = on === null ? off.has(group) : on;
  if (want) off.delete(group); else off.add(group);
  return { ...ws, guidesOff: [...off] };
}

export function renameGuideGroup(ws, group, name) {
  const to = String(name || '').trim();
  if (!group || !to || to === group) return ws;
  return { ...ws, guides: (ws.guides || []).map((g) => (g.group === group ? { ...g, group: to } : g)), guidesOff: (ws.guidesOff || []).map((k) => (k === group ? to : k)) };
}

/** The lines of a group leave it; they are not deleted. */
export const ungroupGuides = (ws, group) => ({ ...ws, guides: (ws.guides || []).map((g) => { if (g.group !== group) return g; const { group: _, ...rest } = g; return rest; }), guidesOff: (ws.guidesOff || []).filter((k) => k !== group) });

export const removeGuideGroup = (ws, group) => ({ ...ws, guides: (ws.guides || []).filter((g) => (g.group || '') !== group), guidesOff: (ws.guidesOff || []).filter((k) => k !== group) });

/** A line beside a guide, `distance` metres to its left (seen from a towards b); negative is to the right. */
export function parallelLine(g, distance) {
  const l = len(g.a, g.b), nx = (-(g.b[1] - g.a[1]) / l) * distance, ny = ((g.b[0] - g.a[0]) / l) * distance;
  return { a: [g.a[0] + nx, g.a[1] + ny], b: [g.b[0] + nx, g.b[1] + ny] };
}

/** A line at a right angle to a guide, from its end `at` ('a' or 'b'), `length` metres to the left; negative is to the right. */
export function perpendicularLine(g, at = 'a', length = null) {
  const l = len(g.a, g.b), d = length ?? l, from = at === 'b' ? g.b : g.a;
  return { a: [...from], b: [from[0] - ((g.b[1] - g.a[1]) / l) * d, from[1] + ((g.b[0] - g.a[0]) / l) * d] };
}

/** The piece of a line of several points that is nearest to a point: {a, b, distance} */
export function nearestSegment(coords, point) {
  let best = null;
  for (let i = 0; i + 1 < coords.length; i++) {
    const a = coords[i], b = coords[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], d2 = dx * dx + dy * dy;
    if (!d2) continue;
    const k = Math.min(1, Math.max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / d2));
    const distance = Math.hypot(point[0] - a[0] - k * dx, point[1] - a[1] - k * dy);
    if (!best || distance < best.distance) best = { a, b, distance };
  }
  return best;
}

/**
 * Snap a point to the nearest of `targets` within `reach` metres.
 * @param {ArrayLike<number>} targets x, y, x, y, ...
 * @returns {{point: number[], snapped: boolean}}
 */
export function snap(point, targets, reach) {
  let best = -1, d = reach * reach;
  for (let i = 0; i + 1 < targets.length; i += 2) {
    const dx = targets[i] - point[0], dy = targets[i + 1] - point[1], q = dx * dx + dy * dy;
    if (q <= d) { d = q; best = i; }
  }
  return best < 0 ? { point, snapped: false } : { point: [targets[best], targets[best + 1]], snapped: true };
}
