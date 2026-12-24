// Orthomosaics are named "yyyymmdd location drone ...". The date, the season (its year), the place and the
// drone are read from the name, so pictures can be listed and switched by season. Pure: no DOM, no storage.

import { tx } from '../mgis2x/i18n.js';

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const OTHER = '-';

/**
 * @returns {{date: string, year: string, location: string, drone: string, rest: string}|null} null when the name does not start with a date
 */
export function parseOrthoName(name) {
  const stem = String(name || '').replace(/\.(tiff?|TIFF?)$/, '').trim();
  const m = /^(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})(?:[\s_-]+(.*))?$/.exec(stem);
  if (!m) return null;
  const [, y, mo, d] = m, month = Number(mo), day = Number(d);
  if (Number(y) < 1990 || Number(y) > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  let parts = (m[4] || '').split(/[\s_]+/).filter(Boolean);
  if (parts.length === 1 && parts[0].includes('-')) parts = parts[0].split('-').filter(Boolean);
  return { date: `${y}-${mo}-${d}`, year: y, location: parts[0] || '', drone: parts[1] || '', rest: parts.slice(2).join(' ') };
}

/** The season of a picture: the year set by hand, else the year in its name, else '-'. */
export const seasonOf = (rec) => String(rec.season || parseOrthoName(rec.name)?.year || OTHER);

export const GROUPINGS = [
  { key: 'season', label: tx('By season'), sub: tx('The year at the start of the name') },
  { key: 'area', label: tx('By area'), sub: tx('Pictures that cover the same ground, named after the field under them') },
  { key: 'location', label: tx('By location'), sub: tx('The word after the date') },
  { key: 'drone', label: tx('By drone'), sub: tx('The second word after the date') },
  { key: 'list', label: tx('One list'), sub: tx('In the order they are drawn; drag to change it') },
];

/**
 * The pictures in groups. Seasons run from the newest; places and drones by name; pictures whose name tells nothing come last.
 * Inside a group the newest picture is first.
 * @returns {{key: string, label: string, items: object[]}[]}
 */
export function groupImages(images, by = 'season', opts = {}) {
  if (by === 'area') return groupByArea(images, opts);
  const groups = new Map();
  for (const r of images) {
    const p = parseOrthoName(r.name);
    const key = by === 'season' ? seasonOf(r) : by === 'location' ? (p?.location || OTHER) : (p?.drone || OTHER);
    const k = key.toLowerCase();
    if (!groups.has(k)) groups.set(k, { key: k, label: key === OTHER ? (by === 'season' ? tx('No date in the name') : by === 'location' ? tx('No location in the name') : tx('No drone in the name')) : key, items: [] });
    groups.get(k).items.push(r);
  }
  const out = [...groups.values()];
  out.sort((a, b) => (a.key === OTHER) - (b.key === OTHER) || (by === 'season' ? byName.compare(b.key, a.key) : byName.compare(a.key, b.key)));
  const when = (r) => parseOrthoName(r.name)?.date || '';
  for (const g of out) g.items.sort((a, b) => when(b).localeCompare(when(a)) || byName.compare(a.name, b.name));
  return out;
}

/** The ids of the newest picture of each location (by the date in the name) among these pictures. */
export function newestPerLocation(images) {
  const best = new Map();
  for (const r of images) {
    const p = parseOrthoName(r.name);
    if (!p) continue;
    const k = p.location.toLowerCase(), cur = best.get(k);
    if (!cur || p.date > cur.date) best.set(k, { date: p.date, id: r.id });
  }
  return new Set([...best.values()].map((x) => x.id));
}

/** The pictures ordered by the date in their name, newest first; names without a date keep their order at the end. */
export function sortedByDate(images) {
  const dated = images.filter((r) => parseOrthoName(r.name)), rest = images.filter((r) => !parseOrthoName(r.name));
  dated.sort((a, b) => parseOrthoName(b.name).date.localeCompare(parseOrthoName(a.name).date) || byName.compare(a.name, b.name));
  return [...dated, ...rest];
}

/** 'On 3 Jul 2026 · Lindmark · M3M' for the line under a name; '' when the name tells nothing. */
export function nameFacts(name) {
  const p = parseOrthoName(name);
  if (!p) return '';
  const months = [tx('Jan'), tx('Feb'), tx('Mar'), tx('Apr'), tx('May'), tx('Jun'), tx('Jul'), tx('Aug'), tx('Sep'), tx('Oct'), tx('Nov'), tx('Dec')];
  return [`${Number(p.date.slice(8))} ${months[Number(p.date.slice(5, 7)) - 1]} ${p.year}`, p.location, p.drone].filter(Boolean).join(' · ');
}

/**
 * Pictures that cover the same ground, together: two pictures go in one group when their footprints overlap by at
 * least a quarter of the smaller one (and so on, along a chain). Footprints are [minX, minY, maxX, maxY] in one
 * system of metres.
 * @param opts.extentOf (record) => extent or null; @param opts.nameOf (extent) => a field's name there, or ''
 * @returns {{key, label, items, extent}[]} groups by name; a picture without a footprint goes to "Place not known"
 */
export function groupByArea(images, { extentOf = () => null, nameOf = () => '' } = {}) {
  const ex = images.map((r) => extentOf(r)), parent = images.map((_, i) => i);
  const root = (i) => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const area = (e) => Math.max(0, e[2] - e[0]) * Math.max(0, e[3] - e[1]);
  for (let i = 0; i < images.length; i++) for (let j = i + 1; j < images.length; j++) {
    const a = ex[i], b = ex[j];
    if (!a || !b) continue;
    const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), hgt = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
    if (w > 0 && hgt > 0 && w * hgt >= 0.25 * Math.min(area(a), area(b))) parent[root(i)] = root(j);
  }
  const clusters = new Map(), lost = [];
  images.forEach((r, i) => {
    if (!ex[i]) { lost.push(r); return; }
    const k = root(i);
    if (!clusters.has(k)) clusters.set(k, { items: [], extent: [...ex[i]] });
    const c = clusters.get(k);
    c.items.push(r);
    c.extent = [Math.min(c.extent[0], ex[i][0]), Math.min(c.extent[1], ex[i][1]), Math.max(c.extent[2], ex[i][2]), Math.max(c.extent[3], ex[i][3])];
  });
  const when = (r) => parseOrthoName(r.name)?.date || '';
  const out = [...clusters.values()].map((c) => {
    // the field under it, else the place most of its names give, else where it lies
    const places = new Map();
    for (const r of c.items) { const p = parseOrthoName(r.name)?.location; if (p) places.set(p, (places.get(p) || 0) + 1); }
    const place = [...places.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const label = nameOf(c.extent) || place || tx`Area at ${Math.round((c.extent[0] + c.extent[2]) / 2)} E, ${Math.round((c.extent[1] + c.extent[3]) / 2)} N`;
    return { key: `area:${label.toLowerCase()}`, label, items: c.items, extent: c.extent };
  });
  out.sort((a, b) => byName.compare(a.label, b.label));
  const seen = new Map();
  for (const g of out) { const n = (seen.get(g.key) || 0) + 1; seen.set(g.key, n); if (n > 1) { g.key += `#${n}`; g.label += ` (${n})`; } }
  if (lost.length) out.push({ key: OTHER, label: tx('Place not known'), items: lost, extent: null });
  for (const g of out) g.items.sort((a, b) => when(b).localeCompare(when(a)) || byName.compare(a.name, b.name));
  return out;
}
