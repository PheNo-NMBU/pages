// Field groups: which layers belong to the same field, and each layer's role in it.
// A field's plots and its AB lines share a name apart from a role word ("X" and "X_AB").

import { tx } from './i18n.js';

export const AB_TOKENS = ['ab', 'abline', 'ablines', 'ablinje', 'ablinjer'];
export const ROLE_TOKENS = [...AB_TOKENS, 'line', 'lines', 'linje', 'linjer', 'plot', 'plots', 'rute', 'ruter',
  'polygon', 'polygons', 'poly', 'grense', 'grenser', 'boundary', 'kant', 'points', 'punkt', 'punkter'];
export const ROLE_LABELS = { plots: tx('Plots'), ab_lines: tx('AB lines'), lines: tx('Lines'), points: tx('Points'), other: tx('Other') };

/** Lower case, no .shp, runs of space - . ( ) as one underscore. */
export function normalise(name) {
  let s = String(name).trim().toLowerCase();
  if (s.endsWith('.shp')) s = s.slice(0, -4);
  return s.replace(/[\s\-.()]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
}

export const nameTokens = (name) => normalise(name).split('_').filter(Boolean);

/** The field a layer name belongs to: the normalised name without role words. */
export function fieldKey(name, roleTokens = ROLE_TOKENS) {
  const kept = nameTokens(name).filter((t) => !roleTokens.includes(t));
  return kept.length ? kept.join('_') : normalise(name);
}

/** 'plots', 'ab_lines', 'lines', 'points' or 'other'. */
export function layerRole(layer) {
  if (layer.type === 'polygon') return 'plots';
  if (layer.type === 'polyline') return nameTokens(layer.sourceName).some((t) => AB_TOKENS.includes(t)) ? 'ab_lines' : 'lines';
  if (layer.type === 'point') return 'points';
  return 'other';
}

/**
 * Set layer.group on every layer. Returns [{key, layers}] in layer order.
 * Keys that differ only by underscores are one field ('24x_y' and '24_x_y').
 */
export function assignGroups(layers, roleTokens = ROLE_TOKENS) {
  const groups = new Map(), compact = new Map();
  for (const l of layers) {
    let key = fieldKey(l.sourceName, roleTokens);
    const c = key.replaceAll('_', '');
    if (!compact.has(c)) compact.set(c, key);
    key = compact.get(c);
    l.group = key;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(l);
  }
  return [...groups].map(([key, members]) => ({ key, layers: members }));
}

/** e.g. '1 Plots, 2 AB lines' */
export function describeGroup(members) {
  const counts = new Map();
  for (const l of members) {
    const r = ROLE_LABELS[layerRole(l)];
    counts.set(r, (counts.get(r) || 0) + 1);
  }
  return [...counts].map(([k, v]) => `${v} ${k}`).join(', ');
}
