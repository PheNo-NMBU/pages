// Trials in the workspace. A trial is a field of a season whose shapes are not stored: the field
// record holds its design, placement record, plot data and every earlier version, and the shapes
// are worked out from them (trial/record.js). Pure functions; each returns a new workspace.

import { tx, logged } from '../mgis2x/i18n.js';
import { newId, groupOfField } from './model.js';
import { METHOD, angleOfBearing, labelProblems, makeRecord, normalizeDesign, pointInPolygon, problemsOf, trialFromRecord, validateRecord } from './trial/record.js';
import { corners } from './trial/place.js';
import { gcpPoints } from './trial/gcp.js';

export const MAX_UNDO = 50;
export const MERGE_MS = 3000;
export const isTrial = (field) => !!field?.trial;

/** Layer list and shapes of a trial: plots, then guidance and maintenance lines, then lane points. */
export function trialLayers(name, trial, now = null) {
  const t = trialFromRecord(trial.design, trial.record, { data: trial.data, overrides: trial.overrides, now });
  // places without a plot stay in the list (marked removed, drawn only while labels are edited) so plot i is always the same plot
  const layers = [{ name, kind: 'plots', count: t.plots.filter((f) => !f.removed).length, columns: t.plotColumns }], shapes = [{ features: t.plots }];
  if (t.lines.length) { layers.push({ name: `${name}_AB`, kind: 'ab', count: t.lines.length, columns: t.lineColumns }); shapes.push({ features: t.lines.map((f, i) => ({ ...f, lineType: t.lineTypes[i] })) }); }
  if (t.points.length) { layers.push({ name: `${name}_AB points`, kind: 'points', count: t.points.length, columns: [] }); shapes.push({ features: t.points }); }
  const gcps = gcpPoints(t.size, t.origin, t.angle, t.design.gcp);
  if (gcps.length) { layers.push({ name: `${name}_GCP`, kind: 'points', count: gcps.length, columns: ['NAME', 'NUMBER'] }); shapes.push({ features: gcps }); }
  return { layers, shapes, built: t };
}

const version = (trial, what, when) => ({ at: when.toISOString(), what, design: trial.design, record: trial.record });

/**
 * A new trial field. Throws TrialError when the design or the record cannot be built.
 * @param {{design, record, data?: object, overrides?: object}} trial
 * @returns {{field: object, shapes: object[]}}
 */
export function newTrialField(name, trial, when = new Date(), id = newId('f')) {
  const tr = { design: normalizeDesign(trial.design), record: trial.record, data: trial.data || { columns: [], plots: {} }, overrides: trial.overrides || null, versions: [], created: when.toISOString() };
  const { layers, shapes } = trialLayers(name, tr, when);
  tr.versions = [version(tr, logged('Placed'), when)];
  return { field: { id, name, visible: true, epsg: tr.record.zone, source: 'Trial builder', layers, trial: tr }, shapes };
}

/** A copy of a trial as a new, open trial at the same place: same design, placement and plot data, a history of its own. */
export function copyTrialField(field, name = field.name, when = new Date(), id = newId('f')) {
  const tr = field.trial;
  const out = newTrialField(name, structuredClone({ design: tr.design, record: { ...tr.record, final: false }, data: tr.data, overrides: tr.overrides }), when, id);
  out.field.trial.versions[0].what = logged`Copied from "${field.name}"`;
  return out;
}

/**
 * Change a trial's design, placement or plot data. A change of design or placement is a new
 * version; a final trial refuses it. Returns [workspace, shapes] or throws TrialError / Error.
 * @param {{design?, record?, data?, overrides?}} patch
 */
export function changeTrial(ws, fieldId, patch, what, when = new Date(), reopening = false) {
  const field = ws.fields[fieldId];
  if (!isTrial(field)) throw new Error(tx('This field is not a trial.'));
  const old = field.trial, moves = patch.design !== undefined || patch.record !== undefined;
  if (old.record.final && moves && !reopening) throw new Error(tx('This trial is marked final. Reopen it to change it.'));
  const tr = { ...old, ...patch };
  if (patch.design) tr.design = normalizeDesign(patch.design);
  const { layers, shapes } = trialLayers(field.name, tr, new Date(old.created));
  if (moves) { tr.versions = [...old.versions, version(tr, what, when)]; }
  return [{ ...ws, fields: { ...ws.fields, [fieldId]: { ...field, layers, epsg: tr.record.zone, trial: tr } } }, shapes];
}

