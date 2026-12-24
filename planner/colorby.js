// Colouring plots by a value: the colour scale and its legend. Pure.
//
// Text values get one colour each from a fixed list of eight, always in the same order, so a value
// keeps its colour. With more than eight values the eight most common keep a colour and the rest
// are "Other". A column of numbers with more than eight different values is cut into five equal
// steps of one blue, light to dark. A value is never shown by colour alone: the legend names every
// colour and the plot can show the value as its label.

import { tx } from '../mgis2x/i18n.js';

/** Eight colours that stay apart for colour-blind readers when used in this order. */
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
/** One blue, light to dark, for numbers. */
export const STEPS = ['#b6d5f8', '#6aabf1', '#257de0', '#1757ac', '#0e3d7e'];
export const OTHER = '#8a8a8a';
export const CATEGORY_NAMES = { research: tx('Research plots'), border: tx('Border plots'), other: tx('Other plots') };

/** The value a plot is coloured by: source '' (none), 'category', or 'attr:<column>'. '' when it has none. */
export function valueOf(feature, source) {
  if (!source) return '';
  if (source === 'category') return feature.category || '';
  const v = feature.attrs?.[source.slice(5)];
  return v === null || v === undefined ? '' : String(v).trim();
}

const isNumber = (s) => /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/.test(s);
const num = (s) => Number(s.replace(',', '.'));
const short = (v) => { const t = Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2); return t.includes('.') ? t.replace(/\.?0+$/, '') : t; };

/**
 * @param {string[]} values one per plot (as valueOf gives them); '' is "no value"
 * @returns {{kind: 'none'|'categories'|'numbers', colourOf: (value: string) => string|null, legend: {colour: string, label: string, count: number}[]}}
 */
export function colourScale(values, source = '') {
  const counts = new Map();
  for (const v of values) if (v !== '') counts.set(v, (counts.get(v) || 0) + 1);
  if (!counts.size) return { kind: 'none', colourOf: () => null, legend: [] };
  const distinct = [...counts.keys()];
  if (distinct.length > SERIES.length && distinct.every(isNumber)) {
    const nums = distinct.map(num), min = Math.min(...nums), max = Math.max(...nums), width = (max - min) / STEPS.length;
    const step = (v) => Math.min(STEPS.length - 1, Math.max(0, Math.floor((num(v) - min) / width)));
    const n = Array(STEPS.length).fill(0);
    for (const [v, c] of counts) n[step(v)] += c;
    return { kind: 'numbers', colourOf: (v) => (v === '' || !isNumber(v) ? null : STEPS[step(v)]),
      legend: STEPS.map((colour, i) => ({ colour, label: tx`${short(min + i * width)} to ${short(min + (i + 1) * width)}`, count: n[i] })) };
  }
  const natural = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
  let kept = distinct;
  if (source === 'category') kept = Object.keys(CATEGORY_NAMES).filter((k) => counts.has(k));
  else if (distinct.length > SERIES.length) kept = distinct.sort((a, b) => counts.get(b) - counts.get(a) || natural(a, b)).slice(0, SERIES.length);
  if (source !== 'category') kept = [...kept].sort(natural);
  const colour = new Map(kept.map((v, i) => [v, SERIES[i]]));
  const legend = kept.map((v) => ({ colour: colour.get(v), label: source === 'category' ? CATEGORY_NAMES[v] : v, count: counts.get(v) }));
  const rest = distinct.length - kept.length;
  if (rest > 0) legend.push({ colour: OTHER, label: tx`Other (${rest} values)`, count: [...counts].filter(([v]) => !colour.has(v)).reduce((a, [, c]) => a + c, 0) });
  return { kind: 'categories', colourOf: (v) => (v === '' ? null : colour.get(v) || OTHER), legend };
}

/** What a colour-by source is called: 'Category', or the column's name. */
export const sourceName = (source) => (source === 'category' ? tx('Kind of plot') : source.startsWith('attr:') ? source.slice(5) : '');
