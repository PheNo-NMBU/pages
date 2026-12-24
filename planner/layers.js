// Finding and sorting the fields of the workspace: categories with a colour each, search, and names
// that follow the season. Pure; each change returns a new workspace.
//
// A field has `category`, the id of one of the categories. The built-in ones cannot be removed; the
// user's own are in the workspace's `categories` list ({id, name, color}). A field of the category
// "plots" is drawn in its season's colour; every other category has a colour of its own, so the
// kinds of layer in a season can be told apart.
// A group with `permanent: true` is not a season: it holds what stays from year to year.

import { tx } from '../mgis2x/i18n.js';
import { newId } from './model.js';

export const DEFAULT_CATEGORY = 'plots';
// `inFile`: its name in a file, the same in every language
export const BUILTIN_CATEGORIES = [
  { id: 'plots', name: tx('Plots'), inFile: 'Plots', color: null, builtin: true },
  { id: 'boundary', name: tx('Field boundaries'), inFile: 'Field boundaries', color: '#f47230', builtin: true },
  { id: 'tractor', name: tx('Tractor AB lines'), inFile: 'Tractor AB lines', color: '#6a4ce2', builtin: true },
  { id: 'guides', name: tx('Guide lines'), inFile: 'Guide lines', color: '#d97706', builtin: true },
  { id: 'sensors_season', name: tx('Sensors of the season'), inFile: 'Sensors of the season', color: '#f2a600', builtin: true },
  { id: 'sensors_permanent', name: tx('Permanent sensors'), inFile: 'Permanent sensors', color: '#ee7fac', builtin: true },
  { id: 'reference', name: tx('Permanent reference features'), inFile: 'Permanent reference features', color: '#008a17', builtin: true },
  { id: 'area', name: tx('Larger area boundaries'), inFile: 'Larger area boundaries', color: '#ec4647', builtin: true },
  { id: 'other', name: tx('Other'), inFile: 'Other', color: '#8a8a8a', builtin: true },
];
export const CATEGORY_COLOURS = ['#257de0', '#00b894', '#6a4ce2', '#f47230', '#ee7fac', '#008a17', '#f2a600', '#ec4647', '#8a8a8a'];

export const categoriesOf = (ws) => [...BUILTIN_CATEGORIES, ...(ws.categories || [])];
export const categoryOf = (ws, field) => categoriesOf(ws).find((c) => c.id === (field?.category || DEFAULT_CATEGORY)) || BUILTIN_CATEGORIES[0];
/** The colour a field is drawn in because of its category, or null when it takes its season's colour. */
export const fieldColor = (ws, field) => categoryOf(ws, field).color || null;

/** Colours handed out one per layer when a group asks for a colour of its own for each: far apart, in a fixed order. */
export const LAYER_COLOURS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647', '#0e7490', '#a16207', '#be185d', '#4d7c0f'];

/**
 * The colour one layer is drawn in, or null for the colour of its group: the colour chosen for the
 * layer itself, else its own colour when the group gives every layer one, else its category's colour.
 */
export function layerColor(ws, group, field) {
  if (field?.style?.color) return field.style.color;
  if (group?.style?.unique) { const i = group.fields.indexOf(field.id); return LAYER_COLOURS[(i < 0 ? 0 : i) % LAYER_COLOURS.length]; }
  return fieldColor(ws, field);
}

/** Change what one layer overrides of its group's style: {color?, label?, colorBy?}; an empty value takes the override away. */
export function setLayerStyle(ws, fieldId, patch) {
  const f = ws.fields[fieldId];
  if (!f) return ws;
  const style = { ...(f.style || {}) };
  for (const [k, v] of Object.entries(patch)) { if (v === '' || v === null || v === undefined) delete style[k]; else style[k] = v; }
  const next = { ...f };
  if (Object.keys(style).length) next.style = style; else delete next.style;
  return { ...ws, fields: { ...ws.fields, [fieldId]: next } };
}

