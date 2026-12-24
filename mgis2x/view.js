// What the layer list shows: search, filters, sort. Pure functions.

import { counted, tx } from './i18n.js';

export const TYPE_CHOICES = [
  { key: 'polygon', label: tx('Polygons') }, { key: 'polyline', label: tx('Lines') },
  { key: 'point', label: tx('Points') }, { key: 'label', label: tx('Labels') },
];
export const SORTS = [
  { key: 'index', label: tx('File order') }, { key: 'name', label: tx('Name') },
  { key: 'count', label: tx('Objects') }, { key: 'type', label: tx('Type') }, { key: 'group', label: tx('Field') },
];

/** Lower case with accents removed; ø, æ and å stay letters of their own. */
export function fold(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
}

/** 'lindmark -old' -> words that must match and words that must not. */
export function parseQuery(q) {
  const inc = [], exc = [];
  for (const w of fold(q || '').split(/\s+/)) {
    if (w.startsWith('-') && w.length > 1) exc.push(w.slice(1));
    else if (w && w !== '-') inc.push(w);
  }
  return { inc, exc };
}

function matchesQuery(layer, { inc, exc }) {
  const name = fold(layer.name);
  return inc.every((w) => name.includes(w)) && !exc.some((w) => name.includes(w));
}

/**
 * filters: {types: string[], attrs: boolean, selected: boolean, group: string}
 * (empty / false / '' = not filtering)
 */
export function matchesFilters(layer, filters, selected) {
  if (filters.types?.length && !filters.types.includes(layer.type)) return false;
  if (filters.attrs && !layer.rows) return false;
  if (filters.selected && !selected.has(layer.index)) return false;
  if (filters.group && layer.group !== filters.group) return false;
  return true;
}

const SORT_KEYS = {
  index: (l) => l.index, name: (l) => fold(l.name), count: (l) => l.count,
  type: (l) => l.type, group: (l) => l.group || '',
};

/**
 * Layers to show, and how many more the query matches outside the filters.
 * @returns {{shown: object[], outside: number}}
 */
export function layerView(layers, { query = '', filters = {}, sort = 'index', desc = false } = {}, selected = new Set()) {
  const q = parseQuery(query);
  const byQuery = layers.filter((l) => matchesQuery(l, q));
  const shown = byQuery.filter((l) => matchesFilters(l, filters, selected));
  const key = SORT_KEYS[sort] || SORT_KEYS.index;
  shown.sort((a, b) => {
    const ka = key(a), kb = key(b);
    const c = ka < kb ? -1 : ka > kb ? 1 : 0;
    return (desc ? -c : c) || a.index - b.index;  // ties keep file order both ways
  });
  const filtering = !!(filters.types?.length || filters.attrs || filters.selected || filters.group);
  return { shown, outside: filtering && (q.inc.length || q.exc.length) ? byQuery.length - shown.length : 0 };
}

export const filtersActive = (f) => !!(f.types?.length || f.attrs || f.selected || f.group);

/** Short count: '70 of 157' or '157 layers'. */
export function countText(shown, total, noun = 'layer') {
  return shown === total ? counted(total, noun) : tx`${shown} of ${total}`;
}
