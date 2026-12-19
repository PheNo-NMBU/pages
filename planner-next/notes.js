// Notes on the map: a dated text at a place, such as a stone, a wet patch or damage. They are part of
// the workspace, so they go along in its file, the backup and a shared folder. Pure.

import { newId } from './model.js';

export const NOTE_MAX = 2000;

/** Today as YYYY-MM-DD in the browser's time zone. */
export function today(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const cleanDate = (d, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? String(d) : fallback);

/**
 * Add a note.
 * @param at [x, y] in the coordinate system `epsg`
 * @returns {[object, string]} the workspace and the new note's id
 */
export function addNote(ws, { at, epsg, text, date, groupId = '' }, id = newId('n')) {
  const t = String(text || '').trim().slice(0, NOTE_MAX);
  if (!t || !Array.isArray(at) || !at.every(Number.isFinite)) return [ws, null];
  const note = { id, at: [at[0], at[1]], epsg, text: t, date: cleanDate(date, today()), ...(groupId ? { groupId } : {}) };
  return [{ ...ws, notes: [...(ws.notes || []), note] }, id];
}

/** Change a note: {text?, date?, done?, groupId?, at?, epsg?}. An empty text leaves the text as it was. */
export function updateNote(ws, id, patch) {
  return { ...ws, notes: (ws.notes || []).map((n) => {
    if (n.id !== id) return n;
    const next = { ...n };
    if (patch.text !== undefined && String(patch.text).trim()) next.text = String(patch.text).trim().slice(0, NOTE_MAX);
    if (patch.date !== undefined) next.date = cleanDate(patch.date, n.date);
    if (patch.done !== undefined) { if (patch.done) next.done = true; else delete next.done; }
    if (patch.groupId !== undefined) { if (patch.groupId) next.groupId = patch.groupId; else delete next.groupId; }
    if (patch.at && patch.at.every(Number.isFinite)) { next.at = [patch.at[0], patch.at[1]]; if (patch.epsg) next.epsg = patch.epsg; }
    return next;
  }) };
}

export function removeNote(ws, id) {
  const rest = (ws.notes || []).filter((n) => n.id !== id);
  const { notes: _, ...bare } = ws;
  return rest.length ? { ...ws, notes: rest } : bare;
}

/** Notes newest first; open ones before those marked done. */
export function sortedNotes(notes) {
  return [...(notes || [])].sort((a, b) => (!!a.done - !!b.done) || b.date.localeCompare(a.date) || a.text.localeCompare(b.text));
}

/** The first line of a note, short enough for a label on the map. */
export function noteTitle(text, max = 40) {
  const first = String(text || '').split(/\r?\n/)[0].trim();
  return first.length > max ? `${first.slice(0, max - 1).trimEnd()}…` : first;
}

/** Notes as CSV rows: date, done, season, east/x, north/y, coordinate system, text. */
export function notesCsv(notes, seasonName = () => '') {
  const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return ['date,done,season,x,y,epsg,text', ...sortedNotes(notes).map((n) => [n.date, n.done ? 'yes' : '', seasonName(n.groupId), n.at[0], n.at[1], n.epsg, n.text].map(q).join(','))].join('\r\n') + '\r\n';
}
