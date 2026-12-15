import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../backup.js';

test('newerThan: a later time is newer, an unknown time never is', () => {
  assert.equal(B.newerThan('2026-12-15T10:00:00.000Z', '2026-12-14T10:00:00.000Z'), true);
  assert.equal(B.newerThan('2026-12-14T10:00:00.000Z', '2026-12-14T10:00:00.000Z'), false);
  assert.equal(B.newerThan('2026-12-13T10:00:00.000Z', '2026-12-14T10:00:00.000Z'), false);
  assert.equal(B.newerThan('2026-12-13T10:00:00.000Z', ''), true);
  assert.equal(B.newerThan('', '2026-12-14T10:00:00.000Z'), false);
  assert.equal(B.newerThan('nonsense', ''), false);
});

test('matchImages: pictures are paired by name and size', () => {
  const saved = [{ name: 'a.tif', size: 10, file: 'images/a.tif' }, { name: 'b.tif', size: 20, file: 'images/b.tif' }];
  const r = B.matchImages(saved, [{ name: 'A.TIF', size: 10 }, { name: 'b.tif', size: 21 }]);
  assert.equal(r.found.length, 1);
  assert.deepEqual(r.missing.map((m) => m.name), ['b.tif']);
});
