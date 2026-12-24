import test from 'node:test';
import assert from 'node:assert/strict';
import { namedChange, addToLog, describeChange, groupLog, linesAbout, logCsv, SAME_WITHIN_MS } from '../history.js';

const base = () => ({ groups: [{ id: 'g1', name: 'Season 2026', fields: ['a'] }], fields: { a: { id: 'a', name: 'Oats', visible: true, layers: [{ count: 4 }] } }, notes: [] });

test('looks are not changes', () => {
  const a = base(), b = { ...a, fields: { a: { ...a.fields.a, visible: false, style: { color: '#fff' } } } };
  assert.deepEqual(describeChange(a, b), []);
});

test('names, moves, locks, shapes and removals are written down', () => {
  const a = base();
  const b = { ...a, groups: [{ ...a.groups[0], name: 'S 26', protected: true, fields: [] }, { id: 'g2', name: 'Old', fields: ['a'] }], fields: { a: { ...a.fields.a, name: 'Oats 2', layers: [{ count: 5 }] } } };
  const lines = describeChange(a, b);
  assert.ok(lines.includes('Renamed "Season 2026" to "S 26"'));
  assert.ok(lines.includes('Locked "S 26" against changes'));
  assert.ok(lines.includes('Made the season "Old"'));
  assert.ok(lines.includes('Renamed "Oats" to "Oats 2"'));
  assert.ok(lines.includes('Moved "Oats 2" from "Season 2026" to "Old"'));
  const c = { ...a, fields: { a: { ...a.fields.a, layers: [{ count: 9 }] } } };
  assert.deepEqual(describeChange(a, c), ['Changed "Oats"']);
  const d = { ...a, groups: [{ ...a.groups[0], fields: [] }], fields: {} };
  assert.deepEqual(describeChange(a, d), ['Removed "Oats"']);
});

test('the log keeps who and when, and one line for a quick repeat', () => {
  const t0 = new Date('2026-12-16T10:00:00Z');
  let ws = addToLog(base(), ['Changed "Oats"'], 'Kari', t0);
  ws = addToLog(ws, ['Changed "Oats"'], 'Kari', new Date(t0.getTime() + 1000));
  assert.equal(ws.log.length, 1);
  ws = addToLog(ws, ['Changed "Oats"'], 'Per', new Date(t0.getTime() + 2000));
  ws = addToLog(ws, ['Changed "Oats"'], 'Per', new Date(t0.getTime() + 2000 + SAME_WITHIN_MS + 1));
  assert.equal(ws.log.length, 3);
  assert.equal(addToLog(base(), ['x'], '').log[0].by, 'Someone');
  assert.equal(linesAbout(ws, 'Oats')[0].by, 'Per');
  assert.match(logCsv(ws), /^when,who,what\n2026-12-16 10:00,Kari,"Changed ""Oats"""/);
});

test('contentChanged: a colour or value counts, showing and hiding does not', async () => {
  const { contentChanged } = await import('../history.js');
  const ws = { background: 'topo', log: [], groups: [{ id: 'g', name: 'A', visible: true, types: { plots: true }, style: { color: '#111' }, fields: ['f'] }], fields: { f: { id: 'f', name: 'F', visible: true, layers: [] } } };
  assert.equal(contentChanged(ws, { ...ws, background: 'satellite', log: [{ what: 'x' }] }), false);
  assert.equal(contentChanged(ws, { ...ws, groups: [{ ...ws.groups[0], visible: false, types: { plots: false } }] }), false);
  assert.equal(contentChanged(ws, { ...ws, fields: { f: { ...ws.fields.f, visible: false, off: [1] } } }), false);
  assert.equal(contentChanged(ws, { ...ws, groups: [{ ...ws.groups[0], style: { color: '#222' } }] }), true);
  assert.equal(contentChanged(ws, { ...ws, fields: { f: { ...ws.fields.f, category: 'x' } } }), true);
});

test('touchesMaster: a copy may add, show and hide, not change the master', async () => {
  const { touchesMaster } = await import('../history.js');
  const ws = { groups: [{ id: 'g', name: 'S', visible: true, fields: ['f'] }], fields: { f: { id: 'f', name: 'F', visible: true } } };
  const m = { fields: new Set(['f']), groups: new Set(['g']) };
  assert.equal(touchesMaster(ws, { ...ws, groups: [{ ...ws.groups[0], fields: ['f', 'n'] }], fields: { ...ws.fields, n: { id: 'n', name: 'N' } } }, m), '');
  assert.equal(touchesMaster(ws, { ...ws, fields: { f: { ...ws.fields.f, visible: false } } }, m), '');
  assert.equal(touchesMaster(ws, { ...ws, fields: { f: { ...ws.fields.f, name: 'G' } } }, m), 'F');
  assert.equal(touchesMaster(ws, { ...ws, groups: [{ ...ws.groups[0], fields: [] }], fields: {} }, m), 'F');
  assert.equal(touchesMaster(ws, { ...ws, groups: [{ ...ws.groups[0], name: 'T' }] }, m), 'S');
});

