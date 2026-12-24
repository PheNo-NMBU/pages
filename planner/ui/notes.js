// Notes on the map: add one at a tapped place, read and change it by tapping its pin, and a list of all.
// The rules are in ../notes.js.

import { tx } from '../../mgis2x/i18n.js';
import { download, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { transformer } from '../crs.js';
import * as N from '../notes.js';

/** @param app {{S, setWs, mapview, toast, ask, confirmSheet, tools, latestSeasonId}} */
export function setupNotes(app) {
  const { S, setWs, mapview, toast, ask, tools } = app;
  const seasons = () => S().ws.groups.filter((g) => !g.permanent);
  const seasonName = (id) => S().ws.groups.find((g) => g.id === id)?.name || '';

  function form(note, onSave, title) {
    const text = h('textarea', { class: 'textfield', id: 'note-text', rows: '4', maxlength: String(N.NOTE_MAX), 'aria-label': tx('The note'), placeholder: tx('For example: stone under the surface by plot 112') }, note?.text || '');
    const date = h('input', { class: 'textfield', type: 'date', id: 'note-date', value: note?.date || N.today(), 'aria-label': tx('Date') });
    const season = h('select', { class: 'textfield', id: 'note-season', 'aria-label': tx('Season') }, h('option', { value: '' }, tx('No season')),
      seasons().map((g) => h('option', { value: g.id, selected: g.id === (note?.groupId || '') }, g.name)));
    const note2 = h('p', { class: 'muted', id: 'note-problem' });
    const save = () => {
      if (!text.value.trim()) { note2.textContent = tx('Write something first.'); return; }
      sheet.close();
      onSave({ text: text.value, date: date.value, groupId: season.value });
    };
    const sheet = openSheet({ title, body: [text,
      h('div', { class: 'grid2' }, h('label', { class: 'field' }, h('span', { class: 'lab' }, tx('Date')), date), h('label', { class: 'field' }, h('span', { class: 'lab' }, tx('Season')), season)), note2],
    foot: h('button', { class: 'btn primary', id: 'note-save', onclick: save }, tx('Save the note')) });
    setTimeout(() => text.focus(), 50);
    return sheet;
  }

  /** Tap a place, then write the note. */
  function addHere() {
    const zone = S().ws.zone;
    if (!zone) { toast(tx('Add a layer or a picture first: the map takes its coordinate system from it.'), 'warn'); return; }
    tools.begin('note');
    tools.show(tx('New note: tap the place it is about.'), [tools.snapButton()]);
    mapview.startShape({ kind: 'points', onCancel: tools.gaveUp, onDone: (pts) => {
      tools.done();
      const at = pts[0];
      mapview.setMarks([{ kind: 'point', coords: at, color: '#d97706' }]);
      const latest = seasons().find((g) => g.id === app.latestSeasonId?.());
      const sheet = form({ groupId: latest?.id || '' }, (v) => {
        const [ws, id] = N.addNote(S().ws, { at, epsg: S().ws.zone, ...v });
        if (id) { setWs(ws); toast(tx('Note saved. Tap its pin to read or change it.')); }
      }, tx('New note'));
      const close = sheet.close; sheet.close = () => { mapview.setMarks([]); close(); };
    } });
  }

  /** A note's own sheet: read, change, done, move, delete. */
  function noteSheet(id) {
    const n = (S().ws.notes || []).find((x) => x.id === id);
    if (!n) return;
    const act = (key) => async () => {
      sheet.close();
      if (key === 'edit') form(n, (v) => setWs(N.updateNote(S().ws, id, v)), tx('Change the note'));
      else if (key === 'done') setWs(N.updateNote(S().ws, id, { done: !n.done }));
      else if (key === 'move') {
        tools.begin('note-move');
        tools.show(tx('Tap the new place of the note.'), [tools.snapButton()]);
        mapview.startShape({ kind: 'points', onCancel: tools.gaveUp, onDone: (pts) => { tools.done(); setWs(N.updateNote(S().ws, id, { at: pts[0], epsg: S().ws.zone })); toast(tx('The note was moved.')); } });
      } else if (key === 'delete') {
        if (await app.confirmSheet(tx('Delete this note?'), N.noteTitle(n.text, 80), tx('Delete'))) setWs(N.removeNote(S().ws, id));
      }
    };
    const sheet = openSheet({ title: N.noteTitle(n.text) || tx('Note'), body: [
      h('p', { class: 'muted', id: 'note-meta' }, `${n.date}${n.groupId ? ` · ${seasonName(n.groupId)}` : ''}${n.done ? tx(' · done') : ''}`),
      h('p', { id: 'note-body', style: 'white-space: pre-wrap' }, n.text),
      h('div', { class: 'fs-tools' },
        h('button', { class: 'btn small', id: 'note-edit', onclick: act('edit') }, tx('Change…')),
        h('button', { class: 'btn small', id: 'note-done', onclick: act('done') }, n.done ? tx('Not done') : tx('Mark done')),
        h('button', { class: 'btn small', id: 'note-move', onclick: act('move') }, tx('Move…')),
        h('button', { class: 'btn small danger', id: 'note-delete', onclick: act('delete') }, tx('Delete…')))] });
  }

  /** Every note, newest first; tap one to go there. */
  function list() {
    const notes = N.sortedNotes(S().ws.notes), ws = S().ws;
    const go = (n) => { const tf = transformer(n.epsg, ws.zone || n.epsg); if (!tf) return; sheet.close(); mapview.goTo(tf(n.at.slice())); setTimeout(() => noteSheet(n.id), 300); };
    const sheet = openSheet({ title: tx`Notes (${notes.length})`, body: [
      notes.length ? h('div', { id: 'notes-list' }, notes.map((n) => h('button', { class: 'choice', 'data-id': n.id, onclick: () => go(n) },
        h('span', {}, h('div', {}, `${n.done ? '✓ ' : ''}${N.noteTitle(n.text, 70)}`), h('div', { class: 'sub' }, `${n.date}${n.groupId ? ` · ${seasonName(n.groupId)}` : ''}`)))))
        : h('p', {}, tx('No notes yet. The clipboard button, "Add a note here", then tap a place.')),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', id: 'notes-toggle', onclick: () => { setWs({ ...S().ws, notesOff: !S().ws.notesOff }); sheet.close(); } }, ws.notesOff ? tx('Show notes on the map') : tx('Hide notes on the map')),
        notes.length ? h('button', { class: 'btn small', id: 'notes-csv', onclick: () => app.download(new Blob(['﻿', N.notesCsv(notes, seasonName)], { type: 'text/csv' }), 'notes.csv') }, tx('Save as CSV')) : null)] });
  }

  const menuItems = () => [{ head: tx('Notes') }, { key: 'note-add', label: tx('Add a note here…'), sub: tx('Tap a place and write what is there') },
    { key: 'notes', label: tx`Notes${S().ws.notes?.length ? ` (${S().ws.notes.length})` : ''}…`, sub: tx('All notes, newest first; show or hide them; save as CSV') }];
  const run = (key) => { if (key === 'note-add') addHere(); else if (key === 'notes') list(); };

  return { addHere, noteSheet, list, menuItems, run };
}
