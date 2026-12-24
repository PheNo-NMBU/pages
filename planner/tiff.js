// Read GeoTIFF and BigTIFF files piece by piece: header, tags, position, the smaller copies
// (overviews) a file may carry, and one block (strip or tile) at a time as RGBA. Nothing here loads the whole file.
// Supported: 8-bit grey, RGB and RGBA; no compression, LZW, Deflate, PackBits, JPEG.

import { tx } from '../mgis2x/i18n.js';

export class TiffError extends Error {}

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 };
const TAG = {
  subfile: 254, width: 256, height: 257, bits: 258, compression: 259, photometric: 262, stripOffsets: 273, samples: 277,
  rowsPerStrip: 278, stripCounts: 279, planar: 284, predictor: 317, tileWidth: 322, tileHeight: 323,
  tileOffsets: 324, tileCounts: 325, extraSamples: 338, sampleFormat: 339, jpegTables: 347,
  pixelScale: 33550, tiepoint: 33922, transformation: 34264, geoKeys: 34735, nodata: 42113,
};
const COMPRESSION_NAMES = { 1: 'none', 5: 'LZW', 7: 'JPEG', 8: 'Deflate', 32946: 'Deflate', 32773: 'PackBits' };
const UNSUPPORTED = { 6: tx('old-style JPEG'), 34712: 'JPEG 2000', 34887: 'LERC', 50000: 'ZSTD', 50001: 'WebP', 34925: 'LZMA' };
/** A decoded block may not need more memory than this (one strip holding a whole large image cannot be read in parts). */
export const MAX_BLOCK_BYTES = 1024 * 1024 * 1024;

function readValue(view, off, type, little) {
  switch (type) {
    case 1: case 7: return view.getUint8(off);
    case 6: return view.getInt8(off);
    case 3: return view.getUint16(off, little);
    case 8: return view.getInt16(off, little);
    case 4: case 13: return view.getUint32(off, little);
    case 9: return view.getInt32(off, little);
    case 11: return view.getFloat32(off, little);
    case 12: return view.getFloat64(off, little);
    case 16: case 18: return Number(view.getBigUint64(off, little));
    case 17: return Number(view.getBigInt64(off, little));
    case 5: return view.getUint32(off, little) / view.getUint32(off + 4, little);
    case 10: return view.getInt32(off, little) / view.getInt32(off + 4, little);
    default: return 0;
  }
}

/**
 * Open a TIFF through a reader.
 * @param {(offset: number, length: number) => Promise<Uint8Array>} read
 * @param {number} fileSize
 * @param {{decodeJpeg?: (bytes: Uint8Array, w: number, h: number) => Promise<Uint8ClampedArray>}} [opts]
 */
