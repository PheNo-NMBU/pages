import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TiffError, joinJpeg, lzwDecode, openTiff, packBitsDecode } from '../tiff.js';
import { createReducer, halve, pyramidLevels, tileCount } from '../pyramid.js';

const FIX = new URL('./fixtures/', import.meta.url);
const W = 150, H = 110;

function open(name, opts) {
  const bytes = readFileSync(new URL(name, FIX));
  const reads = [];
  const read = async (off, len) => { reads.push(len); return new Uint8Array(bytes.buffer, bytes.byteOffset + off, len); };
  return openTiff(read, bytes.length, opts).then((t) => Object.assign(t, { reads, fileSize: bytes.length }));
}

function expected(x, y) {
  if (x < 10 && y < 10) return [255, 0, 0];
  if (x >= W - 10 && y >= H - 10) return [0, 0, 255];
  return [Math.floor(x * 255 / (W - 1)), Math.floor(y * 255 / (H - 1)), (x + y) % 256];
}

/** Decode every block and put the picture together. */
async function whole(t) {
  const out = new Uint8ClampedArray(t.width * t.height * 4);
  for (let i = 0; i < t.across * t.down; i++) {
    const r = t.blockRect(i), b = await t.decodeBlock(i);
    for (let y = 0; y < r.h; y++) out.set(b.data.subarray(y * b.w * 4, (y * b.w + r.w) * 4), ((r.y + y) * t.width + r.x) * 4);
  }
  return out;
}

function assertPicture(rgba, alpha = () => 255) {
  for (const [x, y] of [[0, 0], [9, 9], [10, 10], [75, 55], [149, 0], [0, 109], [149, 109], [64, 64], [63, 63], [130, 100], [20, 50]]) {
    const o = (y * W + x) * 4;
    assert.deepEqual([...rgba.subarray(o, o + 4)], [...expected(x, y), alpha(x, y)], `pixel ${x},${y}`);
  }
}

for (const name of ['strips-none.tif', 'tiles-deflate.tif', 'tiles-deflate-predictor.tif', 'bigtiff-tiles.tif', 'big-endian.tif', 'strips-lzw.tif', 'strips-packbits.tif', 'one-strip.tif']) {
  test(`reads ${name} pixel for pixel`, async () => {
    const t = await open(name);
    assert.deepEqual([t.width, t.height], [W, H]);
    assertPicture(await whole(t));
  });
}

test('layout, packing and position are reported', async () => {
  const t = await open('tiles-deflate.tif');
  assert.deepEqual([t.tiled, t.blockW, t.blockH, t.across, t.down, t.compression, t.bigTiff], [true, 64, 64, 3, 2, 'Deflate', false]);
  assert.deepEqual(t.geo, { originX: 600000, originY: 6615110, resX: 0.5, resY: 0.5, epsg: 25832, problem: '' });
  assert.deepEqual(t.blockRect(5), { x: 128, y: 64, w: 22, h: 46, fullW: 64, fullH: 64 });
  const s = await open('strips-none.tif');
  assert.deepEqual([s.tiled, s.blockW, s.blockH, s.across, s.down], [false, 150, 16, 1, 7]);
  assert.deepEqual(s.blockRect(6), { x: 0, y: 96, w: 150, h: 14, fullW: 150, fullH: 14 });
  assert.equal((await open('bigtiff-tiles.tif')).bigTiff, true);
});

test('only the asked block is read from the file', async () => {
  const t = await open('strips-none.tif');
  const before = t.reads.reduce((a, b) => a + b, 0);
  assert.ok(before < 2000, `opening read ${before} bytes`);
  await t.decodeBlock(3);
  assert.equal(t.reads.at(-1), 150 * 16 * 3);
});

