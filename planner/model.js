// The workspace: season groups, their fields and styles. Pure functions; each returns a new
// workspace and never changes the one it was given. Shapes themselves are kept apart (by field id).

import { tx } from '../mgis2x/i18n.js';
import { assignGroups, layerRole } from '../mgis2x/groups.js';

export const PALETTE = ['#0f766e', '#e65100', '#1565c0', '#c2185b', '#f9a825', '#6a1b9a', '#2e7d32', '#00acc1', '#d84315', '#5d4037', '#9e9d24', '#3949ab'];
export const TYPE_SWITCHES = [
  { key: 'plots', label: tx('Plots') }, { key: 'lines', label: tx('Lines') }, { key: 'ab', label: tx('AB lines') },
  { key: 'points', label: tx('Points') }, { key: 'labels', label: tx('Labels') },
];
export const POINT_SHAPES = ['circle', 'square', 'triangle'];
export const WORKSPACE_SCHEMA = 'pheno-planner-workspace';

let counter = 0;
/** A new id; unique within this browser. */
export const newId = (prefix) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export function emptyWorkspace() {
  return { zone: null, background: 'topo', groups: [], fields: {}, bin: [], guides: [], guidesOff: [] };
}

/** Line types for lines, AB lines and the outlines of areas. `dash` is in line widths; null is an unbroken line. */
export const LINE_TYPES = [
  { key: 'solid', label: tx('Solid'), dash: null },
  { key: 'dashed', label: tx('Dashed'), dash: [4, 3] },
  { key: 'long', label: tx('Long dashes'), dash: [8, 4] },
  { key: 'short', label: tx('Short dashes'), dash: [2, 2] },
  { key: 'dotted', label: tx('Dotted'), dash: [0.1, 2.5], round: true },
  { key: 'dashdot', label: tx('Dash and dot'), dash: [5, 2.5, 0.1, 2.5], round: true },
  { key: 'dashdotdot', label: tx('Dash and two dots'), dash: [5, 2.5, 0.1, 2.5, 0.1, 2.5], round: true },
];

/** The line type of a saved value; older files hold true (dashed) or false (solid). */
export function lineType(value, fallback = 'solid') {
  if (value === true) return 'dashed';
  return LINE_TYPES.some((t) => t.key === value) ? value : fallback;
}

/** The dash pattern in pixels for a line of this type and width, and whether its ends are round. */
export function dashOf(type, width) {
  const t = LINE_TYPES.find((x) => x.key === type);
  if (!t || !t.dash) return { dash: null, cap: 'butt' };
  const w = Math.max(2, width);
  return { dash: t.dash.map((n) => Math.round(n * w * 10) / 10), cap: t.round ? 'round' : 'butt' };
}

/**
 * A colour that stands apart from this one: the opposite hue, strong and of middle lightness.
 * AB lines take it, so they are told from the plots of their own season.
 */