export async function openTiff(read, fileSize, opts = {}) {
  if (fileSize < 16) throw new TiffError(tx('This is not a TIFF image.'));
  const head = await read(0, 16);
  const order = String.fromCharCode(head[0], head[1]);
  if (order !== 'II' && order !== 'MM') throw new TiffError(tx('This is not a TIFF image.'));
  const little = order === 'II';
  const hv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const magic = hv.getUint16(2, little);
  if (magic !== 42 && magic !== 43) throw new TiffError(tx('This is not a TIFF image.'));
  const big = magic === 43;
  const ifdOffset = big ? Number(hv.getBigUint64(8, little)) : hv.getUint32(4, little);
  if (ifdOffset <= 0 || ifdOffset >= fileSize) throw new TiffError(tx('The image file is damaged (its directory lies outside the file).'));

  const entrySize = big ? 20 : 12, valueSize = big ? 8 : 4, nextSize = big ? 8 : 4;
  const wanted = new Set(Object.values(TAG));

  /** Read one directory: the wanted tags and where the next directory starts (0 = none). */
  async function readDirectory(at) {
    const countBytes = await read(at, big ? 8 : 2);
    const cv = new DataView(countBytes.buffer, countBytes.byteOffset, countBytes.byteLength);
    const count = big ? Number(cv.getBigUint64(0, little)) : cv.getUint16(0, little);
    if (count < 1 || count > 4096) throw new TiffError(tx('The image file is damaged (bad directory).'));
    const start = at + (big ? 8 : 2), wantLen = count * entrySize + nextSize;
    const dir = await read(start, Math.min(wantLen, fileSize - start));
    const dv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    let next = 0;
    if (dir.byteLength >= wantLen) next = big ? Number(dv.getBigUint64(count * entrySize, little)) : dv.getUint32(count * entrySize, little);
    const tags = new Map();
    for (let i = 0; i < count; i++) {
      const o = i * entrySize;
      const tag = dv.getUint16(o, little), type = dv.getUint16(o + 2, little);
      const n = big ? Number(dv.getBigUint64(o + 4, little)) : dv.getUint32(o + 4, little);
      const size = (TYPE_SIZE[type] || 0) * n;
      if (!size) continue;
      const inline = size <= valueSize;
      const where = inline ? o + (big ? 12 : 8) : (big ? Number(dv.getBigUint64(o + 12, little)) : dv.getUint32(o + 8, little));
      tags.set(tag, { type, n, size, inline, at: where });
    }
    const values = new Map();
    for (const [tag, t] of tags) {
      if (!wanted.has(tag)) continue;
      let view, base;
      if (t.inline) { view = dv; base = t.at; }
      else {
        if (t.at + t.size > fileSize) throw new TiffError(tx('The image file is damaged or cut short.'));
        const b = await read(t.at, t.size);
        view = new DataView(b.buffer, b.byteOffset, b.byteLength); base = 0;
      }
      if (t.type === 2) {
        let s = '';
        for (let k = 0; k < t.n; k++) { const c = view.getUint8(base + k); if (c) s += String.fromCharCode(c); }
        values.set(tag, s);
      } else if (tag === TAG.jpegTables) {
        values.set(tag, new Uint8Array(view.buffer, view.byteOffset + base, t.n).slice());
      } else {
        const arr = new Array(t.n), step = TYPE_SIZE[t.type];
        for (let k = 0; k < t.n; k++) arr[k] = readValue(view, base + k * step, t.type, little);
        values.set(tag, arr);
      }
    }
    return { values, next: next > 0 && next < fileSize ? next : 0 };
  }

  /** One picture of the file (the full image, or a smaller copy of it) from the tags of its directory. */
  function makeImage(values) {
    const one = (tag, fallback) => (values.has(tag) ? values.get(tag)[0] : fallback);
    const width = one(TAG.width), height = one(TAG.height);
    if (!width || !height) throw new TiffError(tx('The image file has no size.'));
    const spp = one(TAG.samples, 1), bitsAll = values.get(TAG.bits) || [1];
    const compression = one(TAG.compression, 1), photometric = one(TAG.photometric, spp >= 3 ? 2 : 1);
    if (UNSUPPORTED[compression]) throw new TiffError(tx`This image is packed with ${UNSUPPORTED[compression]}, which cannot be read here. Export it as a GeoTIFF with LZW, Deflate or JPEG.`);
    if (!COMPRESSION_NAMES[compression]) throw new TiffError(tx`This image uses a packing method (${compression}) that cannot be read here.`);
    if (bitsAll.some((b) => b !== 8)) throw new TiffError(tx`This is a ${bitsAll[0]}-bit image. Export an 8-bit RGB orthomosaic.`);
    if (one(TAG.sampleFormat, 1) !== 1) throw new TiffError(tx('This image holds measured values, not colours. Export an 8-bit RGB orthomosaic.'));
    if (photometric === 3) throw new TiffError(tx('This image uses a colour table. Export an RGB orthomosaic.'));
    if (photometric === 5) throw new TiffError(tx('This image is in print colours (CMYK). Export an RGB orthomosaic.'));
    if (spp === 2) throw new TiffError(tx('This image has two bands. Export an RGB orthomosaic.'));
    if (spp > 1 && one(TAG.planar, 1) !== 1) throw new TiffError(tx('This image stores each band separately. Export it with the bands together (pixel interleaved).'));

    const tiled = values.has(TAG.tileOffsets);
    const blockW = tiled ? one(TAG.tileWidth) : width;
    const blockH = tiled ? one(TAG.tileHeight) : Math.min(one(TAG.rowsPerStrip, height), height);
    const offsets = values.get(tiled ? TAG.tileOffsets : TAG.stripOffsets);
    const counts = values.get(tiled ? TAG.tileCounts : TAG.stripCounts);
    if (!offsets || !counts || !blockW || !blockH) throw new TiffError(tx('The image file is damaged (no image data listed).'));
    const across = Math.ceil(width / blockW), down = Math.ceil(height / blockH);
    if (offsets.length < across * down) throw new TiffError(tx('The image file is damaged (image data missing).'));
    if (blockW * blockH * Math.max(spp, 4) > MAX_BLOCK_BYTES) {
      throw new TiffError(tx('This image is stored as one piece and is too large to read in parts. Export it tiled (most programs call this "tiled" or "cloud optimised").'));
    }

    const extra = values.get(TAG.extraSamples) || [];
    const hasAlpha = spp === 4 && (extra.length === 0 || extra[0] === 1 || extra[0] === 2 || extra[0] === 0);
    const nodataText = values.get(TAG.nodata);
    const nodata = !hasAlpha && nodataText !== undefined && nodataText.trim() !== '' && Number.isFinite(Number(nodataText)) ? Number(nodataText) : null;
    const predictor = one(TAG.predictor, 1);
    if (predictor !== 1 && predictor !== 2) throw new TiffError(tx('This image uses a number format for measured values. Export an 8-bit RGB orthomosaic.'));
    const jpegTables = values.get(TAG.jpegTables) || null;

    const info = {
      width, height, samples: spp, compression: COMPRESSION_NAMES[compression], tiled, blockW, blockH, across, down,
      hasAlpha, nodata, bigTiff: big, subfile: one(TAG.subfile, 0),
      notes: spp > 4 ? [tx`${spp} bands: the first three are shown as red, green and blue`] : [],
      /** x, y, width and height (in pixels) that block i really covers */
      blockRect(i) {
        const bx = i % across, by = Math.floor(i / across);
        const x = bx * blockW, y = by * blockH;
        return { x, y, w: Math.min(blockW, width - x), h: Math.min(blockH, height - y), fullW: blockW, fullH: tiled ? blockH : Math.min(blockH, height - y) };
      },
      /** Where block i lies in the file; length 0 = an empty block that is not stored. */
      blockRange: (i) => ({ offset: offsets[i], length: counts[i] }),
      /**
       * Decode block i to RGBA. `raw` may hand over the block's bytes when they were read already.
       * @returns {Promise<{data: Uint8ClampedArray, w: number, h: number}>} w, h = stored block size
       */
      async decodeBlock(i, raw = null) {
        const r = info.blockRect(i), w = r.fullW, h = r.fullH;
        const n = counts[i], off = offsets[i];
        if (!n) return { data: new Uint8ClampedArray(w * h * 4), w, h };  // sparse file: empty block
        if (off + n > fileSize) throw new TiffError(tx('The image file is cut short: part of the picture is missing.'));
        if (!raw) raw = await read(off, n);
        if (compression === 7) {
          if (!opts.decodeJpeg) throw new TiffError(tx('JPEG-packed images cannot be read in this browser.'));
          const rgba = await opts.decodeJpeg(joinJpeg(jpegTables, raw, photometric === 2 && spp === 3), w, h);
          if (nodata !== null) applyNodata(rgba, nodata);
          return { data: rgba, w, h };
        }
        const need = w * h * spp;
        let px;
        if (compression === 1) px = raw.length >= need ? raw : pad(raw, need);
        else if (compression === 5) px = lzwDecode(raw, need);
        else if (compression === 32773) px = packBitsDecode(raw, need);
        else px = pad(await inflate(raw), need);
        if (predictor === 2) { if (px === raw) px = raw.slice(); undoPredictor(px, w, h, spp); }
        return { data: toRgba(px, w * h, spp, hasAlpha, photometric, nodata), w, h };
      },
    };
    return info;
  }

  // first directory = the full-resolution image
  const first = await readDirectory(ifdOffset);
  const info = makeImage(first.values);
  info.geo = readGeo(first.values);
  // later directories: smaller copies of the same picture ("overviews"), when the program that wrote the
  // file added them. Masks and pictures in a form that cannot be shown are passed over.
  info.overviews = [];
  if (opts.overviews !== false) {
    let next = first.next;
    for (let n = 0; next && n < 40; n++) {
      let d;
      try { d = await readDirectory(next); } catch { break; }
      next = d.next;
      try {
        const img = makeImage(d.values);
        if ((img.subfile & 1) && !(img.subfile & 4) && img.samples === info.samples && img.width < info.width && img.height < info.height) info.overviews.push(img);
      } catch { /* not a picture that can be shown: left out */ }
    }
    info.overviews.sort((a, b) => b.width - a.width);
    info.overviews = info.overviews.filter((o, i, all) => i === 0 || o.width < all[i - 1].width);
  }
  return info;
}

