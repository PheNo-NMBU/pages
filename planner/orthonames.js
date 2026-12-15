// Orthomosaics are named "yyyymmdd location drone ...". The date, the season (its year), the place and the
// drone are read from the name, so pictures can be listed and switched by season. Pure: no DOM, no storage.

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
  { key: 'season', label: 'By season', sub: 'The year at the start of the name' },
  { key: 'location', label: 'By location', sub: 'The word after the date' },
  { key: 'drone', label: 'By drone', sub: 'The second word after the date' },
  { key: 'list', label: 'One list', sub: 'In the order they are drawn; drag to change it' },
];

/**
 * The pictures in groups. Seasons run from the newest; places and drones by name; pictures whose name tells nothing come last.
 * Inside a group the newest picture is first.
 * @returns {{key: string, label: string, items: object[]}[]}
 */
export function groupImages(images, by = 'season') {
  const groups = new Map();
  for (const r of images) {
    const p = parseOrthoName(r.name);
    const key = by === 'season' ? seasonOf(r) : by === 'location' ? (p?.location || OTHER) : (p?.drone || OTHER);
    const k = key.toLowerCase();
    if (!groups.has(k)) groups.set(k, { key: k, label: key === OTHER ? (by === 'season' ? 'No date in the name' : by === 'location' ? 'No location in the name' : 'No drone in the name') : key, items: [] });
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

/** 'On 3 Jul 2026 · Vollebekk · M3M' for the line under a name; '' when the name tells nothing. */
export function nameFacts(name) {
  const p = parseOrthoName(name);
  if (!p) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return [`${Number(p.date.slice(8))} ${months[Number(p.date.slice(5, 7)) - 1]} ${p.year}`, p.location, p.drone].filter(Boolean).join(' · ');
}
