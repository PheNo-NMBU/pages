// Selecting the shapes of one layer and changing them: the rules, without the page (ui/featedit.js is the page).
// One layer can be changed at a time, and only after the user allowed it; everything else stays locked.

import { tx, phrase } from '../mgis2x/i18n.js';

/**
 * The rows selected after a tap on row i. A plain tap selects that row alone; with `multi` (Ctrl, Shift,
 * or "Select many") the row is added, or taken out when it was selected already.
 * @param {Iterable<number>} rows @param {number} i @param {boolean} multi @returns {number[]} ascending
 */
export function tapRows(rows, i, multi) {
  if (!multi) return [i];
  const s = new Set(rows);
  s.has(i) ? s.delete(i) : s.add(i);
  return [...s].sort((a, b) => a - b);
}

/**
 * Shapes moved by (dx, dy) in the map's units. The move is made in the map's system and brought back to the
 * layer's own; heights and other numbers after x and y are kept. Shapes not in `rows` are returned as they are.
 * @param {object[]} features @param {Iterable<number>} rows
 * @param {(c: number[]) => number[]} toMap @param {(c: number[]) => number[]} fromMap
 */
export function shiftFeatures(features, rows, toMap, fromMap, dx, dy) {
  const pick = new Set(rows);
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || (!dx && !dy)) return features;
  return features.map((ft, i) => {
    if (!pick.has(i) || !ft.coords?.length) return ft;
    return { ...ft, coords: ft.coords.map((p) => {
      const m = toMap(p.slice(0, 2)), back = fromMap([m[0] + dx, m[1] + dy]);
      return [back[0], back[1], ...p.slice(2)];
    }) };
  });
}

/**
 * The field outline after rows left a layer: gone when its shape left, pointing at the same shape otherwise.
 * @param {{fieldId: string, layer: number, index: number}|null} outline @param {Iterable<number>} removed rows that left
 */
export function outlineAfterRemove(outline, fieldId, n, removed) {
  if (!outline || outline.fieldId !== fieldId || outline.layer !== n) return outline || null;
  const gone = [...removed];
  if (gone.includes(outline.index)) return null;
  const before = gone.filter((i) => i < outline.index).length;
  return before ? { ...outline, index: outline.index - before } : outline;
}

/**
 * Why a layer cannot be changed now, or '' when it can be: 'view' (looking at the master, read only), 'trial'
 * (its shapes come from the design), 'master' (a master layer in one's own copy), 'protected' (locked by the user).
 */
export function editBlock({ readOnly = false, trial = false, master = false, protectedName = '' } = {}) {
  if (readOnly) return 'view';
  if (trial) return 'trial';
  if (master) return 'master';
  if (protectedName) return 'protected';
  return '';
}

const NOUN = { plots: 'area', lines: 'line', ab: 'line', points: 'point', labels: 'label' };
/** "3 lines", "1 area". */
export function countText(count, kind) { return phrase`${count} ${NOUN[kind] || 'shape'}${count === 1 ? '' : 's'}`; }

/** The shapes of a change as the history names them: "area 107" for one with a label, "3 areas" for more. */
export function shapesText(features, rows, kind) {
  const list = [...rows], label = list.length === 1 ? String(features[list[0]]?.label || '').trim().replace(/"/g, "'") : '';
  return label ? phrase`${NOUN[kind] || 'shape'} ${label}` : countText(list.length, kind);
}

/**
 * The menu of the selected shapes (a right click on the map). Looking and copying are always there; what changes
 * the layer is only listed when the layer may be changed, so nothing of it shows in a read-only view.
 * @param o {{count: number, kind: string, layerName: string, block: string, editing: boolean}}
 * @returns {{key?: string, label?: string, sub?: string, head?: string, danger?: boolean}[]}
 */
export function menuOptions({ count, kind, layerName, block = '', editing = false }) {
  const one = count === 1, them = one ? 'it' : 'them', out = [{ head: tx('View') }];
  if (one) out.push({ key: 'details', label: tx('Details…'), sub: tx('Its values and size, and the tools for one shape') });
  out.push({ key: 'zoom', label: tx('Zoom to') }, { key: 'table', label: tx('Show in the table…'), sub: tx('The table of the layer, with the selected rows ticked') });
  if (block !== 'view' && block !== 'trial') out.push({ key: 'copy', label: tx('Copy to a layer…'), sub: tx`The layer ${one ? 'it is' : 'they are'} in stays as it is` });
  if (!block || block === 'protected' || block === 'master') {
    out.push({ head: tx`Change (${editing ? tx('the layer is open for changes') : tx('asks first')})` });
    out.push({ key: 'drag', label: one ? tx('Move it on the map') : tx('Move them on the map'), sub: tx`Drag ${them} to another place` });
    out.push({ key: 'moveby', label: tx('Move by a distance…'), sub: tx('So many metres east and north') });
    out.push({ key: 'move', label: tx('Move to a layer…'), sub: tx`Takes ${them} out of this layer` });
    out.push({ key: 'delete', label: tx('Delete…'), danger: true });
  }
  out.push({ head: tx('Selection') }, { key: 'clear', label: tx('Select nothing') });
  out.push({ head: tx('The layer') }, { key: 'layer', label: `${layerName}…`, sub: tx('The menu of the whole layer') });
  return out;
}

// What a menu of a layer, a season or a trial offers that changes it: left out while the master is only looked at.
const CHANGING = new Set(['edit', 'draw', 'colour', 'style', 'clearstyle', 'category', 'rename', 'up', 'down', 'move', 'copy', 'protect', 'remove', 'trial', 'totrial', 'sortaz', 'renamemany', 'names-in', 'lock',
  'position', 'anchor', 'fill', 'design', 'labels', 'final']);
/** The options of such a menu without what changes something, and without headings that have nothing left under them. */
export function lookingOnly(options) {
  const left = options.filter((o) => o.head || !CHANGING.has(o.key));
  return left.filter((o, i) => !o.head || (left[i + 1] && !left[i + 1].head));
}

/** How far a move went, for the message: "2.41 m" or "" when the map is not in metres. */
export function moveText(dx, dy, metric = true) {
  if (!metric) return '';
  const d = Math.hypot(dx, dy);
  return d >= 100 ? `${d.toFixed(0)} m` : `${d.toFixed(2)} m`;
}
