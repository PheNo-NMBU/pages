// Who changed what in a workspace: short lines kept in the workspace itself (ws.log), so they travel with
// its file, its backup and the shared folder. Looking (showing, hiding, colours, the order) is not written down.
// Pure: no DOM, no storage.

import { logged } from '../mgis2x/i18n.js';

export const LOG_MAX = 2000;
export const SAME_WITHIN_MS = 2 * 60 * 1000;     // the same line by the same person this soon after is one change
const NOBODY = 'Someone';

const q = (name) => `"${name}"`;
const strip = (f) => { if (!f) return ''; const { visible, off, shown, style, category, edited, ...rest } = f; return JSON.stringify(rest); };

/** What changed between two workspaces, as short lines ([] when only looks changed). */
export function describeChange(prev, next) {
  if (!prev || !next || prev === next) return [];
  const out = [];
  const pg = new Map(prev.groups.map((g) => [g.id, g])), ng = new Map(next.groups.map((g) => [g.id, g]));
  const groupOf = (ws, id) => ws.groups.find((g) => g.fields.includes(id));
  for (const g of next.groups) {
    const was = pg.get(g.id);
    if (!was) { out.push(logged`Made ${g.permanent ? logged('the group') : logged('the season')} ${q(g.name)}`); continue; }
    if (was.name !== g.name) out.push(logged`Renamed ${q(was.name)} to ${q(g.name)}`);
    if (!!was.protected !== !!g.protected) out.push(logged`${g.protected ? logged('Locked') : logged('Unlocked')} ${q(g.name)} against changes`);
    if (!!was.locked !== !!g.locked) out.push(logged`${g.locked ? logged('Fixed') : logged('Freed')} the order of ${q(g.name)}`);
  }
  for (const g of prev.groups) if (!ng.has(g.id)) out.push(logged`Removed ${g.permanent ? logged('the group') : logged('the season')} ${q(g.name)}`);
  for (const [id, f] of Object.entries(next.fields)) {
    const was = prev.fields[id];
    const g = groupOf(next, id);
    if (!was) { out.push(logged`Added ${q(f.name)}${g ? logged` to ${q(g.name)}` : ''}`); continue; }
    if (was === f) continue;
    if (was.name !== f.name) out.push(logged`Renamed ${q(was.name)} to ${q(f.name)}`);
    if (!!was.protected !== !!f.protected) out.push(logged`${f.protected ? logged('Locked') : logged('Unlocked')} ${q(f.name)} against changes`);
    const pgOf = groupOf(prev, id);
    if (pgOf && g && pgOf.id !== g.id) out.push(logged`Moved ${q(f.name)} from ${q(pgOf.name)} to ${q(g.name)}`);
    if (JSON.stringify(was.trial) !== JSON.stringify(f.trial)) out.push(logged`Changed the trial ${q(f.name)}`);
    else if (was.name === f.name && !!was.protected === !!f.protected && strip(was) !== strip(f)) out.push(logged`Changed ${q(f.name)}`);
    if (was.category !== f.category) out.push(logged`Gave ${q(f.name)} another category`);
  }
  for (const [id, f] of Object.entries(prev.fields)) if (!next.fields[id]) out.push(logged`Removed ${q(f.name)}`);
  const pn = new Map((prev.notes || []).map((n) => [n.id, n])), nn = new Map((next.notes || []).map((n) => [n.id, n]));
  for (const [id, n] of nn) { if (!pn.has(id)) out.push(logged('Added a note')); else if (JSON.stringify(pn.get(id)) !== JSON.stringify(n)) out.push(logged('Changed a note')); }
  for (const id of pn.keys()) if (!nn.has(id)) out.push(logged('Removed a note'));
  if (JSON.stringify((prev.guides || []).map((g) => g.coords || g)) !== JSON.stringify((next.guides || []).map((g) => g.coords || g))) out.push(logged('Changed guide lines'));
  if (JSON.stringify(prev.designs || []) !== JSON.stringify(next.designs || [])) out.push(logged('Changed the trial designs'));
  if (JSON.stringify(prev.sharedKeys || null) !== JSON.stringify(next.sharedKeys || null)) out.push(next.sharedKeys ? logged('Changed the keys shared with the team') : logged('Stopped sharing keys with the team'));
  if (JSON.stringify(prev.tractors || []) !== JSON.stringify(next.tractors || [])) out.push(logged('Changed the tractors'));
  if (JSON.stringify(prev.farms || []) !== JSON.stringify(next.farms || [])) out.push(logged('Changed the farms'));
  return [...new Set(out)];
}

