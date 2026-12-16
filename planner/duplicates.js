// Layers that are there twice: the same shapes under any name, or the same name twice in one season.
// Pure: no DOM, no map.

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
 * @returns {{kind: 'same'|'name', fields: {id, name, groupId, group, shapes: number, trial: boolean}[], sameName: boolean, sameGroup: boolean}[]}
 */
export function findDuplicates(ws, shapesById) {
  const info = [], bySig = new Map();
  for (const g of ws.groups) for (const id of g.fields) {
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