function pad(bytes, need) {
  if (bytes.length >= need) return bytes;
  const out = new Uint8Array(need);
  out.set(bytes);
  return out;
}

function readGeo(values) {
  const geo = { originX: null, originY: null, resX: null, resY: null, epsg: null, problem: '' };
  const keys = values.get(TAG.geoKeys);
  let pixelIsPoint = false;
  if (keys && keys.length >= 4) {
    let projected = null, geographic = null;
    for (let i = 4; i + 3 < keys.length; i += 4) {
      const [id, loc, , val] = keys.slice(i, i + 4);
      if (loc !== 0) continue;
      if (id === 3072) projected = val;
      else if (id === 2048) geographic = val;
      else if (id === 1025) pixelIsPoint = val === 2;
    }
    const code = projected ?? geographic;
    if (code && code !== 32767) geo.epsg = code;
  }
  const scale = values.get(TAG.pixelScale), tie = values.get(TAG.tiepoint), m = values.get(TAG.transformation);
  if (scale && tie && tie.length >= 6 && scale[0] > 0 && scale[1] > 0) {
    geo.resX = scale[0]; geo.resY = scale[1];
    geo.originX = tie[3] - tie[0] * scale[0];
    geo.originY = tie[4] + tie[1] * scale[1];
  } else if (m && m.length >= 8) {
    if (Math.abs(m[1]) > 1e-12 || Math.abs(m[4]) > 1e-12) { geo.problem = tx('The image is stored turned (rotated). Export it north up.'); return geo; }
    geo.resX = m[0]; geo.resY = -m[5]; geo.originX = m[3]; geo.originY = m[7];
    if (!(geo.resX > 0 && geo.resY > 0)) { geo.resX = geo.resY = geo.originX = geo.originY = null; geo.problem = tx('The image is stored mirrored. Export it north up.'); return geo; }
  } else {
    geo.problem = tx('The image file does not say where on the ground it lies.');
    return geo;
  }
  if (pixelIsPoint) { geo.originX -= geo.resX / 2; geo.originY += geo.resY / 2; }
  return geo;
}