test('copyAgainstMaster: new, changed, same and older', async () => {
  const { copyAgainstMaster } = await import('../history.js');
  const master = { workspace: { log: [{ at: '2026-12-01T00:00:00Z', what: 'Added "B"' }, { at: '2026-12-05T00:00:00Z', what: 'Changed "C"' }], groups: [{ id: 'g', name: 'S', fields: ['a', 'b', 'c'] }], fields: { a: { id: 'a', name: 'A' }, b: { id: 'b', name: 'B' }, c: { id: 'c', name: 'C' } } }, shapes: { a: [1], b: [1], c: [1] } };
  const copy = { workspace: { log: [{ at: '2026-12-01T00:00:00Z', what: 'Added "B"' }], groups: [{ id: 'g', name: 'S', fields: ['a', 'b', 'c', 'n'] }], fields: { a: { id: 'a', name: 'A', visible: false }, b: { id: 'b', name: 'B' }, c: { id: 'c', name: 'C' }, n: { id: 'n', name: 'N' } } }, shapes: { a: [1], b: [2], c: [2], n: [1] } };
  const r = copyAgainstMaster(copy, master);
  assert.deepEqual([r.a.state, r.b.state, r.c.state, r.n.state], ['same', 'changed', 'older', 'new']);
});

test('copyAgainstMaster: a copy from a phone names its master, and a layer changed on both sides clashes', async () => {
  const { copyAgainstMaster } = await import('../history.js');
  const f = (n) => ({ id: n.toLowerCase(), name: n });
  const ws = (log) => ({ log, groups: [{ id: 'g', name: 'S', fields: ['a', 'b', 'c'] }], fields: { a: f('A'), b: f('B'), c: f('C') } });
  const master = { workspace: ws([{ at: '2026-12-10T00:00:00Z', what: 'Changed "A"' }, { at: '2026-12-10T00:00:00Z', what: 'Changed "C"' }]), shapes: { a: [2], b: [1], c: [3] } };
  const copy = { basedOn: '2026-12-05T00:00:00Z', workspace: ws([{ at: '2026-12-08T00:00:00Z', what: 'Changed "A"' }, { at: '2026-12-08T00:00:00Z', what: 'Changed "B"' }]), shapes: { a: [9], b: [9], c: [1] } };
  const r = copyAgainstMaster(copy, master);
  assert.deepEqual([r.a.state, r.b.state, r.c.state], ['both', 'changed', 'older']);
  // the same copy without the master it came from falls back to the logs alone
  const { basedOn, ...plain } = copy;
  assert.equal(copyAgainstMaster(plain, master).a.state, 'older');
});

test('history: one bulk action reads as one line that holds the others', () => {
  const at = '2026-12-18T13:33:00.000Z', later = '2026-12-18T13:40:00.000Z';
  const log = [
    { at: later, by: 'WS', what: 'Renamed "A" to "B"' },
    ...['38_BOUNDARY', '23_BOUNDARY', '14_BOUNDARY', '1_BOUNDARY'].map((n) => ({ at, by: 'WS', what: `Gave "${n}" another category` })),
    { at, by: 'Kari', what: 'Gave "X" another category' },
    { at, by: 'WS', what: 'Made the season "2027"' },
  ];
  const g = groupLog(log);
  assert.equal(g.length, 4);
  assert.equal(g[1].what, 'Gave "38_BOUNDARY", "23_BOUNDARY" and 2 more another category');
  assert.equal(g[1].items.length, 4);
  assert.equal(g[0].what, 'Renamed "A" to "B"');
  assert.equal(g[2].by, 'Kari', 'another person is another line');
  assert.equal(groupLog(log.slice(1, 3))[0].what, 'Gave "38_BOUNDARY" and "23_BOUNDARY" another category');
});

test('a change that was named takes the place of the plain "Changed" line', () => {
  assert.deepEqual(namedChange(['Changed "A"', 'Added "B" to "S"'], 'Moved 2 areas from "A" to "B"'), ['Moved 2 areas from "A" to "B"', 'Added "B" to "S"']);
  assert.deepEqual(namedChange([], 'Moved area 1 of "A" by 2.00 m'), ['Moved area 1 of "A" by 2.00 m'], 'a move alone does not show in the workspace');
  assert.deepEqual(namedChange(['Changed "A"'], ''), ['Changed "A"']);
});
