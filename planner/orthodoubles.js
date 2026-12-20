// One orthomosaic listed twice: the same file (same name and size) reached two ways, for example picked by hand
// and read again from the sync folder or a restored backup. Which entry stays, and what the one that goes leaves
// behind. Pure: it only reads the entries it is given.

/** Same name (any case) and same size: the same file, whatever folder it was read from or what date it has now. */
export const sameKey = (r) => `${String(r.name).toLowerCase()}|${r.size}`;

/**
 * How useful an entry is now. Shown from the .tif beats a light version, which beats an exact copy kept in the browser,
 * which beats a file the browser will ask about, which beats a file that must be chosen again.
 */
function rank(r, inFolder) {
  const now = r.status === 'ready' ? (r.light ? 4 : 5) : r.kept ? 3 : r.status === 'locked' ? 2 : 1;
  return now * 2 + (inFolder(r) === true || /\/images\//.test(String(r.where || '')) ? 1 : 0);
}

/**
 * The doubles in a list of entries. Light previews from a backup are not counted: a file takes their place by itself.
 * @param {object[]} images the entries of My images
 * @param {(r: object) => boolean|null} inFolder true when the entry's file lies in the sync folder
 * @returns {{keep: object, drop: object[], carry: object}[]} one item for each file listed more than once.
 *   `carry`: what the entry that stays takes over from the ones that go (season, shift), where it has none of its own.
 */
export function findDoubles(images, inFolder = () => null) {
  const groups = new Map();
  for (const r of images) {
    if (r.preview) continue;
    const k = sameKey(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const out = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // the best entry stays; between equals, the one listed first (the order the user gave them)
    const keep = list.reduce((best, r) => (rank(r, inFolder) > rank(best, inFolder) ? r : best));
    const drop = list.filter((r) => r !== keep);
    const carry = {};
    if (!keep.season) { const s = drop.find((r) => r.season)?.season; if (s) carry.season = s; }
    if (!keep.shift) { const s = drop.find((r) => Array.isArray(r.shift))?.shift; if (s) carry.shift = s; }
    out.push({ keep, drop, carry });
  }
  return out;
}

/**
 * The doubles that can be tidied without asking: the entry that stays is on the map at full resolution, and every one
 * that goes is not on the map now (the browser asks for its file, or it must be chosen again). Nothing shown goes.
 */
export const safeDoubles = (doubles) => doubles.filter((d) => d.keep.status === 'ready' && !d.keep.light && d.drop.every((r) => r.status !== 'ready'));