// what only changes how things look on this screen: never a reason to save into the shared folder
const VIEW_ONLY = { ws: ['log', 'background', 'guidesOff'], group: ['visible', 'types'], field: ['visible', 'off'] };
const omit = (o, keys) => { if (!o || typeof o !== 'object') return o; const out = { ...o }; for (const k of keys) delete out[k]; return out; };
const content = (ws) => JSON.stringify({ ...omit(ws, VIEW_ONLY.ws), groups: (ws.groups || []).map((g) => omit(g, VIEW_ONLY.group)),
  fields: Object.fromEntries(Object.entries(ws.fields || {}).map(([id, f]) => [id, omit(f, VIEW_ONLY.field)])) });

/** True when something worth keeping changed (a style, a category, a value), not only what is shown or hidden. */
export function contentChanged(prev, next) {
  if (!prev || !next || prev === next) return false;
  return content(prev) !== content(next);
}

/**
 * In a copy of one's own, the layers and seasons of the master stay as they are: the name of the first one this change
 * would alter, or ''. Adding to a season of the master is fine; showing and hiding too.
 * @param master { fields: Set of ids, groups: Set of ids }
 */
export function touchesMaster(prev, next, master) {
  if (!prev || !next || prev === next || !master) return '';
  for (const id of master.fields) {
    const a = prev.fields?.[id], b = next.fields?.[id];
    if (!a) continue;
    if (!b || JSON.stringify(omit(a, VIEW_ONLY.field)) !== JSON.stringify(omit(b, VIEW_ONLY.field))) return a.name;
    const ga = (prev.groups || []).find((g) => g.fields.includes(id))?.id, gb = (next.groups || []).find((g) => g.fields.includes(id))?.id;
    if (ga !== gb) return a.name;
  }
  const ng = new Map((next.groups || []).map((g) => [g.id, g]));
  for (const g of prev.groups || []) {
    if (!master.groups.has(g.id)) continue;
    const n = ng.get(g.id);
    if (!n) return g.name;
    const { fields: fa, ...a } = omit(g, VIEW_ONLY.group), { fields: fb, ...b } = omit(n, VIEW_ONLY.group);
    if (JSON.stringify(a) !== JSON.stringify(b)) return g.name;
  }
  return '';
}

/**
 * How each layer of a colleague's copy stands against the master: 'new' (not in the master), 'changed' (in both,
 * different, and changed in the copy since; a layer only the master changed later is 'older'), 'same', or 'both'
 * (a copy that names the master it started from, `basedOn`, changed it, and the master changed it too since then).
 * @param copy, master parsed backups ({ workspace, shapes })
 */