export function apartColor(hex) {
  const c = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#888888';
  const n = parseInt(c.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  let hue = 0;
  if (d > 0.02) hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue = ((hue * 60 + 180) % 360 + 360) % 360;
  const light = l > 0.5 ? 0.32 : 0.6, sat = 0.85;
  const k = (1 - Math.abs(2 * light - 1)) * sat, x = k * (1 - Math.abs((hue / 60) % 2 - 1)), m = light - k / 2;
  const [r2, g2, b2] = hue < 60 ? [k, x, 0] : hue < 120 ? [x, k, 0] : hue < 180 ? [0, k, x] : hue < 240 ? [0, x, k] : hue < 300 ? [x, 0, k] : [k, 0, x];
  return `#${[r2, g2, b2].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')}`;
}

export function defaultStyle(color) {
  return {
    mode: 'one', color, colorBy: '',      // colorBy: '' | 'category' | 'attr:<column>' (see colorby.js)
    polygon: { color, width: 2, fill: true, opacity: 25, dash: 'solid' },
    line: { color, width: 2, dash: 'solid' },
    ab: { color: '', width: 2, dash: 'dashed' },   // color '': a colour apart from the plots, worked out
    point: { color, size: 8, shape: 'circle' },
    label: { source: 'label', size: 12 },
  };
}

/** The style a season starts with, in the colour it has now. */
export function resetStyle(ws, id) {
  return mapGroup(ws, id, (g) => ({ ...g, style: defaultStyle(g.style.color) }));
}

/** Looks that come with the app. They hold no colour: a season keeps its own. */
export const BUILT_IN_PRESETS = [
  { id: 'builtin:outline', name: tx('Outlines only'), sub: tx('No fill, a thicker outline'), patch: { polygon: { fill: false, width: 3 } } },
  { id: 'builtin:light', name: tx('Light'), sub: tx('Thin lines and a faint fill'), patch: { polygon: { fill: true, opacity: 10, width: 1 }, line: { width: 1 }, ab: { width: 1 } } },
  { id: 'builtin:dotted', name: tx('Dotted outlines'), sub: tx('Dotted plot outlines, AB lines dash and dot'), patch: { polygon: { dash: 'dotted' }, ab: { dash: 'dashdot' } } },
];

const cloneStyle = (style) => JSON.parse(JSON.stringify(style));

/**
 * Keep the look of a season as a preset. Presets live in the workspace, so they travel with its
 * file, the backup and a shared folder. A preset of the same name is replaced.
 */
export function saveStylePreset(ws, groupId, name, id = newId('p')) {
  const g = ws.groups.find((x) => x.id === groupId), n = (name || '').trim().slice(0, 60);
  if (!g || !n) return ws;
  const { unique: _u, ...style } = cloneStyle(g.style);
  const rest = (ws.stylePresets || []).filter((p) => p.name.toLowerCase() !== n.toLowerCase());
  return { ...ws, stylePresets: [...rest, { id, name: n, style }] };
}

export function removeStylePreset(ws, presetId) {
  const rest = (ws.stylePresets || []).filter((p) => p.id !== presetId);
  const { stylePresets: _p, ...bare } = ws;
  return rest.length ? { ...ws, stylePresets: rest } : bare;
}

/**
 * Give a season the look of a preset (saved or built in).
 * @param {boolean} colours also take the preset's colours; else the season keeps its own colours
 */
export function applyStylePreset(ws, groupId, presetId, colours = false) {
  const built = BUILT_IN_PRESETS.find((p) => p.id === presetId);
  if (built) return setStyle({ ...resetStyle(ws, groupId) }, groupId, built.patch);
  const p = (ws.stylePresets || []).find((x) => x.id === presetId);
  if (!p) return ws;
  return mapGroup(ws, groupId, (g) => {
    const base = defaultStyle(colours ? p.style.color || g.style.color : g.style.color), style = cloneStyle(p.style), now = g.style;
    const merged = { ...base, ...style, polygon: { ...base.polygon, ...style.polygon }, line: { ...base.line, ...style.line }, ab: { ...base.ab, ...style.ab }, point: { ...base.point, ...style.point }, label: { ...base.label, ...style.label } };
    if (!colours) {
      merged.mode = now.mode; merged.color = now.color;
      merged.polygon.color = now.polygon?.color || now.color; merged.line.color = now.line?.color || now.color;
      merged.point.color = now.point?.color || now.color; merged.ab.color = now.ab?.color || '';
    }
    return { ...g, style: merged };
  });
}

/** Give every other season the line types and widths of this one. Protected seasons are left alone. */
export function lineTypesToAll(ws, groupId) {
  const from = ws.groups.find((x) => x.id === groupId);
  if (!from) return ws;
  const s = from.style, d = defaultStyle(s.color);
  const part = (k) => ({ width: s[k]?.width ?? d[k].width, dash: lineType(s[k]?.dash, d[k].dash) });
  return { ...ws, groups: ws.groups.map((g) => (g.id === groupId || g.protected ? g
    : { ...g, style: { ...g.style, polygon: { ...g.style.polygon, ...part('polygon') }, line: { ...g.style.line, ...part('line') }, ab: { ...(g.style.ab || d.ab), ...part('ab') } } })) };
}

/** The first palette colour no group uses yet (then the palette repeats). */
export function nextColor(ws) {
  const used = new Set(ws.groups.map((g) => g.style.color.toLowerCase()));
  return PALETTE.find((c) => !used.has(c)) || PALETTE[ws.groups.length % PALETTE.length];
}

const uniqueName = (name, taken) => {
  const base = (name || '').trim() || tx('Season');
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} (${n})`)) n++;
  return `${base} (${n})`;
};

/** permanent: not a season but a group for what stays from year to year (sensors, reference features, boundaries). */
export function addGroup(ws, name, id = newId('g'), permanent = false) {
  const group = {
    id, name: uniqueName(name, ws.groups.map((g) => g.name)), visible: true,
    types: { plots: true, lines: true, ab: true, points: true, labels: true },
    style: defaultStyle(nextColor(ws)), fields: [], ...(permanent ? { permanent: true } : {}),
  };
  return { ...ws, groups: [...ws.groups, group] };
}

const mapGroup = (ws, id, fn) => ({ ...ws, groups: ws.groups.map((g) => (g.id === id ? fn(g) : g)) });

export function renameGroup(ws, id, name) {
  const taken = ws.groups.filter((g) => g.id !== id).map((g) => g.name);
  return mapGroup(ws, id, (g) => ({ ...g, name: uniqueName(name, taken) }));
}

/** Remove a group and its fields from the workspace. Returns [workspace, removed field ids]. */
export function removeGroup(ws, id) {
  const g = ws.groups.find((x) => x.id === id);
  if (!g) return [ws, []];
  const fields = { ...ws.fields };
  for (const f of g.fields) delete fields[f];
  return [{ ...ws, groups: ws.groups.filter((x) => x.id !== id), fields }, g.fields];
}

/** Move a group one place up (-1) or down (+1) in the list. The first group draws on top. */
export function moveGroup(ws, id, step) {
  const i = ws.groups.findIndex((g) => g.id === id), j = i + step;
  if (i < 0 || j < 0 || j >= ws.groups.length || ws.groups[i].locked || ws.groups[j].locked) return ws;
  const groups = ws.groups.slice();
  [groups[i], groups[j]] = [groups[j], groups[i]];
  return { ...ws, groups };
}

export const toggleGroup = (ws, id, on) => mapGroup(ws, id, (g) => ({ ...g, visible: on ?? !g.visible }));
/** Switch a layer type of a group. It counts for every layer of that type, so layers shown on their own (`shown`) follow it again. */
export function toggleType(ws, id, type, on) {
  const next = mapGroup(ws, id, (g) => ({ ...g, types: { ...g.types, [type]: on ?? !g.types[type] } }));
  const fields = { ...next.fields };
  for (const k of next.groups.find((g) => g.id === id)?.fields || []) {
    const f = fields[k];
    if (f?.shown) fields[k] = withShown(f, f.shown.filter((n) => f.layers[n] && switchFor(f.layers[n]) !== type));
  }
  return { ...next, fields };
}
/** `shown`: the layers of a field (by place) that are drawn although their type is switched off in the season. */
function withShown(field, list) {
  const { shown: _, ...rest } = field;
  return list.length ? { ...rest, shown: [...new Set(list)].sort((a, b) => a - b) } : rest;
}
export const toggleField = (ws, fieldId, on) => ({ ...ws, fields: { ...ws.fields, [fieldId]: { ...ws.fields[fieldId], visible: on ?? !ws.fields[fieldId].visible } } });

/** Change part of a group's style: setStyle(ws, id, {polygon: {opacity: 50}}) */
export function setStyle(ws, id, patch) {
  return mapGroup(ws, id, (g) => {
    const style = { ...g.style };
    for (const [k, v] of Object.entries(patch)) style[k] = v && typeof v === 'object' ? { ...style[k], ...v } : v;
    return { ...g, style };
  });
}

/** Add field records (already with ids) to a group. */
export function addFields(ws, groupId, fields) {
  const all = { ...ws.fields };
  for (const f of fields) all[f.id] = f;
  return mapGroup({ ...ws, fields: all }, groupId, (g) => ({ ...g, fields: [...g.fields, ...fields.map((f) => f.id)] }));
}

/** Seasons (or the groups outside seasons) in order of their names; the other kind keeps its place. Locked ones do not move. */
export function sortGroups(ws, permanent, descending = false) {
  const mine = (g) => !!g.permanent === !!permanent && !g.locked;
  const sorted = ws.groups.filter(mine).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) * (descending ? -1 : 1));
  let i = 0;
  return { ...ws, groups: ws.groups.map((g) => (mine(g) ? sorted[i++] : g)) };
}

/** Lock or free the order of a group: a locked group is not moved or sorted, and neither are its layers. */
export const lockGroup = (ws, id, on) => mapGroup(ws, id, (g) => ({ ...g, locked: on ?? !g.locked }));
export const lockGroups = (ws, permanent, on) => ({ ...ws, groups: ws.groups.map((g) => (!!g.permanent === !!permanent ? { ...g, locked: !!on } : g)) });

/** Move a layer one place up or down inside its group (higher is drawn on top). */
export function stepField(ws, fieldId, step) {
  return { ...ws, groups: ws.groups.map((g) => {
    const i = g.fields.indexOf(fieldId), j = i + step;
    if (i < 0 || g.locked || j < 0 || j >= g.fields.length) return g;
    const fields = g.fields.slice();
    [fields[i], fields[j]] = [fields[j], fields[i]];
    return { ...g, fields };
  }) };
}

/** The layers of a group in order of their names. */
export function sortFields(ws, groupId, descending = false, by = 'name') {
  const name = (k) => ws.fields[k]?.name || '', cmp = (a, b) => name(a).localeCompare(name(b), undefined, { numeric: true, sensitivity: 'base' });
  const shapes = (k) => (ws.fields[k]?.layers || []).reduce((n, l) => n + (l.count || 0), 0);
  const order = by === 'trials' ? (a, b) => (!!ws.fields[b]?.trial - !!ws.fields[a]?.trial) || cmp(a, b)
    : by === 'size' ? (a, b) => shapes(b) - shapes(a) || cmp(a, b)
      : (a, b) => cmp(a, b) * (descending ? -1 : 1);
  return mapGroup(ws, groupId, (g) => (g.locked ? g : { ...g, fields: g.fields.slice().sort(order) }));
}

export function moveField(ws, fieldId, toGroupId) {
  if (!ws.groups.some((g) => g.id === toGroupId)) return ws;
  return { ...ws, groups: ws.groups.map((g) => {
    const without = g.fields.filter((f) => f !== fieldId);
    return { ...g, fields: g.id === toGroupId ? [...without, fieldId] : without };
  }) };
}

/** A copy of a stored field (not a trial) under a new id. The shapes are copied by the caller. */
export function copyField(field, name = field.name, id = newId('f')) {
  return { ...structuredClone(field), id, name, visible: true };
}

/** A name that no field of the season has yet: "Oats", "Oats copy", "Oats copy 2"... */
export function freeFieldName(ws, groupId, name) {
  const g = ws.groups.find((x) => x.id === groupId), taken = new Set((g?.fields || []).map((f) => ws.fields[f]?.name));
  if (!taken.has(name)) return name;
  for (let k = 1; ; k++) { const n = tx`${name} copy${k > 1 ? ` ${k}` : ''}`; if (!taken.has(n)) return n; }
}

export function removeField(ws, fieldId) {
  const fields = { ...ws.fields };
  delete fields[fieldId];
  return { ...ws, fields, groups: ws.groups.map((g) => ({ ...g, fields: g.fields.filter((f) => f !== fieldId) })) };
}

export const groupOfField = (ws, fieldId) => ws.groups.find((g) => g.fields.includes(fieldId)) || null;

/** Which type switch a layer answers to. */
export function switchFor(layer) {
  if (layer.kind === 'plots') return 'plots';
  if (layer.kind === 'ab') return 'ab';
  if (layer.kind === 'lines') return 'lines';
  if (layer.kind === 'labels') return 'labels';
  return 'points';
}

/** Protect a season from changes to its layers, or allow them again. */
export function protectGroup(ws, id, on = null) {
  return { ...ws, groups: ws.groups.map((g) => { if (g.id !== id) return g; const want = on === null ? !g.protected : on; const { protected: _, ...rest } = g; return want ? { ...rest, protected: true } : rest; }) };
}
/** Lock one layer against changes, or allow them again. */
export function protectField(ws, id, on = null) {
  const f = ws.fields[id];
  if (!f) return ws;
  const want = on === null ? !f.protected : on, { protected: _, ...rest } = f;
  return { ...ws, fields: { ...ws.fields, [id]: want ? { ...rest, protected: true } : rest } };
}
/**
 * Would this change touch the layers of a protected season, or a locked layer? Returns that season's name, or ''.
 * Looking is free: switching layers on and off, colours and labels, and the order are not changes to the layers.
 */
export function protectedChange(prev, next) {
  const core = (f) => { if (!f) return ''; const { visible, off, shown, style, category, protected: _, ...rest } = f; return rest; };
  for (const [id, a] of Object.entries(prev.fields)) {
    if (!a.protected) continue;
    const b = next.fields[id];
    if (!b) return a.name;
    if (!b.protected || a === b) continue;          // opened in this very step, or untouched
    const ca = core(a), cb = core(b);
    for (const k of new Set([...Object.keys(ca), ...Object.keys(cb)])) if (ca[k] !== cb[k] && JSON.stringify(ca[k]) !== JSON.stringify(cb[k])) return a.name;
    const ga = prev.groups.find((g) => g.fields.includes(id))?.id, gb = next.groups.find((g) => g.fields.includes(id))?.id;
    if (ga !== gb) return a.name;
  }
  for (const pg of prev.groups) {
    if (!pg.protected) continue;
    const g = next.groups.find((x) => x.id === pg.id);
    if (!g) return pg.name;
    if (!g.protected) continue;                    // it was opened in this very step
    if (g.fields.length !== pg.fields.length || [...g.fields].sort().join() !== [...pg.fields].sort().join()) return pg.name;
    for (const id of g.fields) {
      const a = prev.fields[id], b = next.fields[id];
      if (a === b) continue;
      const ca = core(a), cb = core(b);
      const keys = new Set([...Object.keys(ca), ...Object.keys(cb)]);
      for (const k of keys) if (ca[k] !== cb[k] && JSON.stringify(ca[k]) !== JSON.stringify(cb[k])) return pg.name;
    }
  }
  return '';
}
/** The season new work goes to: the one with the latest year in its name among those open to changes, else the first of them in the list. */
export function latestSeason(ws) {
  const open = ws.groups.filter((g) => !g.permanent && !g.protected);
  let best = null, bestYear = -1;
  for (const g of open) {
    const years = [...String(g.name).matchAll(/(?<!\d)(?:(19|20)\d{2}|\d{2})(?!\d)/g)].map((m) => (m[0].length === 4 ? Number(m[0]) : 2000 + Number(m[0])));
    const y = years.length ? Math.max(...years) : -1;
    if (y > bestYear) { best = g; bestYear = y; }
  }
  return (best || open[0])?.id || null;
}

/** Switch one of a field's layers (its plots, its AB lines, ...) off or on; the field itself stays as it is. */
export function toggleLayer(ws, fieldId, n, on = null) {
  const f = ws.fields[fieldId];
  if (!f || !f.layers[n]) return ws;
  const off = new Set(f.off || []), want = on === null ? off.has(n) : on;
  if (want) off.delete(n); else off.add(n);
  const { off: _, ...rest } = want || !f.shown ? f : withShown(f, f.shown.filter((x) => x !== n));
  return { ...ws, fields: { ...ws.fields, [fieldId]: off.size ? { ...rest, off: [...off].sort((a, b) => a - b) } : rest } };
}

/** Do the season's layer types let this layer through: its type is on, or the layer was switched on by itself? */
export const typeOn = (group, field, layer) => !!(group.types[switchFor(layer)] || field.shown?.includes(field.layers.indexOf(layer)));

/** Is this layer drawn now? */
export function layerVisible(ws, group, field, layer) {
  return !!(group && group.visible && field.visible && typeOn(group, field, layer) && !(field.off?.length && field.off.includes(field.layers.indexOf(layer))));
}

/** Is anything of this field drawn now? A field without layers follows its own switch and its season's. */
export function fieldVisible(ws, fieldId) {
  const f = ws.fields[fieldId], g = groupOfField(ws, fieldId);
  return !!(f && g && g.visible && f.visible && (!f.layers.length || f.layers.some((l) => layerVisible(ws, g, f, l))));
}

/** Show one layer of a field whatever hides it: its own switch, the field's, the season's or its type. Other layers of that type stay hidden. */
export function revealLayer(ws, fieldId, n) {
  const l = ws.fields[fieldId]?.layers[n], g = groupOfField(ws, fieldId);
  if (!l || !g) return ws;
  let next = toggleField(toggleLayer(ws, fieldId, n, true), fieldId, true);
  if (!g.visible) next = toggleGroup(next, g.id, true);
  const f = next.fields[fieldId];
  return typeOn(g, f, l) ? next : { ...next, fields: { ...next.fields, [fieldId]: withShown(f, [...(f.shown || []), n]) } };
}

/** Show a field. When the season's layer types or its own switches would leave nothing of it to see, its layers are shown too. */
export function revealField(ws, fieldId) {
  const f = ws.fields[fieldId], g = groupOfField(ws, fieldId);
  if (!f || !g) return ws;
  let next = toggleField(ws, fieldId, true);
  if (!g.visible) next = toggleGroup(next, g.id, true);
  if (fieldVisible(next, fieldId)) return next;
  const on = f.layers.map((_, n) => n).filter((n) => !f.off?.includes(n));
  return (on.length ? on : f.layers.map((_, n) => n)).reduce((w, n) => revealLayer(w, fieldId, n), next);
}

export function rgba(hex, opacityPct) {
  const h = /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#888888';
  const n = parseInt(h.slice(1), 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(100, opacityPct)) / 100})`;
}

