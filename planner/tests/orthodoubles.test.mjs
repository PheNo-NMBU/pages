import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findDoubles, safeDoubles } from '../orthodoubles.js';

const picked = (name, extra = {}) => ({ id: `p-${name}`, name, size: 1000, status: 'locked', where: '', handle: {}, ...extra });
const synced = (name, extra = {}) => ({ id: `s-${name}`, name, size: 1000, status: 'ready', where: `planner-backup_20261216_1521/images/${name}`, ...extra });

test('a file picked by hand and read again from the backup folder: the folder entry stays', () => {
  const list = [picked('A.tif'), synced('A.tif'), synced('B.tif'), picked('C.tif', { status: 'missing' }), synced('C.tif', { size: 999 })];
  const d = findDoubles(list);
  assert.equal(d.length, 1, 'C differs in size, B is listed once');
  assert.equal(d[0].keep.id, 's-A.tif');
  assert.deepEqual(d[0].drop.map((r) => r.id), ['p-A.tif']);
  assert.equal(safeDoubles(d).length, 1);
});

test('the name is matched in any case; light previews are not doubles', () => {
  const list = [synced('A.tif'), picked('a.TIF'), { id: 'pv', name: 'A.tif', size: 1000, preview: true, status: 'ready' }];
  const d = findDoubles(list);
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].drop.map((r) => r.id), ['p-a.TIF']);
});

test('the entry that stays takes the season and the move by hand of the one that goes, if it has none', () => {
  const d = findDoubles([picked('A.tif', { season: '2026', shift: [1, 2] }), synced('A.tif', { season: '' })]);
  assert.deepEqual(d[0].carry, { season: '2026', shift: [1, 2] });
  assert.deepEqual(findDoubles([picked('A.tif', { season: '2026' }), synced('A.tif', { season: '2025' })])[0].carry, {});
});

test('without asking, only when the entry that stays is on the map and none that goes is', () => {
  const both = findDoubles([synced('A.tif', { id: 'x' }), synced('A.tif', { id: 'y', where: 'elsewhere/A.tif' })]);
  assert.equal(both.length, 1, 'still a double for the button');
  assert.equal(both[0].keep.id, 'x', 'the one in the images folder');
  assert.equal(safeDoubles(both).length, 0, 'both shown: left to the user');
  const neither = findDoubles([picked('A.tif'), picked('A.tif', { id: 'q', status: 'missing' })]);
  assert.equal(neither[0].keep.id, 'p-A.tif', 'asks beats must be chosen again');
  assert.equal(safeDoubles(neither).length, 0, 'none shown: left to the user');
  const light = findDoubles([picked('A.tif'), synced('A.tif', { light: true })]);
  assert.equal(safeDoubles(light).length, 0, 'a light version is not the full file');
  const kept = findDoubles([picked('A.tif'), { ...picked('A.tif'), id: 'k', status: 'missing', kept: true }]);
  assert.equal(kept[0].keep.id, 'k', 'an exact copy in the browser beats a file the browser asks about');
});