// ---- decoders -----------------------------------------------------------------------

/** TIFF flavour of LZW: codes most significant bit first, 9 to 12 bits, width grows one code early. */
export function lzwDecode(src, expected) {
  const out = new Uint8Array(expected);
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), first = new Uint8Array(4096), len = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) { suffix[i] = i; first[i] = i; len[i] = 1; }
  let next = 258, bits = 9, old = -1, op = 0, acc = 0, nacc = 0, ip = 0;
  const n = src.length;
  for (;;) {
    while (nacc < bits) {
      if (ip >= n) return out;
      acc = ((acc << 8) | src[ip++]) >>> 0;
      nacc += 8;
    }
    const code = (acc >>> (nacc - bits)) & ((1 << bits) - 1);
    nacc -= bits;
    acc &= (1 << nacc) - 1;
    if (code === 257) break;
    if (code === 256) { next = 258; bits = 9; old = -1; continue; }
    if (old === -1) {
      if (code > 255) throw new TiffError(tx('The image data is damaged (LZW).'));
      if (op < expected) out[op] = code;
      op++; old = code;
      continue;
    }
    let l;
    if (code < next) {
      l = len[code];
      prefix[next] = old; suffix[next] = first[code]; first[next] = first[old]; len[next] = len[old] + 1;
    } else if (code === next) {
      prefix[next] = old; suffix[next] = first[old]; first[next] = first[old]; len[next] = len[old] + 1;
      l = len[code];
    } else throw new TiffError(tx('The image data is damaged (LZW).'));
    if (op + l <= expected) {
      let c = code;
      for (let k = op + l - 1; k >= op; k--) { out[k] = suffix[c]; c = prefix[c]; }
    } else {  // more data than the block holds: keep what fits
      let c = code;
      for (let k = op + l - 1; k >= op; k--) { if (k < expected) out[k] = suffix[c]; c = prefix[c]; }
    }
    op += l;
    if (next < 4095) next++;
    if (next + 1 >= (1 << bits) && bits < 12) bits++;
    old = code;
    if (op >= expected) break;
  }
  return out;
}