test('LZW with a full code table (noise) matches the source', async () => {
  const t = await open('noise-lzw.tif');
  const npy = readFileSync(new URL('noise.npy', FIX));
  const data = npy.subarray(10 + npy.readUInt16LE(8));
  const rgba = await whole(t);
  for (let i = 0, o = 0; i < W * H * 3; i += 3, o += 4) {
    if (rgba[o] !== data[i] || rgba[o + 1] !== data[i + 1] || rgba[o + 2] !== data[i + 2]) assert.fail(`pixel ${i / 3} differs`);
  }
});

test('transparency: an alpha band, a no-data colour, grey', async () => {
  assertPicture(await whole(await open('rgba-tiles.tif')), (x) => (x < 20 ? 0 : 255));
  const nd = await whole(await open('nodata.tif'));
  assert.equal(nd[(50 * W + 50) * 4 + 3], 0);
  assert.equal(nd[(50 * W + 70) * 4 + 3], 255);
  const g = await open('grey.tif');
  const px = await whole(g);
  const o = (55 * W + 75) * 4;
  assert.deepEqual([...px.subarray(o, o + 4)], [128, 128, 128, 255]);
});

test('JPEG blocks are handed to the given decoder as a complete JPEG', async () => {
  let seen = null;
  const t = await open('strips-jpeg.tif', { decodeJpeg: async (bytes, w, h) => { seen = { bytes, w, h }; return new Uint8ClampedArray(w * h * 4); } });
  assert.equal(t.compression, 'JPEG');
  await t.decodeBlock(0);
  assert.deepEqual([seen.bytes[0], seen.bytes[1]], [0xff, 0xd8]);
  assert.deepEqual([seen.bytes.at(-2), seen.bytes.at(-1)], [0xff, 0xd9]);
  assert.equal(seen.w, 150);
  const soi = seen.bytes.reduce((n, b, i) => n + (b === 0xff && seen.bytes[i + 1] === 0xd8 ? 1 : 0), 0);
  assert.equal(soi, 1, 'one start marker after joining tables and data');
  await assert.rejects(async () => (await open('strips-jpeg.tif')).decodeBlock(0), /JPEG/);
  const j = joinJpeg(Uint8Array.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]), Uint8Array.from([0xff, 0xd8, 9, 0xff, 0xd9]), true);
  assert.deepEqual([...j.subarray(0, 4)], [0xff, 0xd8, 0xff, 0xee]);
  assert.deepEqual([...j.subarray(-5)], [1, 2, 9, 0xff, 0xd9]);
});

test('files that cannot be shown say why', async () => {
  await assert.rejects(open('sixteen-bit.tif'), (e) => e instanceof TiffError && /16-bit image/.test(e.message));
  const enc = new TextEncoder();
  await assert.rejects(openTiff(async (o, l) => enc.encode('this is not an image file at all').subarray(o, o + l), 32), /not a TIFF/);
  const cut = readFileSync(new URL('strips-none.tif', FIX)).subarray(0, 20000);
  const t = await openTiff(async (o, l) => new Uint8Array(cut.buffer, cut.byteOffset + o, Math.min(l, cut.length - o)), cut.length);
  await t.decodeBlock(0);
  await assert.rejects(t.decodeBlock(6), /cut short/);
});

test('missing position or coordinate system is reported, not guessed', async () => {
  const a = await open('no-crs.tif');
  assert.equal(a.geo.epsg, null);
  assert.equal(a.geo.originX, 600000);
  const b = await open('no-position.tif');
  assert.match(b.geo.problem, /does not say where/);
});

test('decoders on their own', () => {
  assert.deepEqual([...packBitsDecode(Uint8Array.from([2, 1, 2, 3, 254, 7]), 6)], [1, 2, 3, 7, 7, 7]);
  // 9-bit codes: clear(256), 65, 66, 258 ("AB"), end(257)
  const bits = [256, 65, 66, 258, 257].map((c) => c.toString(2).padStart(9, '0')).join('').padEnd(48, '0');
  const bytes = Uint8Array.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  assert.deepEqual([...lzwDecode(bytes, 4)], [65, 66, 65, 66]);
});

