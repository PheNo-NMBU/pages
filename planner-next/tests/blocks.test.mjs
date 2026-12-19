import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openTiff } from '../tiff.js';
import { createBlockReader } from '../blocks.js';
import { createReducer, levelScales, planLevels } from '../pyramid.js';
import { moved, sortedImages } from '../imagestore.js';

const FIX = new URL('./fixtures/', import.meta.url);
const W = 150, H = 110;

function open(name) {
  const bytes = readFileSync(new URL(name, FIX));
  const reads = [];
  const read = async (off, len) => { reads.push([off, len]); return new Uint8Array(bytes.buffer, bytes.byteOffset + off, len); };
  return openTiff(read, bytes.length).then((tiff) => ({ tiff, read, reads }));
}

function expected(x, y) {
  if (x < 10 && y < 10) return [255, 0, 0];
  if (x >= W - 10 && y >= H - 10) return [0, 0, 255];
  return [Math.floor(x * 255 / (W - 1)), Math.floor(y * 255 / (H - 1)), (x + y) % 256];
}

for (const name of ['strips-none.tif', 'tiles-deflate.tif', 'strips-lzw.tif', 'one-strip.tif', 'bigtiff-tiles.tif']) {
  test(`a rectangle of ${name} is the file's own pixels, unchanged`, async () => {
    const { tiff, read } = await open(name);
    const r = createBlockReader(tiff, read);
    for (const [x, y, w, h] of [[0, 0, W, H], [5, 3, 20, 20], [60, 60, 10, 10], [100, 90, 50, 20], [63, 0, 2, H]]) {
      const px = await r.window(x, y, w, h);
      assert.equal(px.length, w * h * 4);
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
        const o = (yy * w + xx) * 4;
        assert.deepEqual([...px.subarray(o, o + 4)], [...expected(x + xx, y + yy), 255], `${name} ${x + xx},${y + yy}`);
      }
    }
  });
}

test('a rectangle that reaches past the picture is transparent there', async () => {
  const { tiff, read } = await open('tiles-deflate.tif');
  const px = await createBlockReader(tiff, read).window(140, 100, 20, 20);
  assert.deepEqual([...px.subarray(0, 4)], [...expected(140, 100), 255]);
  assert.deepEqual([...px.subarray((9 * 20 + 9) * 4, (9 * 20 + 9) * 4 + 4)], [0, 0, 255, 255]);     // 149,109: the last pixel
  assert.deepEqual([...px.subarray((9 * 20 + 10) * 4, (9 * 20 + 10) * 4 + 4)], [0, 0, 0, 0]);       // x 150: outside
  assert.deepEqual([...px.subarray((10 * 20) * 4, (10 * 20) * 4 + 4)], [0, 0, 0, 0]);               // y 110: outside
  assert.equal((await createBlockReader(tiff, read).window(500, 500, 4, 4)).some((v) => v), false);
});

test('only the blocks under the rectangle are read, neighbours in one read, and none twice', async () => {
  const { tiff, read, reads } = await open('strips-none.tif');     // 7 strips of 16 rows, one after the other in the file
  const r = createBlockReader(tiff, read);
  reads.length = 0;
  await r.window(0, 20, 150, 20);       // rows 20-39: strips 1 and 2
  assert.equal(reads.length, 1, 'two neighbouring strips come in one read');
  assert.equal(reads[0][1], 2 * 150 * 16 * 3);
  assert.deepEqual([r.stats.decoded, r.stats.reads], [2, 1]);
  await r.window(10, 30, 50, 5);        // inside strips already decoded
  assert.equal(reads.length, 1);
  assert.equal(r.stats.decoded, 2);
  await r.window(0, 100, 10, 2);        // strip 6 only
  assert.equal(reads.length, 2);
  assert.equal(reads[1][1], 150 * 14 * 3);
});

test('decoded blocks are dropped beyond the limit and read again when needed', async () => {
  const { tiff, read } = await open('tiles-deflate.tif');          // 6 tiles of 64 x 64
  const r = createBlockReader(tiff, read, { budget: 2 * 64 * 64 * 4 });
  await r.window(0, 0, W, H);
  assert.ok(r.bytes() <= 2 * 64 * 64 * 4, `kept ${r.bytes()}`);
  const px = await r.window(0, 0, 4, 4);
  assert.deepEqual([...px.subarray(0, 4)], [255, 0, 0, 255]);
  assert.equal(r.stats.decoded, 7);
  r.clear();
  assert.equal(r.bytes(), 0);
});

test('two requests for the same block at once decode it once', async () => {
  const { tiff, read } = await open('tiles-deflate.tif');
  const r = createBlockReader(tiff, read);
  await Promise.all([r.window(0, 0, 10, 10), r.window(20, 20, 10, 10), r.window(5, 5, 3, 3)]);
  assert.equal(r.stats.decoded, 1);
});

