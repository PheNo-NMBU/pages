// Layers that are there twice: the same shapes under any name, or the same name twice in one season.
// Pure: no DOM, no map.

import { tx, shownText } from '../mgis2x/i18n.js';

const KINDS = { plots: tx('plots'), ab: tx('AB lines'), lines: tx('lines'), points: tx('points'), labels: tx('labels') };
const norm = (name) => String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * What the shapes of a field look like, as one text: equal for two fields whose shapes lie at the same places
 * (to the centimetre), whatever their names, labels, columns and the order of the shapes.
 * @param {number} epsg @param {{features: {coords: number[][]}[]}[]} layers @param {{kind: string}[]} meta
 */

export function shapeSignature(epsg, layers, meta = []) {
  const parts = [];
  (layers || []).forEach((l, n) => {
    const kind = meta[n]?.kind === 'ab' ? 'lines' : meta[n]?.kind || '?';
    for (const f of l.features || []) {
      let pts = (f.coords || []).map((p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`);
      if (kind === 'plots') { pts = [...pts].sort(); }                      // the same corners, wherever the ring starts
      else if (pts.length > 1 && pts[0] > pts.at(-1)) pts = pts.reverse();   // a line is the same line from either end
      parts.push(`${kind}:${pts.join(' ')}`);
    }
  });
  if (!parts.length) return '';
  parts.sort();
  // a short hash keeps the comparison cheap for fields with thousands of plots
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (const p of parts) for (let i = 0; i < p.length; i++) { const c = p.charCodeAt(i); h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0; h2 ^= h2 >>> 13; }
  return `${epsg}|${parts.length}|${h1.toString(16)}${(h2 >>> 0).toString(16)}`;
}

/**
 * Sets of layers that are doubles of each other.
 * kind 'same': the same shapes (names may differ). kind 'name': the same name in one season with different shapes.
 * @param groups only the layers of these groups (ids); null: every group
 * @returns {{kind: 'same'|'name', fields: {id, name, groupId, group, shapes: number, trial: boolean}[], sameName: boolean, sameGroup: boolean}[]}
 */
export function findDuplicates(ws, shapesById, { groups = null } = {}) {
  const info = [], bySig = new Map();
  for (const g of ws.groups) for (const id of (groups && !groups.has(g.id) ? [] : g.fields)) {
    const f = ws.fields[id];
    if (!f) continue;
    const sig = shapeSignature(f.epsg, shapesById[id], f.layers);
    const it = { id, name: f.name, groupId: g.id, group: g.name, shapes: f.layers.reduce((a, l) => a + (l.count || 0), 0), trial: !!f.trial, sig };
    info.push(it);
    if (sig) { if (!bySig.has(sig)) bySig.set(sig, []); bySig.get(sig).push(it); }
  }
  const out = [], inSame = new Set();
  for (const list of bySig.values()) {
    if (list.length < 2) continue;
    for (const a of list) inSame.add(a.id);
    out.push({ kind: 'same', fields: list.map(({ sig, ...x }) => x), sameName: list.every((x) => norm(x.name) === norm(list[0].name)), sameGroup: list.every((x) => x.groupId === list[0].groupId) });
  }
  const byName = new Map();
  for (const it of info) { const k = `${it.groupId}|${norm(it.name)}`; if (!byName.has(k)) byName.set(k, []); byName.get(k).push(it); }
  for (const list of byName.values()) {
    if (list.length < 2) continue;
    if (list.every((x) => inSame.has(x.id)) && new Set(list.map((x) => x.sig)).size === 1) continue;     // already listed as the same shapes
    out.push({ kind: 'name', fields: list.map(({ sig, ...x }) => x), sameName: true, sameGroup: true });
  }
  return out;
}

/**
 * Everything a layer holds, as one text: its name, coordinate system, the kind, name and columns of each part, and
 * every shape with its exact coordinates, label and values, in order. Two layers match only when all of it is equal.
 */
export function exactSignature(field, layers) {
  const parts = [norm(field?.name), String(field?.epsg ?? ''), String(field?.trial ? JSON.stringify(field.trial) : '')];
  (layers || []).forEach((l, n) => {
    const m = field?.layers?.[n] || {};
    parts.push(`#${m.kind || ''}|${m.name || ''}|${(m.columns || []).join(',')}|${(l.features || []).length}`);
    for (const f of l.features || []) {
      if (f.removed) continue;
      const attrs = Object.keys(f.attrs || {}).sort().map((k) => `${k}=${f.attrs[k]}`).join(';');
      parts.push(`${(f.coords || []).map((p) => `${p[0]},${p[1]}`).join(' ')}|${f.label || ''}|${attrs}`);
    }
  });
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (const p of parts) for (let i = 0; i <= p.length; i++) { const c = i < p.length ? p.charCodeAt(i) : 10; h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0; h2 = Math.imul(h2 + c, 0x85ebca6b) >>> 0; h2 ^= h2 >>> 13; }
  return `${parts.length}|${h1.toString(16)}${(h2 >>> 0).toString(16)}`;
}

/**
 * Of layers about to be added, those that are here already exactly: the same name, system, parts, shapes, labels and
 * values (see exactSignature). A layer that differs in anything at all is not flagged.
 * @param items {{field: {name, epsg, layers}, shapes: object[]}[]}
 * @returns {{index: number, name: string, twin: {id, name, group}}[]}
 */
export function alreadyHere(ws, shapesById, items) {
  const bySig = new Map();
  for (const g of ws.groups) for (const id of g.fields) {
    const f = ws.fields[id];
    if (!f) continue;
    const sig = exactSignature(f, shapesById[id]);
    if (!bySig.has(sig)) bySig.set(sig, { id, name: f.name, group: g.name });
  }
  const out = [];
  items.forEach((it, index) => {
    const twin = bySig.get(exactSignature(it.field, it.shapes));
    if (twin) out.push({ index, name: it.field.name, twin });
  });
  return out;
}

/** Which of a set of doubles to keep: the one listed first in the highest group, a trial before a plain copy of it. */
export function extras(set) {
  const keep = set.fields.find((f) => f.trial) || set.fields[0];
  return { keep, drop: set.fields.filter((f) => f.id !== keep.id) };
}

/** The rules, in words for the sheet: when layers count as doubles, and what can still differ between them. */
export const RULES = {
  same: tx('The same shapes: every shape lies at the same place to the centimetre, in the same coordinate system, and there are as many of them. The order of the shapes, where a plot ring starts and which end a line starts from do not count.'),
  name: tx('The same name: two layers in one season have the same name (capitals and spaces do not count), but their shapes are not the same.'),
  differ: tx('Layers with the same shapes can still differ in: their names, their season, the labels of the shapes, the columns and the values in them, the names of their parts, their colour and category, whether they are a trial made here, and whether they are locked. Compare them before you remove one.'),
};

const shapeKey = (kind, coords) => {
  const k = kind === 'ab' ? 'lines' : kind;
  let pts = (coords || []).map((p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`);
  if (k === 'plots') pts = [...pts].sort(); else if (pts.length > 1 && pts[0] > pts.at(-1)) pts = pts.reverse();
  return `${k}:${pts.join(' ')}`;
};

/**
 * Side by side: what each layer of a set of doubles holds, and where they differ.
 * Shapes are paired by where they lie (as in shapeSignature), so labels and values are compared shape by shape.
 * @param ids the layers (field ids) to compare
 * @returns {{rows: {key: string, label: string, values: string[], differ: boolean}[], shapes: {label: string[], attrs: string[], missing: boolean[]}[] , differing: {labels: number, values: number, missing: number}}}
 */
export function compareLayers(ws, shapesById, ids) {
  const fields = ids.map((id) => ws.fields[id]), groupOf = (id) => ws.groups.find((g) => g.fields.includes(id));
  const parts = (f) => (f?.layers || []).map((l) => `${l.name} (${KINDS[l.kind] || l.kind}, ${l.count ?? 0})`).join('; ');
  const cols = (f) => [...new Set((f?.layers || []).flatMap((l) => l.columns || []))].join(', ');
  const count = (id) => (shapesById[id] || []).reduce((a, l) => a + (l.features || []).filter((x) => !x.removed).length, 0);
  // each shape of each layer, by where it lies
  const maps = ids.map((id, k) => {
    const m = new Map();
    (shapesById[id] || []).forEach((l, n) => { const kind = fields[k]?.layers?.[n]?.kind || '?'; for (const ft of l.features || []) if (!ft.removed) m.set(shapeKey(kind, ft.coords), ft); });
    return m;
  });
  const keys = [...new Set(maps.flatMap((m) => [...m.keys()]))];
  let labels = 0, values = 0, missing = 0;
  const shapes = keys.map((key) => {
    const fs = maps.map((m) => m.get(key) || null);
    const lab = fs.map((f) => (f ? String(f.label ?? '') : ''));
    const at = fs.map((f) => (f ? Object.keys(f.attrs || {}).sort().map((k) => `${k}=${f.attrs[k]}`).join('; ') : ''));
    const miss = fs.map((f) => !f);
    if (miss.some(Boolean)) missing++;
    else { if (new Set(lab).size > 1) labels++; if (new Set(at).size > 1) values++; }
    return { label: lab, attrs: at, missing: miss };
  });
  const row = (key, label, values) => ({ key, label, values, differ: new Set(values).size > 1 });
  const rows = [
    row('name', tx('Name'), fields.map((f) => f?.name || '')),
    row('season', tx('Season'), ids.map((id) => groupOf(id)?.name || '')),
    row('epsg', tx('Coordinate system'), fields.map((f) => `EPSG ${f?.epsg ?? '?'}`)),
    row('shapes', tx('Shapes'), ids.map((id) => String(count(id)))),
    row('parts', tx('Parts'), fields.map(parts)),
    row('columns', tx('Columns'), fields.map((f) => cols(f) || '-')),
    row('labels', tx('Labels that differ'), ids.map(() => String(labels))),
    row('values', tx('Shapes whose values differ'), ids.map(() => String(values))),
    row('missing', tx('Shapes not in every layer'), ids.map(() => String(missing))),
    row('trial', tx('A trial made here'), fields.map((f) => (f?.trial ? tx('yes') : tx('no')))),
    row('colour', tx('Own colour'), fields.map((f) => f?.style?.color || '-')),
    row('category', tx('Category'), fields.map((f) => f?.category || '-')),
    row('locked', tx('Locked'), fields.map((f) => (f?.protected ? tx('yes') : tx('no')))),
    row('source', tx('From file'), fields.map((f) => shownText(f?.source || '-'))),
  ];
  for (const r of rows) if (['labels', 'values', 'missing'].includes(r.key)) r.differ = Number(r.values[0]) > 0;
  return { rows, shapes, differing: { labels, values, missing } };
}

/** What may differ between doubles without anything being wrong: the season they lie in and the file they came from. */
export const EXPECTED = new Set(['season', 'source']);

// how each point of a set reads on its chip: when it is the same, and when it differs
const FACETS = [
  ['shapes', tx('Same shapes'), tx('Different shapes')],
  ['epsg', tx('Same coordinate system'), tx('Other coordinate system')],
  ['name', tx('Same name'), tx('Different names')],
  ['labels', tx('Same labels'), (n) => (n === 1 ? tx('1 label differs') : tx`${n} labels differ`)],
  ['values', tx('Same values'), (n) => tx`Values differ in ${n} shape${n === 1 ? '' : 's'}`],
  ['columns', tx('Same columns'), tx('Different columns')],
  ['parts', tx('Same parts'), tx('Different parts')],
  ['trial', tx('Both trials or neither'), tx('Only some are trials made here')],
  ['colour', tx('Same colour'), tx('Different colours')],
  ['category', tx('Same category'), tx('Different categories')],
  ['locked', tx('Same lock'), tx('Only some are locked')],
  ['season', tx('Same season'), tx('Different seasons')],
  ['source', tx('Same file'), tx('Different files')],
];
// the words for a group of sets, without the counts of one set
const GENERIC = { labels: tx('Labels differ'), values: tx('Values differ') };
// shown when they are the same as well; the rest only when they differ
const ALWAYS = new Set(['shapes', 'name', 'labels', 'values', 'columns']);

/**
 * At a glance, for the list of doubles: in what the layers of a set are the same, where they differ as expected
 * (season, file), and where they differ in anything else. clean: nothing else differs, so one can go without a look.
 * @returns {{facets: {key: string, text: string, kind: 'same'|'expected'|'unexpected'}[], unexpected: string[], clean: boolean}}
 */
export function setSummary(ws, shapesById, ids) {
  const c = compareLayers(ws, shapesById, ids), d = c.differing;
  const differ = Object.fromEntries(c.rows.map((r) => [r.key, r.differ]));
  differ.shapes = differ.shapes || d.missing > 0;
  const facets = [];
  for (const [key, same, other] of FACETS) {
    if (!differ[key]) { if (ALWAYS.has(key)) facets.push({ key, text: same, kind: 'same' }); continue; }
    const text = typeof other === 'function' ? other(d[key]) : other;
    facets.push({ key, text, kind: EXPECTED.has(key) ? 'expected' : 'unexpected', ...(typeof other === 'function' ? { short: GENERIC[key] } : {}) });
  }
  const unexpected = facets.filter((f) => f.kind === 'unexpected').map((f) => f.key);
  return { facets, unexpected, clean: !unexpected.length };
}

/**
 * Sets of doubles that look alike, together: those that are the same and differ in the same points (counts aside),
 * so they can be looked at and decided on at once. Sets where only season and file differ come first, then the
 * larger groups. @param items {{set, summary: ReturnType<setSummary>}[]}
 * @returns {{key: string, facets: {key, text, kind}[], clean: boolean, items: object[]}[]}
 */
export function groupSets(items) {
  const byKey = new Map();
  for (const it of items) {
    const facets = it.summary.facets.map((f) => ({ key: f.key, kind: f.kind, text: f.short || f.text }));
    const key = `${it.set.kind}|${facets.map((f) => `${f.kind}:${f.key}`).join(',')}`;
    if (!byKey.has(key)) byKey.set(key, { key, kind: it.set.kind, facets, clean: it.summary.clean, items: [] });
    byKey.get(key).items.push(it);
  }
  return [...byKey.values()].sort((a, b) => (b.clean - a.clean) || (b.items.length - a.items.length));
}