/** Where undo and redo stand: {undo: boolean, redo: boolean}. Undo walks back at most MAX_UNDO steps. */
export function undoState(field) {
  const tr = field.trial, steps = tr.undo || [];
  return { undo: steps.length > 0, redo: (tr.redo || []).length > 0 };
}

/**
 * A change that can be undone: like changeTrial, and remembers the state before it.
 * Undo and redo are themselves new versions, so nothing is lost from the history.
 * @param {boolean} merge fold this change into the one before it when that was the same kind and moments ago
 */
export function editTrial(ws, fieldId, patch, what, when = new Date(), merge = false) {
  const before = ws.fields[fieldId].trial;
  const [next, shapes] = changeTrial(ws, fieldId, patch, what, when);
  const tr = next.fields[fieldId].trial, last = before.versions.at(-1);
  // small steps in a row (nudges with the keys) count as one change: one version, one undo
  if (merge && last && last.what === what && when - new Date(last.at) < MERGE_MS && (before.undo || []).length) {
    next.fields[fieldId] = { ...next.fields[fieldId], trial: { ...tr, versions: [...before.versions.slice(0, -1), tr.versions.at(-1)], undo: before.undo, redo: [] } };
    return [next, shapes];
  }
  const undo = [...(before.undo || []), { design: before.design, record: before.record }].slice(-MAX_UNDO);
  next.fields[fieldId] = { ...next.fields[fieldId], trial: { ...tr, undo, redo: [] } };
  return [next, shapes];
}

function step(ws, fieldId, from, to, what, when) {
  const before = ws.fields[fieldId].trial, stack = before[from] || [];
  if (!stack.length) return null;
  const target = stack.at(-1);
  if (before.record.final) throw new Error(tx('This trial is marked final. Reopen it to change it.'));
  const [next, shapes] = changeTrial(ws, fieldId, { design: target.design, record: { ...target.record, final: false } }, what, when);
  const tr = next.fields[fieldId].trial;
  next.fields[fieldId] = { ...next.fields[fieldId], trial: { ...tr, [from]: stack.slice(0, -1), [to]: [...(before[to] || []), { design: before.design, record: before.record }].slice(-MAX_UNDO) } };
  return [next, shapes];
}
/** @returns [workspace, shapes] or null when there is nothing to undo */
export const undoTrial = (ws, fieldId, when = new Date()) => step(ws, fieldId, 'undo', 'redo', logged('Undo'), when);
export const redoTrial = (ws, fieldId, when = new Date()) => step(ws, fieldId, 'redo', 'undo', logged('Redo'), when);

/** Bring an earlier version back; this adds a new version. */
export function restoreVersion(ws, fieldId, index, when = new Date()) {
  const v = ws.fields[fieldId].trial.versions[index];
  if (!v) throw new Error(tx('That version does not exist.'));
  return editTrial(ws, fieldId, { design: v.design, record: { ...v.record, final: false } }, logged`Restored the version of ${v.at.slice(0, 16).replace('T', ' ')}`, when);
}

/** Mark a trial final (frozen), or reopen it with a note. */
export function setFinal(ws, fieldId, final, note = '', when = new Date()) {
  const tr = ws.fields[fieldId].trial;
  const record = { ...tr.record, final: !!final, note: note ? String(note).slice(0, 4000) : tr.record.note };
  return changeTrial(ws, fieldId, { record }, final ? logged('Marked final') : logged`Reopened${note ? `: ${note}` : ''}`, when, true);
}

/** Rename a trial: its layers are named after it. */
export function renameTrial(ws, fieldId, name) {
  const field = ws.fields[fieldId], n = name.trim() || field.name;
  const layers = field.layers.map((l, i) => ({ ...l, name: i === 0 ? n : l.name.replace(field.name, n) }));
  return { ...ws, fields: { ...ws.fields, [fieldId]: { ...field, name: n, layers } } };
}

// ---- plot data: labels, kinds of plot, places without a plot ------------------------------------------------

const dataOf = (trial) => ({ columns: [], ...(trial.data || {}), plots: { ...(trial.data?.plots || {}) } });

