// The table of a layer: one row per shape, its label and its columns. Pure: every change gives a
// new list of features and a new list of columns; the caller stores them.

import { tx } from '../mgis2x/i18n.js';

export class TableError extends Error {}
export const LABEL = '(label)';      // the name shown on the map; a column in the table, not in `attrs`

const clean = (name) => String(name ?? '').trim();

/** The columns of a layer: those it names, then any other key its features carry. */
export function columnsOf(columns, features) {
  const out = [...(columns || [])], seen = new Set(out);
  for (const f of features) for (const k of Object.keys(f.attrs || {})) if (!seen.has(k)) { seen.add(k); out.push(k); }
  return out;
}

/** The text of one cell. */
export function cellText(feature, column) {
  const v = column === LABEL ? feature.label : feature.attrs?.[column];
  return v === null || v === undefined ? '' : String(v);
}

/** Set one cell (or with several rows, the same value in each). An empty value in a column takes the key away. */
export function setCells(features, rows, column, value) {
  const at = new Set(rows), text = String(value ?? '');
  return features.map((f, i) => {
    if (!at.has(i)) return f;
    if (column === LABEL) return { ...f, label: text };
    const attrs = { ...(f.attrs || {}) };
    if (text === '') delete attrs[column]; else attrs[column] = text;
    return { ...f, attrs };
  });
}

function checkNew(columns, name) {
  const n = clean(name);
  if (!n) throw new TableError(tx('A column needs a name.'));
  if (n === LABEL || n.toLowerCase() === 'label') throw new TableError(tx('"label" is the name shown on the map; it is always there.'));
  if (columns.some((c) => c.toLowerCase() === n.toLowerCase())) throw new TableError(tx`There is already a column "${n}".`);
  return n;
}

/** @returns {string[]} the columns with the new one at the end */
export function addColumn(columns, name) { return [...columns, checkNew(columns, name)]; }

/** @returns {{columns: string[], features: object[]}} */
export function renameColumn(columns, features, from, to) {
  if (!columns.includes(from)) throw new TableError(tx`There is no column "${from}".`);
  if (clean(to) === from) return { columns, features };
  const n = checkNew(columns.filter((c) => c !== from), to);
  return { columns: columns.map((c) => (c === from ? n : c)), features: features.map((f) => {
    if (!f.attrs || !(from in f.attrs)) return f;
    const attrs = {};
    for (const [k, v] of Object.entries(f.attrs)) attrs[k === from ? n : k] = v;
    return { ...f, attrs };
  }) };
}

/** @returns {{columns: string[], features: object[]}} */
export function removeColumn(columns, features, name) {
  return { columns: columns.filter((c) => c !== name), features: features.map((f) => {
    if (!f.attrs || !(name in f.attrs)) return f;
    const attrs = { ...f.attrs }; delete attrs[name];
    return { ...f, attrs };
  }) };
}

/** Rows whose label or any cell holds every word typed (case does not matter). @returns {number[]} row numbers */
export function filterRows(features, columns, text) {
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = [];
  features.forEach((f, i) => {
    if (!words.length) { out.push(i); return; }
    const hay = [f.label, ...columns.map((c) => f.attrs?.[c])].map((v) => (v === null || v === undefined ? '' : String(v))).join('\u0001').toLowerCase();
    if (words.every((w) => hay.includes(w))) out.push(i);
  });
  return out;
}

/** The different values of a column with how many rows have each, most common first; '' is "no value". */
export function valuesOf(features, column) {
  const n = new Map();
  for (const f of features) { const v = cellText(f, column); n.set(v, (n.get(v) || 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], undefined, { numeric: true })).map(([value, count]) => ({ value, count }));
}

/**
 * Take rows out of one layer and put them at the end of another of the same kind (or only copy them).
 * @returns {{from: object[], to: object[], moved: number}}
 */
export function moveRows(fromFeatures, toFeatures, rows, copy = false) {
  const at = new Set(rows), taken = fromFeatures.filter((_, i) => at.has(i)).map((f) => ({ ...f, coords: f.coords.map((c) => c.slice()), attrs: { ...(f.attrs || {}) } }));
  return { from: copy ? fromFeatures : fromFeatures.filter((_, i) => !at.has(i)), to: [...toFeatures, ...taken], moved: taken.length };
}