test('the smaller copies inside a file are found and read', async () => {
  const { tiff, read } = await open('overviews.tif');
  assert.deepEqual(tiff.overviews.map((o) => [o.width, o.height]), [[75, 55], [38, 28]]);
  const px = await createBlockReader(tiff.overviews[0], read).window(0, 0, 75, 55);
  assert.deepEqual([...px.subarray((27 * 75 + 37) * 4, (27 * 75 + 37) * 4 + 4)], [...expected(74, 54), 255]);   // every second pixel of the picture
  const full = await createBlockReader(tiff, read).window(74, 54, 1, 1);
  assert.deepEqual([...full], [...expected(74, 54), 255]);
  assert.deepEqual((await open('tiles-deflate.tif')).tiff.overviews, []);
  const bytes = readFileSync(new URL('overviews.tif', FIX));
  const plain = await openTiff(async (o, l) => new Uint8Array(bytes.buffer, bytes.byteOffset + o, l), bytes.length, { overviews: false });
  assert.deepEqual(plain.overviews, []);
});

test('levels: from the file where it has them, made only below the smallest of those', () => {
  const none = planLevels({ width: 20000, height: 16000 });
  assert.deepEqual(none.map((L) => [L.from, L.n, L.w, L.h]).slice(0, 3), [['file', 0, 20000, 16000], ['store', 1, 10000, 8000], ['store', 2, 5000, 4000]]);
  assert.deepEqual([none.length, none.at(-1).w, none.at(-1).cols], [7, 313, 1]);
  const cog = planLevels({ width: 20000, height: 16000, overviews: [{ width: 10000, height: 8000 }, { width: 5000, height: 4000 }, { width: 2500, height: 2000 }, { width: 1250, height: 1000 }, { width: 625, height: 500 }, { width: 313, height: 250 }] });
  assert.equal(cog.filter((L) => L.from === 'store').length, 0, 'a file with all its overviews needs nothing made');
  assert.deepEqual(cog.map((L) => L.n), [0, 1, 2, 3, 4, 5, 6]);
  const some = planLevels({ width: 20000, height: 16000, overviews: [{ width: 10000, height: 8000 }, { width: 5000, height: 4000 }] });
  assert.deepEqual(some.map((L) => [L.from, L.n, L.w]), [['file', 0, 20000], ['file', 1, 10000], ['file', 2, 5000], ['store', 1, 2500], ['store', 2, 1250], ['store', 3, 625], ['store', 4, 313]]);
  assert.deepEqual(planLevels({ width: 150, height: 110 }).map((L) => L.from), ['file']);
});

test('the ground size of a pixel at every level', () => {
  const mk = (tiff) => ({ width: tiff.width, levels: planLevels(tiff) });
  assert.deepEqual(levelScales(mk({ width: 20000, height: 16000 })), [1, 2, 4, 8, 16, 32, 64]);
  assert.deepEqual(levelScales(mk({ width: 20001, height: 16000, overviews: [{ width: 10001, height: 8000 }, { width: 5001, height: 4000 }] })), [1, 2, 4, 8, 16, 32, 64]);
  assert.deepEqual(levelScales(mk({ width: 9000, height: 3000, overviews: [{ width: 3000, height: 1000 }] })), [1, 3, 6, 12, 24]);      // an overview of a third
  assert.deepEqual(levelScales({ width: 1300, levels: [{ w: 1300 }, { w: 650 }, { w: 325 }] }), [1, 2, 4]);                            // an older reduced copy
});

test('sorting by name puts numbers and dates in order; moving keeps the others in place', () => {
  const list = ['Field 10 2026-06-01.tif', 'field 2 2026-07-15.tif', 'Field 2 2026-06-01.tif', 'Akershus.tif'].map((name, i) => ({ name, added: `2026-0${i + 1}-01` }));
  assert.deepEqual(sortedImages(list, 'name').map((r) => r.name), ['Akershus.tif', 'Field 2 2026-06-01.tif', 'field 2 2026-07-15.tif', 'Field 10 2026-06-01.tif']);
  assert.deepEqual(sortedImages(list, 'name-desc').map((r) => r.name)[0], 'Field 10 2026-06-01.tif');
  assert.deepEqual(sortedImages(list, 'new').map((r) => r.added), ['2026-04-01', '2026-03-01', '2026-02-01', '2026-01-01']);
  assert.deepEqual(sortedImages(list, 'old').map((r) => r.added)[0], '2026-01-01');
  assert.equal(list[0].name, 'Field 10 2026-06-01.tif', 'the given list is not changed');
  assert.deepEqual(moved(['a', 'b', 'c', 'd'], 0, 2), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moved(['a', 'b', 'c', 'd'], 3, 0), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moved(['a', 'b', 'c', 'd'], 1, 9), ['a', 'c', 'd', 'b']);
  assert.deepEqual(moved(['a', 'b'], 1, 1), ['a', 'b']);
});

test('the reducer can leave out the full-size level: only the smaller ones are made', async () => {
  const w = 1300, h = 700, seen = [];
  const red = createReducer(w, h, (level, col, row) => { seen.push(`${level}/${col}/${row}`); }, 512, 1);
  for (let y0 = 0; y0 < h; y0 += 512) { const bh = Math.min(512, h - y0); await red.push(new Uint8ClampedArray(w * bh * 4).fill(200), bh); }
  assert.deepEqual(seen.sort(), ['1/0/0', '1/1/0', '2/0/0']);
});
