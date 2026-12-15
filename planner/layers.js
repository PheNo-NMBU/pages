// Finding and sorting the fields of the workspace: categories with a colour each, search, and names
// that follow the season. Pure; each change returns a new workspace.
//
// A field has `category`, the id of one of the categories. The built-in ones cannot be removed; the
// user's own are in the workspace's `categories` list ({id, name, color}). A field of the category
// "plots" is drawn in its season's colour; every other category has a colour of its own, so the
// kinds of layer in a season can be told apart.
// A group with `permanent: true` is not a season: it holds what stays from year to year.

import { newId } from './model.js';

export const DEFAULT_CATEGORY = 'plots';
export const BUILTIN_CATEGORIES = [
  { id: 'plots', name: 'Plots', color: null, builtin: true },
  { id: 'boundary', name: 'Field boundaries', color: '#f47230', builtin: true },
  { id: 'tractor', name: 'Tractor AB lines', color: '#6a4ce2', builtin: true },
  { id: 'guides', name: 'Guide lines', color: '#d97706', builtin: true },
  { id: 'sensors_season', name: 'Sensors of the season', color: '#f2a600', builtin: true },
  { id: 'sensors_permanent', name: 'Permanent sensors', color: '#ee7fac', builtin: true },
  { id: 'reference', name: 'Permanent reference features', color: '#008a17', builtin: true },
  { id: 'area', name: 'Larger area boundaries', color: '#ec4647', builtin: true },
  { id: 'other', name: 'Other', color: '#8a8a8a', builtin: true },
];
export const CATEGORY_COLOURS = ['#257de0', '#00b894', '#6a4ce2', '#f47230', '#ee7fac', '#008a17', '#f2a600', '#ec4647', '#8a8a8a'];

export const categoriesOf = (ws) => [...BUILTIN_CATEGORIES, ...(ws.categories || [])];
export const categoryOf = (ws, field) => categoriesOf(ws).find((c) => c.id === (field?.category || DEFAULT_CATEGORY)) || BUILTIN_CATEGORIES[0];
/** The colour a field is drawn in because of its category, or null when it takes its season's colour. */
export const fieldColor = (ws, field) => categoryOf(ws, field).color || null;

export function addCategory(ws, name, color, id = newId('c')) {
  const n = String(name || '').trim();
  if (!n) throw new Error('A category needs a name.');
  if (categoriesOf(ws).some((c) => c.name.toLowerCase() === n.toLowerCase())) throw new Error(`There is already a category named "${n}".`);
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) throw new Error('Choose a colour for the category.');
  return { ...ws, categories: [...(ws.categories || []), { id, name: n, color }] };
}

export function changeCategory(ws, id, patch) {
  return { ...ws, categories: (ws.categories || []).map((c) => (c.id === id ? { ...c, ...(patch.name?.trim() ? { name: patch.name.trim() } : {}), ...(/^#[0-9a-f]{6}$/i.test(patch.color || '') ? { color: patch.color } : {}) } : c)) };
}

/** Remove one of the user's categories; its fields go back to "plots". */
export function removeCategory(ws, id) {
  if (!(ws.categories || []).some((c) => c.id === id)) return ws;
  const fields = Object.fromEntries(Object.entries(ws.fields).map(([k, f]) => [k, f.category === id ? withCategory(f, DEFAULT_CATEGORY) : f]));
  return { ...ws, fields, categories: ws.categories.filter((c) => c.id !== id) };
}

function withCategory(f, id) {
  const { category: _, ...rest } = f;
  return id && id !== DEFAULT_CATEGORY ? { ...rest, category: id } : rest;
}

export function setFieldCategory(ws, fieldIds, id) {
  if (!categoriesOf(ws).some((c) => c.id === id)) return ws;
  const fields = { ...ws.fields };
  for (const k of fieldIds) if (fields[k]) fields[k] = withCategory(fields[k], id);
  return { ...ws, fields };
}

export function setFieldsVisible(ws, fieldIds, visible) {
  const fields = { ...ws.fields };
  for (const k of fieldIds) if (fields[k]) fields[k] = { ...fields[k], visible };
  return { ...ws, fields };
}

/** How many fields each category has, for the categories in use: [{category, count}] in the categories' order. */
export function categoryCounts(ws) {
  const n = new Map();
  for (const g of ws.groups) for (const id of g.fields) { const f = ws.fields[id]; if (f) { const c = categoryOf(ws, f).id; n.set(c, (n.get(c) || 0) + 1); } }
  return categoriesOf(ws).filter((c) => n.has(c.id)).map((c) => ({ category: c, count: n.get(c.id) }));
}

/** Words of a search: every word must be in the name; a word with a minus in front must not be. */
export function parseSearch(text) {
  const need = [], not = [];
  for (const w of String(text || '').toLowerCase().split(/\s+/).filter(Boolean)) (w.startsWith('-') && w.length > 1 ? not : need).push(w.replace(/^-/, ''));
  return { need, not, active: need.length + not.length > 0 };
}

/**
 * The fields a search and a choice of categories leave, in list order.
 * The words are looked for in the field's name, the names of its layers and its category.
 * The season's name is not searched: a year typed in the box would otherwise bring up every layer of that season.
 * @param {string} text @param {Iterable<string>} categoryIds none means every category
 * @returns {{active: boolean, ids: string[], byGroup: Map<string, string[]>}}
 */
export function findFields(ws, text, categoryIds = []) {
  const q = parseSearch(text), cats = new Set(categoryIds), ids = [], byGroup = new Map();
  for (const g of ws.groups) {
    const list = [];
    for (const id of g.fields) {
      const f = ws.fields[id];
      if (!f) continue;
      const c = categoryOf(ws, f);
      if (cats.size && !cats.has(c.id)) continue;
      const hay = `${f.name} ${(f.layers || []).map((l) => l.name).join(' ')} ${c.name}`.toLowerCase();
      if (q.need.every((w) => hay.includes(w)) && !q.not.some((w) => hay.includes(w))) list.push(id);
    }
    byGroup.set(g.id, list);
    ids.push(...list);
  }
  return { active: q.active || cats.size > 0, ids, byGroup };
}

const YEAR = /(?<!\d)(19|20)(\d\d)(?!\d)/;

/**
 * A name for a field that goes from one season to another: the year of the old season in the name
 * becomes the year of the new one ("Oats 2026" or "26 Oats" in "Season 2026" going to "Season 2027").
 * A name without the old year gets the new season's year at its end. Seasons without a year: no change.
 */
export function suggestName(name, fromSeason, toSeason) {
  const to = YEAR.exec(toSeason || '');
  if (!to) return name;
  const from = YEAR.exec(fromSeason || ''), toFull = to[0], toShort = to[2];
  if (from && from[0] !== toFull) {
    const full = new RegExp(`(?<!\\d)${from[0]}(?!\\d)`, 'g'), short = new RegExp(`(?<![\\d.,])${from[2]}(?![\\d.,])`, 'g');
    if (full.test(name)) return name.replace(full, toFull);
    if (short.test(name)) return name.replace(short, toShort);
  }
  if (new RegExp(`(?<!\\d)(${toFull}|${toShort})(?!\\d)`).test(name)) return name;
  const other = YEAR.exec(name);
  return other ? name.replace(other[0], toFull) : `${name} ${toFull}`;
}
