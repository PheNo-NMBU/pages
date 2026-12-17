import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentPrint, fingerprint, sameFile } from '../imagestore.js';

const bytes = (n, seed) => new Uint8Array(n).map((_, i) => (i * 31 + seed) & 255);

test('a synced copy with a new date is the same picture; other content, size or name is not', async () => {
  const a = new File([bytes(5000, 1)], 'Field A.tif', { lastModified: 1_700_000_000_000 });
  const synced = new File([bytes(5000, 1)], 'Field A.tif', { lastModified: 1_760_000_000_000 });
  assert.notEqual(await fingerprint(a), await fingerprint(synced));
  assert.equal(await contentPrint(a), await contentPrint(synced));
  const rec = { name: a.name, size: a.size, print: await contentPrint(a) };
  assert.equal(await sameFile(rec, synced), true);
  assert.equal(await sameFile(rec, new File([bytes(5000, 2)], 'Field A.tif')), false, 'other content');
  assert.equal(await sameFile(rec, new File([bytes(4999, 1)], 'Field A.tif')), false, 'other size');
  assert.equal(await sameFile(rec, new File([bytes(5000, 1)], 'Field B.tif')), false, 'other name');
  assert.equal(await sameFile(rec, new File([bytes(5000, 1)], 'field a.TIF')), true, 'case of the name');
  assert.equal(await sameFile({ name: a.name, size: a.size }, synced), true, 'an older entry: name and size');
});
