import test from 'node:test';
import assert from 'node:assert/strict';
import * as O from '../orthonames.js';
import { parseBackup, serializeBackup } from '../backup.js';
import { emptyWorkspace } from '../model.js';

test('date, location and drone are read from the name', () => {
  assert.deepEqual(O.parseOrthoName('20260703 Lindmark M3M rgb 15m.tif'), { date: '2026-07-03', year: '2026', location: 'Lindmark', drone: 'M3M', rest: 'rgb 15m' });
  assert.deepEqual(O.parseOrthoName('20250612_Granholt_P4RTK.tiff'), { date: '2025-06-12', year: '2025', location: 'Granholt', drone: 'P4RTK', rest: '' });
  assert.deepEqual(O.parseOrthoName('2025-06-12-Granholt-P4.tif'), { date: '2025-06-12', year: '2025', location: 'Granholt', drone: 'P4', rest: '' });
  assert.equal(O.parseOrthoName('20260703.tif').location, '');
  for (const bad of ['Detail 2026-07-01.tif', '20261340 x y.tif', '12345678 a b.tif', 'ortho.tif', '']) assert.equal(O.parseOrthoName(bad), null, bad);
  assert.equal(O.nameFacts('20260703 Lindmark M3M rgb.tif'), '3 Jul 2026 · Lindmark · M3M');
  assert.equal(O.nameFacts('ortho.tif'), '');
});

const imgs = [{ id: 'a', name: '20250612 Granholt P4.tif' }, { id: 'b', name: '20260703 Lindmark M3M.tif' }, { id: 'c', name: '20260520 lindmark P4.tif' }, { id: 'd', name: 'old map.tif' }, { id: 'e', name: 'scan.tif', season: 2025 }, { id: 'f', name: '20260601 Granholt M3M.tif' }];

test('pictures are grouped by season, location or drone', () => {
  const s = O.groupImages(imgs, 'season');
  assert.deepEqual(s.map((g) => [g.label, g.items.map((r) => r.id)]), [['2026', ['b', 'f', 'c']], ['2025', ['a', 'e']], ['No date in the name', ['d']]]);
  const l = O.groupImages(imgs, 'location');
  assert.deepEqual(l.map((g) => [g.label, g.items.map((r) => r.id)]), [['Granholt', ['f', 'a']], ['Lindmark', ['b', 'c']], ['No location in the name', ['d', 'e']]]);
  assert.deepEqual(O.groupImages(imgs, 'drone').map((g) => g.label), ['M3M', 'P4', 'No drone in the name']);
  assert.equal(O.seasonOf(imgs[4]), '2025'); assert.equal(O.seasonOf(imgs[3]), '-');
});

test('the newest of each location, and the order by date', () => {
  assert.deepEqual([...O.newestPerLocation(imgs)].sort(), ['b', 'f']);
  assert.deepEqual([...O.newestPerLocation(imgs.filter((r) => O.seasonOf(r) === '2025'))], ['a']);
  assert.deepEqual(O.sortedByDate(imgs).map((r) => r.id), ['b', 'f', 'c', 'a', 'd', 'e']);
});

test('a season set by hand travels in a backup', () => {
  const back = parseBackup(serializeBackup(emptyWorkspace(), {}, [{ id: 'e', name: 'scan.tif', size: 5, season: '2025' }, { id: 'd', name: 'old.tif', size: 6 }]));
  assert.equal(back.images[0].season, '2025'); assert.equal('season' in back.images[1], false);
});
