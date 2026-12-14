// Any rectangle of a picture in a TIFF, as RGBA, read straight from the file: only the blocks
// (strips or tiles) the rectangle touches are read and decoded. Decoded blocks are kept for a
// while, up to a limit, so that neighbouring rectangles do not decode them again.

import { TILE, halve } from './pyramid.js';

const GAP = 64 * 1024;             // blocks this close together in the file are fetched in one read
const RUN_MAX = 48 * 1024 * 1024;  // one read is at most this long

/**
 * @param {object} img a picture from openTiff (the full image or one of its overviews)
 * @param {(offset: number, length: number) => Promise<Uint8Array>} read
 * @param {{budget?: number}} [opts] budget: bytes of decoded blocks to keep
 */
export function createBlockReader(img, read, opts = {}) {
  let budget = opts.budget ?? 128 * 1024 * 1024;
  const kept = new Map();      // block number -> {data, w, h}; oldest first
  const pending = new Map();   // block number -> promise, while it is being read
  let bytes = 0;
  const stats = { decoded: 0, reads: 0, reused: 0 };

  function keep(i, blk) {
    kept.set(i, blk);
    bytes += blk.data.length;
    for (const [k, b] of kept) {
      if (bytes <= budget || kept.size <= 1) break;
      if (k === i) continue;
      kept.delete(k);
      bytes -= b.data.length;
    }
  }

  /** Decoded blocks for the given numbers; missing ones are fetched with as few reads as possible. */
  async function blocks(list) {
    const need = [];
    for (const i of list) {
      const have = kept.get(i);
      if (have) { kept.delete(i); kept.set(i, have); stats.reused++; }   // used now: move to the young end
      else if (!pending.has(i)) need.push(i);
    }
    if (need.length) {
      const ranges = need.map((i) => ({ i, ...img.blockRange(i) })).sort((a, b) => a.offset - b.offset);
      const start = (items) => {
        const from = items[0].offset, to = items.at(-1).offset + items.at(-1).length;
        const data = items.length > 1 ? (stats.reads++, read(from, to - from)) : null;
        for (const it of items) {
          const p = (async () => {
            let raw = null;
            if (data) { const all = await data; raw = all.subarray(it.offset - from, it.offset - from + it.length); }
            else if (it.length) stats.reads++;
            const blk = await img.decodeBlock(it.i, raw);
            stats.decoded++;
            return blk;
          })();
          pending.set(it.i, p);
          p.then((blk) => { pending.delete(it.i); keep(it.i, blk); }, () => pending.delete(it.i));
        }
      };
      let run = [];
      for (const r of ranges) {
        if (!r.length) { start([r]); continue; }     // an empty block: nothing to read
        const last = run.at(-1);
        if (last && (r.offset - (last.offset + last.length) > GAP || r.offset < last.offset + last.length || r.offset + r.length - run[0].offset > RUN_MAX)) { start(run); run = []; }
        run.push(r);
      }
      if (run.length) start(run);
    }
    return Promise.all(list.map((i) => kept.get(i) || pending.get(i)));
  }

  return {
    stats,
    /** Let the kept blocks take up to this many bytes. */
    setBudget(n) { budget = n; },
    /**
     * RGBA of the rectangle x, y, w, h (pixels of this picture). Parts outside the picture stay transparent.
     * @returns {Promise<Uint8ClampedArray>} w * h * 4 bytes
     */
    async window(x, y, w, h) {
      const out = new Uint8ClampedArray(w * h * 4);
      const x1 = Math.min(x + w, img.width), y1 = Math.min(y + h, img.height), x0 = Math.max(0, x), y0 = Math.max(0, y);
      if (x1 <= x0 || y1 <= y0) return out;
      const list = [];
      for (let br = Math.floor(y0 / img.blockH); br <= Math.floor((y1 - 1) / img.blockH); br++) {
        for (let bc = Math.floor(x0 / img.blockW); bc <= Math.floor((x1 - 1) / img.blockW); bc++) list.push(br * img.across + bc);
      }
      const got = await blocks(list);
      list.forEach((i, k) => {
        const blk = got[k], r = img.blockRect(i);
        const fx = Math.max(x0, r.x), tx = Math.min(x1, r.x + r.w), fy = Math.max(y0, r.y), ty = Math.min(y1, r.y + r.h);
        if (tx <= fx) return;
        for (let yy = fy; yy < ty; yy++) {
          const s = ((yy - r.y) * blk.w + (fx - r.x)) * 4;
          out.set(blk.data.subarray(s, s + (tx - fx) * 4), ((yy - y) * w + (fx - x)) * 4);
        }
      });
      return out;
    },
    /** Bytes of decoded blocks kept now. */
    bytes: () => bytes,
    clear() { kept.clear(); bytes = 0; },
  };
}

/** Decode one JPEG to RGBA with the browser's own decoder (for use in a worker). */
export async function decodeJpeg(bytes, w, h) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, w, h).data;
}

/** A reader for openTiff over a file or blob. */
export const fileReader = (file) => async (off, len) => new Uint8Array(await file.slice(off, off + len).arrayBuffer());

/**
 * Rows y .. y+h of a picture across its whole width, at half size (h is at most two tiles).
 * Halved one tile-high piece at a time, so the full-size rows are never all in memory together.
 * @returns {Promise<Uint8ClampedArray>} ceil(width / 2) wide
 */
export async function halfBand(reader, width, y, h) {
  const w2 = Math.ceil(width / 2), parts = [];
  let rows = 0;
  for (let at = y; at < y + h; at += TILE) {
    const hh = Math.min(TILE, y + h - at);
    parts.push(halve(await reader.window(0, at, width, hh), width, hh));
    rows += Math.ceil(hh / 2);
  }
  if (parts.length === 1) return parts[0];
  const out = new Uint8ClampedArray(w2 * rows * 4);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
