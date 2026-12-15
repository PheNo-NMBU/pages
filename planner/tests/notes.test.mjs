import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../notes.js';
import * as M from '../model.js';

test('notes: add, change, mark done, remove; they travel in the workspace file', () => {
  let ws = M.emptyWorkspace(), id;
  [ws, id] = N.addNote(ws, { at: [600100, 6615200], epsg: 25832, text: '  Stone under the surface\nBy plot 112  ', date: '2026-05-04' }, 'n1');
  assert.equal(id, 'n1');
  assert.deepEqual(ws.notes, [{ id: 'n1', at: [600100, 6615200], epsg: 25832, text: 'Stone under the surface\nBy plot 112', date: '2026-05-04' }]);
  assert.deepEqual(N.addNote(ws, { at: [1, 2], epsg: 25832, text: '   ' })[1], null, 'no empty notes');
  assert.deepEqual(N.addNote(ws, { at: [NaN, 2], epsg: 25832, text: 'x' })[1], null);
  [ws] = N.addNote(ws, { at: [1, 2], epsg: 25832, text: 'Wet patch', date: 'yesterday', groupId: 'g1' }, 'n2');
  assert.equal(ws.notes[1].date, N.today());
  ws = N.updateNote(ws, 'n1', { done: true, text: '', date: '2026-05-06' });
  assert.deepEqual([ws.notes[0].done, ws.notes[0].text.startsWith('Stone'), ws.notes[0].date], [true, true, '2026-05-06']);
  ws = N.updateNote(ws, 'n2', { groupId: '', at: [3, 4], epsg: 4326 });
  assert.deepEqual([ws.notes[1].groupId, ws.notes[1].at, ws.notes[1].epsg], [undefined, [3, 4], 4326]);
  assert.deepEqual(N.sortedNotes(ws.notes).map((n) => n.id), ['n2', 'n1'], 'open notes first');
  assert.equal(M.parseWorkspace(M.serializeWorkspace(ws, {})).workspace.notes.length, 2);
  ws = N.removeNote(N.removeNote(ws, 'n1'), 'n2');
  assert.equal('notes' in ws, false);
});

test('titles and CSV', () => {
  assert.equal(N.noteTitle('Short\nsecond line'), 'Short');
  assert.equal(N.noteTitle('A'.repeat(50), 10), 'AAAAAAAAA…');
  assert.equal(N.today(new Date(2026, 0, 5)), '2026-01-05');
  const csv = N.notesCsv([{ id: 'a', at: [1.5, 2], epsg: 25832, text: 'Says "hi", twice', date: '2026-01-01', groupId: 'g', done: true }], (g) => (g === 'g' ? 'Season 2026' : ''));
  assert.equal(csv, 'date,done,season,x,y,epsg,text\r\n2026-01-01,yes,Season 2026,1.5,2,25832,"Says ""hi"", twice"\r\n');
});
