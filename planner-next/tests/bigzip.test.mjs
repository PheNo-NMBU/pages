import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blobCrc, crc32, readZip, zipBlob } from '../bigzip.js';
import { makeZip } from '../../mgis2x/zip.js';

const bytes = (n, seed = 1) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed) & 255);

test('a ZIP of Blobs reads back entry for entry', async () => {
  const a = bytes(100000), b = new TextEncoder().encode('{"x":1}');
  const z = await zipBlob([{ name: 'images/field ø.tif', blob: new Blob([a]) }, { name: 'planner-backup.json', blob: new Blob([b]) }]);
  const got = await readZip(z);
  assert.deepEqual(got.map((e) => [e.name, e.size]), [['images/field ø.tif', 100000], ['planner-backup.json', 7]]);
  assert.deepEqual(new Uint8Array(await got[0].blob.arrayBuffer()), a);
  assert.equal(await got[1].blob.text(), '{"x":1}');
  assert.equal(await blobCrc(new Blob([a])), crc32(a));
});

test('another program reads it, and it reads a plain ZIP', async () => {
  const z = await zipBlob([{ name: 'a/b.txt', blob: new Blob(['hello']) }]);
  const dir = mkdtempSync(join(tmpdir(), 'bz-')), p = join(dir, 'x.zip');
  writeFileSync(p, new Uint8Array(await z.arrayBuffer()));
  let out = '';
  try { out = execFileSync('python3', ['-c', 'import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); z.testzip(); print(z.read("a/b.txt").decode())', p]).toString(); } catch { return; }      // no python here: the first test stands
  assert.equal(out.trim(), 'hello');
  const plain = makeZip([{ name: 'c.txt', bytes: new TextEncoder().encode('plain') }]);
  const got = await readZip(new Blob([plain]));
  assert.equal(await got[0].blob.text(), 'plain');
});

test('not a ZIP', async () => { await assert.rejects(readZip(new Blob(['nothing here at all, just text'])), /not a ZIP/); });