/** Take the overrides of every layer of a group away, so the group's own style counts again. */
export function clearLayerStyles(ws, groupId) {
  const g = ws.groups.find((x) => x.id === groupId), fields = { ...ws.fields };
  for (const id of g?.fields || []) if (fields[id]?.style) { fields[id] = { ...fields[id] }; delete fields[id].style; }
  return { ...ws, fields };
}

export function addCategory(ws, name, color, id = newId('c')) {
  const n = String(name || '').trim();
  if (!n) throw new Error(tx('A category needs a name.'));
  if (categoriesOf(ws).some((c) => c.name.toLowerCase() === n.toLowerCase())) throw new Error(tx`There is already a category named "${n}".`);
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) throw new Error(tx('Choose a colour for the category.'));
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
export function findFields(ws, text, categoryIds = [], scope = 'all') {
  const q = parseSearch(text), cats = new Set(categoryIds), ids = [], byGroup = new Map();
  // scope: 'all' every layer; 'shown' only layers switched on in a season that is on; else the id of one season
  const inScope = (g, f) => scope === 'all' || !scope || (scope === 'shown' ? g.visible !== false && f.visible !== false : g.id === scope);
  for (const g of ws.groups) {
    const list = [];
    for (const id of g.fields) {
      const f = ws.fields[id];
      if (!f || !inScope(g, f)) continue;
      const c = categoryOf(ws, f);
      if (cats.size && !cats.has(c.id)) continue;
      const hay = `${f.name} ${(f.layers || []).map((l) => l.name).join(' ')} ${c.name}`.toLowerCase();
      if (q.need.every((w) => hay.includes(w)) && !q.not.some((w) => hay.includes(w))) list.push(id);
    }
    byGroup.set(g.id, list);
    ids.push(...list);
  }
  return { active: q.active || cats.size > 0 || (!!scope && scope !== 'all'), ids, byGroup };
}

/**
 * The ticked layers after the search, the categories or where to search changed: a layer the list no longer shows
 * is no longer ticked, so an action never reaches layers out of sight; when nothing narrows the list any more, no
 * tick stays from the search that ended. @param search {{query, catFilter, searchScope}} the new search
 */