/**
 * The drawing style of one layer kind in a group, ready for the map.
 * @returns {{stroke: string, width: number, fill: string|null, dash: number[]|null, cap: string, size: number, shape: string}}
 */
/** color: a colour that replaces the season's own for this layer (the colour of the field's category), or null. */
export function effectiveStyle(group, kind, color = null) {
  const s = color ? { ...group.style, mode: 'one', color } : group.style, one = s.mode === 'one';
  if (kind === 'plots') {
    const c = one ? s.color : s.polygon.color;
    return { stroke: c, width: s.polygon.width, fill: s.polygon.fill ? rgba(c, s.polygon.opacity) : null, ...dashOf(lineType(s.polygon.dash), s.polygon.width), size: 0, shape: '' };
  }
  if (kind === 'ab') {
    // AB lines are told from the plots of their season: a chosen colour, else one apart from the plot colour
    const ab = s.ab || {}, width = ab.width || s.line.width;
    const c = ab.color || apartColor(one ? s.color : s.polygon.color);
    return { stroke: c, width, fill: null, ...dashOf(lineType(ab.dash, 'dashed'), width), size: 0, shape: '' };
  }
  if (kind === 'lines') {
    const c = one ? s.color : s.line.color;
    return { stroke: c, width: s.line.width, fill: null, ...dashOf(lineType(s.line.dash), s.line.width), size: 0, shape: '' };
  }
  const c = one ? s.color : s.point.color;
  return { stroke: c, width: 1.5, fill: c, dash: null, cap: 'butt', size: s.point.size, shape: s.point.shape };
}

