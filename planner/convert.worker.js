// Background worker: read a user's GeoTIFF piece by piece and write a tile pyramid into the
// browser's private storage. The user's file is only read. Messages in: {type: 'convert', id, file}
// and {type: 'cancel'}. Messages out: info, progress, done, error, cancelled.

import { TiffError, openTiff } from './tiff.js';
import { TILE, createReducer, tileCount } from './pyramid.js';

export const STORE_DIR = 'planner-images';
const QUALITY = 0.9, ENCODERS = 4;
let cancelled = false;

self.onmessage = (e) => {
  if (e.data.type === 'cancel') cancelled = true;
  else if (e.data.type === 'convert') {
    cancelled = false;
    convert(e.data).catch((ex) => self.postMessage({ type: 'error', id: e.data.id,
      message: ex instanceof TiffError ? ex.message : `Could not convert the image: ${ex.message || ex}`, known: ex instanceof TiffError }));
  }
};

async function decodeJpeg(bytes, w, h) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const cv = new OffscreenCanvas(w, h), ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, w, h).data;
}

async function convert({ id, file }) {
  const t0 = performance.now();
  const read = async (off, len) => new Uint8Array(await file.slice(off, off + len).arrayBuffer());
  const tiff = await openTiff(read, file.size, { decodeJpeg });
  const { width, height } = tiff;
  self.postMessage({ type: 'info', id, width, height, geo: tiff.geo, compression: tiff.compression, tiled: tiff.tiled, notes: tiff.notes });

  const root = await navigator.storage.getDirectory();
  const store = await root.getDirectoryHandle(STORE_DIR, { create: true });
  try { await store.removeEntry(id, { recursive: true }); } catch { /* nothing left from an earlier try */ }
  const dir = await store.getDirectoryHandle(id, { create: true });

  const handles = [], positions = [], indexes = [];
  let written = 0, tilesDone = 0;
  const pool = Array.from({ length: ENCODERS }, () => {
    const cv = new OffscreenCanvas(TILE, TILE);
    return { cv, ctx: cv.getContext('2d'), busy: null };
  });
  const closeAll = () => { for (const h of handles) { try { h.close(); } catch { /* already closed */ } } };

  try {
    const reducer = createReducer(width, height, async (level, col, row, rgba) => {
      // wait for a free encoder, then encode without blocking the reading of the next rows
      let slot = pool.find((p) => !p.busy);
      if (!slot) { await Promise.race(pool.map((p) => p.busy)); slot = pool.find((p) => !p.busy); }
      slot.ctx.putImageData(new ImageData(rgba, TILE, TILE), 0, 0);
      slot.busy = slot.cv.convertToBlob({ type: 'image/webp', quality: QUALITY }).then(async (blob) => {
        const buf = new Uint8Array(await blob.arrayBuffer());
        const at = positions[level];
        positions[level] += buf.length;
        handles[level].write(buf, { at });
        const k = (row * reducer.levels[level].cols + col) * 2;
        indexes[level][k] = at; indexes[level][k + 1] = buf.length;
        written += buf.length; tilesDone++;
        slot.busy = null;
      });
    });
    const total = tileCount(reducer.levels);
    for (const L of reducer.levels) {
      const fh = await dir.getFileHandle(`L${L.level}.bin`, { create: true });
      handles.push(await fh.createSyncAccessHandle());
      positions.push(0);
      indexes.push(new Array(L.cols * L.rows * 2).fill(0));
    }

    // go down the image one band of tile-height rows at a time
    const cache = new Map();   // decoded source blocks that reach into later bands
    const bands = Math.ceil(height / TILE);
    for (let b = 0; b < bands; b++) {
      if (cancelled) throw new Cancelled();
      const y0 = b * TILE, bh = Math.min(TILE, height - y0);
      const band = new Uint8ClampedArray(width * bh * 4);
      const firstRow = Math.floor(y0 / tiff.blockH), lastRow = Math.floor((y0 + bh - 1) / tiff.blockH);
      for (let br = firstRow; br <= lastRow; br++) {
        for (let bc = 0; bc < tiff.across; bc++) {
          const i = br * tiff.across + bc;
          let blk = cache.get(i);
          if (!blk) { blk = await tiff.decodeBlock(i); cache.set(i, blk); }
          const r = tiff.blockRect(i);
          const from = Math.max(y0, r.y), to = Math.min(y0 + bh, r.y + r.h);
          for (let y = from; y < to; y++) {
            const s = (y - r.y) * blk.w * 4;
            band.set(blk.data.subarray(s, s + r.w * 4), ((y - y0) * width + r.x) * 4);
          }
        }
        if ((br + 1) * tiff.blockH <= y0 + bh) for (let bc = 0; bc < tiff.across; bc++) cache.delete(br * tiff.across + bc);
      }
      await reducer.push(band, bh);
      self.postMessage({ type: 'progress', id, done: (b + 1) / bands, tiles: tilesDone, total, bytes: written });
    }
    await Promise.all(pool.map((p) => p.busy));
    for (const h of handles) h.flush();
    closeAll();
    const meta = {
      v: 1, width, height, tile: TILE, bytes: written,
      levels: reducer.levels.map((L, i) => ({ w: L.w, h: L.h, cols: L.cols, rows: L.rows, index: indexes[i] })),
    };
    const mh = await (await dir.getFileHandle('meta.json', { create: true })).createSyncAccessHandle();
    mh.write(new TextEncoder().encode(JSON.stringify(meta)), { at: 0 });
    mh.flush(); mh.close();
    self.postMessage({ type: 'done', id, width, height, geo: tiff.geo, bytes: written, tiles: tilesDone, levels: reducer.levels.length,
      ms: Math.round(performance.now() - t0), notes: tiff.notes });
  } catch (ex) {
    await Promise.allSettled(pool.map((p) => p.busy));
    closeAll();
    try { await store.removeEntry(id, { recursive: true }); } catch { /* nothing written yet */ }
    if (ex instanceof Cancelled) { self.postMessage({ type: 'cancelled', id }); return; }
    throw ex;
  }
}

class Cancelled extends Error {}