export function ticksAfterSearch(ws, picked, search) {
  const found = findFields(ws, search.query, search.catFilter, search.searchScope);
  if (!found.active) return new Set();
  const shown = new Set(found.ids);
  return new Set([...picked].filter((id) => shown.has(id)));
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

// ---- names: many at once, and through a spreadsheet ---------------------------------------------------------

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The text to look for in names, as a pattern; null when there is none.
 * @param {{find?: string, matchCase?: boolean, wholeWord?: boolean, regex?: boolean}} rule
 * @throws when `regex` is on and the text is not a valid pattern
 */
export function findPattern(rule = {}) {
  if (!rule.find) return null;
  let src = rule.regex ? rule.find : escRe(rule.find);
  if (rule.wholeWord) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  try { return new RegExp(src, `g${rule.matchCase ? '' : 'i'}u`); } catch { throw new Error(tx`"${rule.find}" is not a pattern that can be used.`); }
}

const CASES = {
  upper: (s) => s.toLocaleUpperCase(),
  lower: (s) => s.toLocaleLowerCase(),
  title: (s) => s.toLocaleLowerCase().replace(/(^|[\s_\-./(])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase()),
  sentence: (s) => { const t = s.toLocaleLowerCase(); const i = t.search(/\p{L}/u); return i < 0 ? t : t.slice(0, i) + t[i].toLocaleUpperCase() + t.slice(i + 1); },
};
const SPACES = {
  tidy: (s) => s.replace(/\s+/g, ' ').trim(),
  underscore: (s) => s.trim().replace(/\s+/g, '_'),
  space: (s) => s.replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim(),
  dash: (s) => s.trim().replace(/[\s_]+/g, '-'),
};
/** Ways to change letters and spaces, for a sheet. */
export const NAME_CASES = [['', tx('As they are')], ['upper', tx('UPPER CASE')], ['lower', tx('lower case')], ['title', tx('Each Word Capital')], ['sentence', tx('First letter capital')]];
export const NAME_SPACES = [['', tx('As they are')], ['tidy', tx('One space between words')], ['underscore', tx('Spaces to _')], ['space', tx('_ to spaces')], ['dash', tx('Spaces and _ to -')]];

/** A number for a name: `digits` long with zeros in front. */
const numberText = (n, digits = 0) => { const s = String(Math.abs(n)).padStart(Math.max(0, digits | 0), '0'); return n < 0 ? `-${s}` : s; };

/**
 * A new name from an old one. In this order: text found is replaced, characters are taken off the start
 * and the end, letters and spaces are changed, the pattern is filled ({name} is the name so far, {old} the name
 * it had, {n} a number, {season}, {category}), and the prefix and suffix are put on (not twice: a name that
 * already starts or ends with them is left as it is there). An empty result keeps the old name.
 * @param {{prefix?: string, suffix?: string, find?: string, replace?: string, matchCase?: boolean, wholeWord?: boolean, regex?: boolean,
 *   cutStart?: number, cutEnd?: number, letters?: string, spaces?: string, pattern?: string, digits?: number}} rule
 * @param {{n?: number, season?: string, category?: string}} [ctx]
 */
export function renamed(name, rule = {}, ctx = {}) {
  const old = String(name);
  let n = old;
  const re = findPattern(rule);
  if (re) n = rule.regex ? n.replace(re, rule.replace || '') : n.replace(re, () => rule.replace || '');
  const chars = Array.from(n), a = Math.max(0, rule.cutStart | 0), b = Math.max(0, rule.cutEnd | 0);
  if (a || b) n = chars.slice(a, Math.max(a, chars.length - b)).join('');
  if (CASES[rule.letters]) n = CASES[rule.letters](n);
  if (SPACES[rule.spaces]) n = SPACES[rule.spaces](n);
  if (rule.pattern && rule.pattern.trim()) {
    const num = ctx.n ?? 1;
    n = rule.pattern.replace(/\{(name|old|n|season|category)\}/gi, (_, k) => ({ name: n, old, n: numberText(num, rule.digits), season: ctx.season || '', category: ctx.category || '' })[k.toLowerCase()]);
  }
  if (rule.prefix && !n.startsWith(rule.prefix)) n = rule.prefix + n;
  if (rule.suffix && !n.endsWith(rule.suffix)) n += rule.suffix;
  return n.trim() || old;
}

/**
 * What a rename of many layers does, before it is done. Layers come in the order of the list (or by name with
 * `order: 'name'`), and those left out (`skip`) are not counted for {n}. A name typed by hand (`edits`) wins over the
 * rule. A new name that another layer of the same season has, or will have, is a clash (case does not count).
 * @param {object} ws
 * @param {string[]} ids
 * @param {object} rule as for `renamed`, with `start` and `step` for {n} and `order`
 * @param {{edits?: Record<string, string>, skip?: Set<string>}} [opts]
 * @returns {{rows: {id: string, season: string, from: string, auto: string, to: string, edited: boolean, skipped: boolean, clash: boolean}[],
 *   changes: {id: string, from: string, to: string}[], clashes: number, error: string}}
 */
export function renamePlan(ws, ids, rule = {}, { edits = {}, skip = new Set() } = {}) {
  const want = new Set(ids), groupOf = new Map(), list = [];
  for (const g of ws.groups) for (const id of g.fields) { groupOf.set(id, g); if (want.has(id) && ws.fields[id]) list.push(id); }
  if (rule.order === 'name') list.sort((x, y) => ws.fields[x].name.localeCompare(ws.fields[y].name, undefined, { numeric: true, sensitivity: 'base' }));
  let error = '';
  try { findPattern(rule); } catch (e) { error = e.message; }
  const start = Number.isFinite(+rule.start) && rule.start !== '' ? +rule.start : 1, step = Number.isFinite(+rule.step) && rule.step !== '' && +rule.step !== 0 ? +rule.step : 1;
  let i = 0;
  const rows = list.map((id) => {
    const f = ws.fields[id], g = groupOf.get(id), skipped = skip.has(id);
    const auto = error || skipped ? f.name : renamed(f.name, rule, { n: start + step * i, season: g?.name || '', category: categoryOf(ws, f).name });
    if (!skipped) i++;
    const typed = (edits[id] ?? '').trim(), edited = !skipped && !!typed && typed !== auto;
    return { id, season: g?.name || '', from: f.name, auto, to: skipped ? f.name : typed || auto, edited, skipped, clash: false };
  });
  // a clash: two names the same in one season once the rename is done
  const after = new Map();
  for (const g of ws.groups) for (const id of g.fields) if (ws.fields[id]) after.set(id, ws.fields[id].name);
  for (const r of rows) after.set(r.id, r.to);
  const count = new Map(), key = (id) => `${groupOf.get(id)?.id}\u0000${(after.get(id) || '').toLocaleLowerCase()}`;
  for (const id of after.keys()) count.set(key(id), (count.get(key(id)) || 0) + 1);
  for (const r of rows) r.clash = !r.skipped && r.to !== r.from && count.get(key(r.id)) > 1;
  const changes = rows.filter((r) => !r.skipped && r.to !== r.from).map(({ id, from, to }) => ({ id, from, to }));
  return { rows, changes, clashes: rows.filter((r) => r.clash).length, error };
}

const cell = (v) => { const t = String(v ?? ''); return /[",;\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** The layers of a group (or of every group) as CSV: id, season, name, new_name, category. Fill new_name and read it back. */
export function namesCsv(ws, groupId = null) {
  const rows = [['id', 'season', 'name', 'new_name', 'category']];
  for (const g of ws.groups) {
    if (groupId && g.id !== groupId) continue;
    for (const id of g.fields) { const f = ws.fields[id]; if (f) rows.push([id, g.name, f.name, '', categoryOf(ws, f).inFile || categoryOf(ws, f).name]); }
  }
  return '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

function parseCsv(text) {
  const t = String(text).replace(/^﻿/, ''), first = t.split(/\r?\n/)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : first.includes('\t') && !first.includes(',') ? '\t' : ',';
  const rows = [];
  let row = [], cur = '', quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) { if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((c) => c !== '')) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/**
 * The names a CSV asks for. A row names its layer by `id`, or without one by its `name` (and `season`
 * when the file has that column); `new_name` is the name it gets. Rows with an empty new_name are skipped.
 * @returns {{changes: {id: string, from: string, to: string}[], missed: string[]}} missed: rows that fit no layer, or more than one
 */
export function namesFromCsv(ws, text) {
  const rows = parseCsv(text);
  if (!rows.length) throw new Error(tx('The file is empty.'));
  const head = rows[0].map((c) => c.trim().toLowerCase().replace(/\s+/g, '_')), col = (k) => head.indexOf(k);
  const cId = col('id'), cName = col('name'), cNew = col('new_name'), cSeason = col('season');
  if (cNew < 0 || (cId < 0 && cName < 0)) throw new Error(tx('The file needs a column new_name, and a column id or name to find the layer.'));
  const seasonOf = new Map();
  for (const g of ws.groups) for (const id of g.fields) seasonOf.set(id, g.name);
  const changes = [], missed = [], seen = new Set();
  for (const r of rows.slice(1)) {
    const to = (r[cNew] || '').trim();
    if (!to) continue;
    let ids = [];
    const id = cId >= 0 ? (r[cId] || '').trim() : '';
    if (id && ws.fields[id]) ids = [id];
    else if (cName >= 0) {
      const name = (r[cName] || '').trim(), season = cSeason >= 0 ? (r[cSeason] || '').trim() : '';
      ids = [...seasonOf.keys()].filter((k) => ws.fields[k]?.name === name && (!season || seasonOf.get(k) === season));
    }
    if (ids.length !== 1 || seen.has(ids[0])) { missed.push((cName >= 0 && r[cName]) || id || to); continue; }
    seen.add(ids[0]);
    if (ws.fields[ids[0]].name !== to) changes.push({ id: ids[0], from: ws.fields[ids[0]].name, to });
  }
  return { changes, missed };
}