/** Text shown on a feature, by the group's label setting. */
export function labelText(group, feature, index) {
  const src = group.style.label.source;
  if (src === 'none') return '';
  if (src.startsWith('attr:')) {
    const v = feature.attrs?.[src.slice(5)];
    return v === null || v === undefined ? '' : String(v);
  }
  return feature.label || '';
}

/** Attribute columns found in a group's plot layers, most common first (for the label chooser). */
export function labelColumns(ws, group) {
  const counts = new Map();
  for (const id of group.fields) for (const l of ws.fields[id]?.layers || []) {
    if (l.kind !== 'plots') continue;
    for (const c of l.columns || []) counts.set(c, (counts.get(c) || 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

const KIND_OF_ROLE = { plots: 'plots', ab_lines: 'ab', lines: 'lines', points: 'points' };

/**
 * Turn a MiniGIS project into fields: a plot layer with its line and point layers, grouped by
 * name as in MGIS2X Manager. Returns [{field, shapes}] where shapes = [{features}] per layer.
 * @param project from readProject()
 * @param {number|null} epsg coordinate system of the project
 */
export function fieldsFromProject(project, epsg, sourceName = '') {
  const out = [];
  for (const g of assignGroups(project.layers)) {
    const layers = [], shapes = [];
    for (const l of g.layers) {
      if (!l.count) continue;
      const kind = l.type === 'label' ? 'labels' : KIND_OF_ROLE[layerRole(l)];
      if (!kind) continue;
      const features = project.features(l.index).filter((f) => f.coords.length >= (kind === 'plots' ? 3 : kind === 'ab' || kind === 'lines' ? 2 : 1));
      if (!features.length) continue;
      layers.push({ name: l.name, kind, count: features.length, columns: l.columns.map((c) => c.name) });
      shapes.push({ features });
    }
    if (!layers.length) continue;
    const main = layers.find((l) => l.kind === 'plots') || layers[0];
    out.push({ field: { id: newId('f'), name: main.name, visible: true, epsg, source: sourceName, layers }, shapes });
  }
  return out;
}

/** Fields from one parsed layer file (see importers.js): one field holding its polygon, line and point layers. */
export function fieldFromLayers(name, parsed, sourceName = '') {
  const layers = [], shapes = [];
  for (const l of parsed.layers) {
    if (!l.features.length) continue;
    layers.push({ name: l.name, kind: l.kind, count: l.features.length, columns: l.columns });
    shapes.push({ features: l.features });
  }
  if (!layers.length) return null;
  return { field: { id: newId('f'), name, visible: true, epsg: parsed.epsg, source: sourceName, layers }, shapes };
}

/** Counts for the layer list: '3 of 5 seasons' */
export function summary(ws, images = []) {
  const on = ws.groups.filter((g) => g.visible).length;
  const parts = [];
  if (ws.groups.length) parts.push(tx`${on} of ${ws.groups.length} season${ws.groups.length === 1 ? '' : 's'}`);
  if (images.length) parts.push(tx`${images.filter((i) => i.visible).length} of ${images.length} image${images.length === 1 ? '' : 's'}`);
  return parts.join(', ') || tx('Nothing added yet');
}

/** The workspace as a file: groups, styles, fields and their shapes. Images are not included. */
export function serializeWorkspace(ws, shapesById, when = new Date()) {
  const shapes = {};   // a trial's shapes are not stored: they are worked out from its numbers
  for (const id of Object.keys(ws.fields)) if (shapesById[id] && !ws.fields[id].trial) shapes[id] = shapesById[id];
  return JSON.stringify({ schema: WORKSPACE_SCHEMA, version: 1, saved: when.toISOString(), workspace: ws, shapes });
}

/** @returns {{workspace: object, shapes: object}} or throws Error with a plain message */
export function parseWorkspace(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error(tx('This is not a workspace file.')); }
  if (d?.schema !== WORKSPACE_SCHEMA || !d.workspace || !Array.isArray(d.workspace.groups)) throw new Error(tx('This is not a workspace file.'));
  if (d.version !== 1) throw new Error(tx`This workspace file is from a newer version (${d.version}).`);
  const ws = { ...emptyWorkspace(), ...d.workspace };
  for (const g of ws.groups) {
    g.fields = g.fields.filter((f) => ws.fields[f] && (d.shapes?.[f] || ws.fields[f].trial));
    g.style = { ...defaultStyle(g.style?.color || PALETTE[0]), ...g.style };
  }
  const kept = new Set(ws.groups.flatMap((g) => g.fields));
  ws.fields = Object.fromEntries(Object.entries(ws.fields).filter(([id]) => kept.has(id)));
  return { workspace: ws, shapes: Object.fromEntries(Object.entries(d.shapes || {}).filter(([id]) => kept.has(id))) };
}