/**
 * Change what is known about some plots. patches: {[plot id]: {label?, category?, removed?}}; an
 * empty label takes the label away (the plot shows its number again). Not a version: the trial
 * does not move. Returns [workspace, shapes].
 */
export function setPlots(ws, fieldId, patches) {
  const field = ws.fields[fieldId];
  if (!isTrial(field)) throw new Error(tx('This field is not a trial.'));
  const data = dataOf(field.trial);
  for (const [id, patch] of Object.entries(patches)) {
    const next = { ...(data.plots[id] || {}), ...patch };
    if ('label' in patch) { const l = String(patch.label ?? '').trim(); if (l) next.label = l; else delete next.label; }
    if (!next.removed) delete next.removed;
    if (next.category === 'research') delete next.category;
    data.plots[id] = next;
  }
  return changeTrial(ws, fieldId, { data }, logged('Plot data changed'));
}

/**
 * Keep a measured value per plot as a column of the trial: values = {[plot id]: value}. Plots not
 * named lose their old value in that column. Returns [workspace, shapes].
 */
export function setPlotColumn(ws, fieldId, column, values) {
  const field = ws.fields[fieldId];
  if (!isTrial(field)) throw new Error(tx('This field is not a trial.'));
  const data = dataOf(field.trial);
  data.columns = [...new Set([...(data.columns || []), column])];
  for (const [id, d] of Object.entries(data.plots)) if (d.attrs && column in d.attrs) { const attrs = { ...d.attrs }; delete attrs[column]; data.plots[id] = { ...d, attrs }; }
  for (const [id, v] of Object.entries(values)) data.plots[id] = { ...(data.plots[id] || {}), attrs: { ...(data.plots[id]?.attrs || {}), [column]: v } };
  return changeTrial(ws, fieldId, { data }, logged`Column ${column} filled`);
}

/** The plots on the outer edge of the grid become `category` (border plots); the others are not touched. */
export function markOuter(ws, fieldId, category = 'border') {
  const { rows, cols } = ws.fields[fieldId].trial.design.pattern, patches = {};
  for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) if (r === 1 || c === 1 || r === rows || c === cols) patches[`r${r}c${c}`] = { category };
  return setPlots(ws, fieldId, patches);
}

/** Every plot gets the same kind, or (with `removed` false) every place has its plot again. */
export function setAllPlots(ws, fieldId, patch) {
  const { rows, cols } = ws.fields[fieldId].trial.design.pattern, patches = {};
  for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) patches[`r${r}c${c}`] = patch;
  return setPlots(ws, fieldId, patches);
}

/** Plots that are not wholly inside `outline` (a ring of [x, y] in the trial's zone): their ids. */
export function plotsOutside(plots, outline) {
  return plots.filter((f) => !f.removed && !f.coords.every((c) => pointInPolygon(c, outline))).map((f) => f.id);
}

/** Take out the plots that are not wholly inside the outline. Returns [workspace, shapes, how many]. */
export function cutOutside(ws, fieldId, plots, outline) {
  const ids = plotsOutside(plots, outline);
  if (!ids.length) return [ws, null, 0];
  const [next, shapes] = setPlots(ws, fieldId, Object.fromEntries(ids.map((id) => [id, { removed: true }])));
  return [next, shapes, ids.length];
}

/**
 * What to tell the user about a placed trial: label problems, plots outside the outline, overlap
 * with other trials, far from the zone's centre. Each: {kind, message}.
 * @param {number[][]|null} outline the field outline in the trial's zone
 */
export function trialProblems(ws, fieldId, outline = null) {
  const field = ws.fields[fieldId], build = (f) => trialFromRecord(f.trial.design, f.trial.record, { data: f.trial.data, lines: false });
  const t = build(field), others = [];
  for (const [id, f] of Object.entries(ws.fields)) {
    if (id === fieldId || !isTrial(f) || f.trial.record.zone !== field.trial.record.zone) continue;
    try { others.push({ name: f.name, trial: build(f) }); } catch { /* a trial that cannot be built is reported where it is opened */ }
  }
  const labels = labelProblems(t);
  return [...problemsOf(t, { outline, others }).map((p) => ({ kind: p.kind, message: p.numbers.length ? tx`${p.message} Plot${p.numbers.length === 1 ? '' : 's'} ${p.numbers.slice(0, 12).join(', ')}${p.numbers.length > 12 ? tx(' and more') : ''}.` : p.message })),
    ...labels.slice(0, 5).map((p) => ({ kind: 'label', message: p.message })), ...(labels.length > 5 ? [{ kind: 'label', message: tx`${labels.length - 5} more label problems.` }] : [])];
}