export function packBitsDecode(src, expected) {
  const out = new Uint8Array(expected);
  let ip = 0, op = 0;
  while (ip < src.length && op < expected) {
    const b = src[ip++];
    if (b < 128) { const n = Math.min(b + 1, expected - op); out.set(src.subarray(ip, ip + n), op); ip += b + 1; op += n; }
    else if (b > 128) { const n = Math.min(257 - b, expected - op); out.fill(src[ip++], op, op + n); op += n; }
  }
  return out;
}

async function inflate(bytes) {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    throw new TiffError(tx('The image data is damaged (Deflate).'));
  }
}

/** Horizontal differencing: each sample was stored as the difference from the one before it in the row. */
function undoPredictor(px, w, h, spp) {
  const row = w * spp;
  for (let y = 0; y < h; y++) {
    const start = y * row;
    for (let i = start + spp, end = start + row; i < end; i++) px[i] = (px[i] + px[i - spp]) & 255;
  }
}

function toRgba(px, pixels, spp, hasAlpha, photometric, nodata) {
  const out = new Uint8ClampedArray(pixels * 4);
  if (spp === 1) {
    const invert = photometric === 0;
    for (let i = 0, o = 0; i < pixels; i++, o += 4) {
      const v = invert ? 255 - px[i] : px[i];
      out[o] = out[o + 1] = out[o + 2] = v;
      out[o + 3] = nodata !== null && px[i] === nodata ? 0 : 255;
    }
  } else if (hasAlpha) {
    out.set(px.subarray(0, pixels * 4));
  } else {
    for (let i = 0, o = 0; i < pixels * spp; i += spp, o += 4) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      out[o] = r; out[o + 1] = g; out[o + 2] = b;
      out[o + 3] = nodata !== null && r === nodata && g === nodata && b === nodata ? 0 : 255;
    }
  }
  return out;
}

function applyNodata(rgba, nodata) {
  // lossy packing smears the empty border a little, so allow a small distance from the no-data colour
  for (let o = 0; o < rgba.length; o += 4) {
    if (Math.abs(rgba[o] - nodata) < 4 && Math.abs(rgba[o + 1] - nodata) < 4 && Math.abs(rgba[o + 2] - nodata) < 4) rgba[o + 3] = 0;
  }
}

/**
 * Make a complete JPEG from the shared tables and one block's data. When the bands are stored
 * as red, green, blue (not as brightness and colour), an "Adobe" marker says so to the decoder.
 */
export function joinJpeg(tables, data, storedAsRgb) {
  const adobe = storedAsRgb ? Uint8Array.from([0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 0]) : new Uint8Array(0);
  const t = tables && tables.length > 4 ? tables.subarray(2, tables.length - 2) : new Uint8Array(0);
  const out = new Uint8Array(2 + adobe.length + t.length + data.length - 2);
  out[0] = 0xff; out[1] = 0xd8;
  out.set(adobe, 2);
  out.set(t, 2 + adobe.length);
  out.set(data.subarray(2), 2 + adobe.length + t.length);
  return out;
}