export function copyAgainstMaster(copy, master) {
  const out = {}, mws = master?.workspace || { fields: {}, groups: [] };
  const key = (ws, id) => `${(ws.groups || []).find((g) => g.fields.includes(id))?.name || ''}|${ws.fields[id]?.name || ''}`;
  const byName = new Map(Object.keys(mws.fields || {}).map((id) => [key(mws, id), id]));
  for (const [id, f] of Object.entries(copy.workspace.fields || {})) {
    const mid = mws.fields?.[id] ? id : byName.get(key(copy.workspace, id));
    if (!mid) { out[id] = { state: 'new' }; continue; }
    const m = mws.fields[mid];
    const same = JSON.stringify(omit(f, VIEW_ONLY.field)) === JSON.stringify(omit(m, VIEW_ONLY.field)) && JSON.stringify(copy.shapes?.[id] || []) === JSON.stringify(master.shapes?.[mid] || []);
    if (same) { out[id] = { state: 'same', master: mid }; continue; }
    // the log says when each side last changed it: the master changed it after the copy did, so the copy is behind
    const lastAbout = (ws, name) => (ws.log || []).reduce((t, e) => (e.what.includes(`"${name}"`) ? Math.max(t, Date.parse(e.at) || 0) : t), 0);
    const inMaster = lastAbout(mws, m.name), inCopy = lastAbout(copy.workspace, f.name);
    // a copy sent from a phone says which master it started from: a layer changed on both sides since then clashes
    const base = Date.parse(copy.basedOn || '') || 0;
    if (base && inCopy > base && inMaster > base) { out[id] = { state: 'both', master: mid }; continue; }
    if (base && inCopy <= base) { out[id] = { state: 'older', master: mid }; continue; }
    out[id] = { state: base ? 'changed' : inMaster > inCopy ? 'older' : 'changed', master: mid };
  }
  return out;
}

/**
 * The lines of a change that was named by what made it ("Deleted 3 lines from ..."): the name takes the place of the
 * plain "Changed ..." lines, and what else changed with it (a layer that was made) stays beside it.
 */
export function namedChange(lines, what) {
  return what ? [what, ...lines.filter((l) => !l.startsWith('Changed "'))] : lines;
}

/**
 * The workspace with these lines written down.
 * @param who the name of the person, or '' @param when Date
 */
export function addToLog(ws, lines, who, when = new Date()) {
  if (!lines.length) return ws;
  const by = String(who || '').trim() || NOBODY, at = when.toISOString();
  let log = [...(ws.log || [])];
  for (const what of lines) {
    const last = log[log.length - 1];
    if (last && last.by === by && last.what === what && when - new Date(last.at) < SAME_WITHIN_MS) { log[log.length - 1] = { ...last, at }; continue; }
    log.push({ at, by, what });
  }
  if (log.length > LOG_MAX) log = log.slice(log.length - LOG_MAX);
  return { ...ws, log };
}

/**
 * Lines written by one action, one after another, read as one: the same person, the same moment and the same words
 * around the first name in quotes (one bulk change of 37 layers). Newest first, as `entries` are given.
 * @param {{at: string, by: string, what: string}[]} entries
 * @returns {{at: string, by: string, what: string, items: object[]}[]} `what` names the first two and says how many more
 */
export function groupLog(entries) {
  const QUOTED = /"[^"]*"/;
  const shape = (w) => (QUOTED.test(w) ? w.replace(QUOTED, '\u0000') : null);
  const out = [];
  for (const e of entries) {
    const last = out[out.length - 1], k = shape(e.what);
    if (last && k !== null && last.key === k && last.by === e.by && last.at === e.at) { last.items.push(e); continue; }
    out.push({ at: e.at, by: e.by, key: k, items: [e] });
  }
  return out.map(({ key, items, at, by }) => {
    if (items.length === 1) return { at, by, what: items[0].what, items };
    const names = items.map((x) => x.what.match(QUOTED)[0]);
    const list = names.length === 2 ? `${names[0]} and ${names[1]}` : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
    return { at, by, what: key.replace('\u0000', list), items };
  });
}

/** Who last changed a layer, a season or anything whose name is in the line; newest first. */
export const linesAbout = (ws, name) => (ws.log || []).filter((e) => e.what.includes(`"${name}"`)).reverse();

/** The log as CSV: when, who, what. */
export function logCsv(ws) {
  const cell = (s) => (/[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  return ['when,who,what', ...(ws.log || []).map((e) => [e.at.slice(0, 16).replace('T', ' '), e.by, e.what].map(cell).join(','))].join('\n');
}