test('pyramid levels end in one tile', () => {
  assert.deepEqual(pyramidLevels(60000, 40000).map((l) => [l.w, l.h, l.cols, l.rows]).at(-1), [469, 313, 1, 1]);
  assert.equal(pyramidLevels(60000, 40000).length, 8);
  assert.deepEqual(pyramidLevels(512, 512), [{ level: 0, w: 512, h: 512, cols: 1, rows: 1 }]);
  assert.deepEqual(pyramidLevels(513, 100).map((l) => [l.w, l.h]), [[513, 100], [257, 50]]);
  assert.deepEqual(pyramidLevels(60000, 40000).slice(0, 2).map((l) => [l.cols, l.rows]), [[118, 79], [59, 40]]);
  assert.equal(tileCount(pyramidLevels(1300, 700)), 6 + 2 + 1);
});

test('halving weights colours by opacity', () => {
  const src = Uint8ClampedArray.from([200, 0, 0, 255, 0, 0, 0, 0, 100, 0, 0, 255, 0, 0, 0, 0]);  // 2x2: two red, two clear
  assert.deepEqual([...halve(src, 2, 2)], [150, 0, 0, 128]);
  assert.deepEqual([...halve(Uint8ClampedArray.from([10, 20, 30, 255, 30, 40, 50, 255, 50, 60, 70, 255]), 3, 1)], [20, 30, 40, 255, 50, 60, 70, 255]);
});

test('reducer: every level gets its tiles, sizes and averages are right', async () => {
  const w = 1300, h = 700, T = 512;
  const tiles = new Map();
  const red = createReducer(w, h, (level, col, row, rgba) => { tiles.set(`${level}/${col}/${row}`, rgba.slice()); }, T);
  // left half white, right half black, fully opaque; bottom 100 rows transparent
  for (let y0 = 0; y0 < h; y0 += T) {
    const bh = Math.min(T, h - y0), band = new Uint8ClampedArray(w * bh * 4);
    for (let y = 0; y < bh; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4, v = x < 650 ? 255 : 0;
      band[o] = band[o + 1] = band[o + 2] = v;
      band[o + 3] = y0 + y < 600 ? 255 : 0;
    }
    await red.push(band, bh);
  }
  assert.deepEqual(red.levels.map((l) => [l.w, l.h, l.cols, l.rows]), [[1300, 700, 3, 2], [650, 350, 2, 1], [325, 175, 1, 1]]);
  assert.equal(tiles.size, 6 + 2 + 1);
  const px = (key, x, y) => [...tiles.get(key).subarray((y * T + x) * 4, (y * T + x) * 4 + 4)];
  assert.deepEqual(px('0/0/0', 0, 0), [255, 255, 255, 255]);
  assert.deepEqual(px('0/1/0', 200, 10), [0, 0, 0, 255]);       // x = 712
  assert.deepEqual(px('0/2/1', 275, 10), [0, 0, 0, 255]);       // last column, x = 1299, y = 522
  assert.deepEqual(px('0/2/1', 276, 10), [0, 0, 0, 0]);         // past the image: transparent padding
  assert.equal(px('0/0/1', 0, 100)[3], 0);                      // y = 612: transparent source
  assert.deepEqual(px('1/0/0', 324, 0), [255, 255, 255, 255]);
  assert.deepEqual(px('1/0/0', 325, 0), [0, 0, 0, 255]);
  assert.deepEqual(px('1/0/0', 0, 299), [255, 255, 255, 255]);  // y 598-599
  assert.deepEqual(px('1/0/0', 0, 300), [0, 0, 0, 0]);
  assert.deepEqual(px('2/0/0', 162, 0), [128, 128, 128, 255]);  // the pixel that straddles white and black
  assert.deepEqual(px('2/0/0', 0, 149), [255, 255, 255, 255]);
  assert.deepEqual(px('2/0/0', 0, 150), [0, 0, 0, 0]);
});