// ---- the bin --------------------------------------------------------------------------------------------

/** Move a trial to the bin: it leaves its season and the map, and keeps its history. */
export function binTrial(ws, fieldId, when = new Date()) {
  const field = ws.fields[fieldId], group = groupOfField(ws, fieldId);
  if (!isTrial(field)) return ws;
  const fields = { ...ws.fields };
  delete fields[fieldId];
  return { ...ws, fields, groups: ws.groups.map((g) => ({ ...g, fields: g.fields.filter((f) => f !== fieldId) })),
    bin: [...(ws.bin || []), { field, groupId: group?.id || null, groupName: group?.name || '', at: when.toISOString() }] };
}

/** Bring a trial back from the bin, into its old season when it still exists, else the first one. Returns [workspace, shapes] */
export function restoreTrial(ws, fieldId) {
  const entry = (ws.bin || []).find((b) => b.field.id === fieldId);
  if (!entry) return [ws, null];
  const group = ws.groups.find((g) => g.id === entry.groupId) || ws.groups[0];
  if (!group) throw new Error(tx('Create a season first; the trial goes into it.'));
  const { shapes } = trialLayers(entry.field.name, entry.field.trial, new Date(entry.field.trial.created));
  return [{ ...ws, bin: ws.bin.filter((b) => b !== entry), fields: { ...ws.fields, [fieldId]: entry.field },
    groups: ws.groups.map((g) => (g.id === group.id ? { ...g, fields: [...g.fields, fieldId] } : g)) }, shapes];
}

export const emptyBin = (ws) => ({ ...ws, bin: [] });

// ---- where a new trial goes -----------------------------------------------------------------------------

/**
 * A placement record that puts the middle of the trial on `center`, its rows at `bearing` (degrees clockwise from
 * north; 90, the default, is rows west to east).
 * @param {number} zone EPSG of the map's UTM zone
 */
export function recordAtCenter(design, zone, center, ground = true, bearing = 90) {
  const draft = makeRecord({ zone, position: center, angle: angleOfBearing(bearing), ground });
  const c = corners(trialFromRecord(design, draft, { lines: false }));
  const mid = [(c.bl[0] + c.tr[0]) / 2, (c.bl[1] + c.tr[1]) / 2];
  return { ...makeRecord({ zone, position: [c.bl[0] + center[0] - mid[0], c.bl[1] + center[1] - mid[1]], angle: angleOfBearing(bearing), ground }), bearing_udeg: draft.bearing_udeg };
}

/**
 * The bearings of the trials placed before, newest first, one entry per bearing (to 0.1°): [{bearing, name, fieldId}].
 * A new trial starts at the first; the position sheet offers them all. Only trials in `zone` count, as bearings are
 * grid bearings of a zone.
 */
export function pastBearings(ws, zone, except = null, most = 6) {
  const seen = new Set(), out = [];
  const list = Object.entries(ws.fields || {}).filter(([id, f]) => id !== except && f.trial?.record && f.trial.record.zone === zone)
    .map(([id, f]) => ({ id, f, at: f.trial.versions?.at(-1)?.at || f.trial.created || '' }))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  for (const { id, f } of list) {
    const bearing = Math.round(f.trial.record.bearing_udeg / 1e5) / 10, key = bearing % 360;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ bearing: key, name: f.name, fieldId: id });
    if (out.length >= most) break;
  }
  return out;
}

/** Shapes of every trial in a workspace, by field id (used when the app starts or a file is opened). */
export function allTrialShapes(ws) {
  const out = {}, failed = [];
  for (const [id, f] of Object.entries(ws.fields)) {
    if (!isTrial(f)) continue;
    try { if (validateRecord(f.trial.record).length) throw new Error(); out[id] = trialLayers(f.name, f.trial, new Date(f.trial.created)).shapes; } catch { failed.push(f.name); }
  }
  return { shapes: out, failed };
}

export { METHOD };
