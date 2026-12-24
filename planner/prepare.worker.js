// Background worker: what an image needs once before it can be shown. The full-size picture is
// always read from the user's own file, so nothing is made for it. Made here, and kept in the
// browser's private storage:
//  - the small levels for looking from far away, when the file does not carry them (overviews);
//  - on request, an exact copy of the file, byte for byte, for browsers that cannot find a file again.
// The user's file is only read. Messages in: {type: 'prepare', id, file, helpers, memory}, {type: 'copy', id, file},
// {type: 'bare', id, file}, {type: 'cancel'}. Messages out: info, progress, done, error, cancelled.
// 'bare' makes nothing: it writes what the map needs to show the picture straight from the file at once, with only the
// levels the file carries (meta.pending says how many are still to be made). 'prepare' later adds the small levels.

import { tx } from '../mgis2x/i18n.js';
import { TiffError, openTiff } from './tiff.js';
import { createBlockReader, decodeJpeg, fileReader, halfBand } from './blocks.js';
import { TILE, createReducer, planLevels, tileCount } from './pyramid.js';

export const STORE_DIR = 'planner-images';
const QUALITY = 0.9, ENCODERS = 4, COPY_CHUNK = 8 * 1024 * 1024;
let cancelled = false;

class Cancelled extends Error {}

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'cancel') { cancelled = true; return; }
  if (m.type !== 'prepare' && m.type !== 'copy' && m.type !== 'bare') return;
  cancelled = false;
  (m.type === 'prepare' ? prepare(m) : m.type === 'bare' ? bare(m) : copy(m)).catch((ex) => {
    if (ex instanceof Cancelled) self.postMessage({ type: 'cancelled', id: m.id });
    else self.postMessage({ type: 'error', id: m.id, known: ex instanceof TiffError || ex.name === 'QuotaExceededError',
      message: ex instanceof TiffError ? ex.message : ex.name === 'QuotaExceededError' ? tx('There is not enough space in this browser.') : tx`Could not read the image: ${ex.message || ex}` });
  });
};

async function imageDir(id, create) {
  const root = await navigator.storage.getDirectory();
  const store = await root.getDirectoryHandle(STORE_DIR, { create });
  return { store, dir: await store.getDirectoryHandle(id, { create }) };
}

async function writeJson(dir, name, value) {
  const h = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
  try { h.truncate(0); h.write(new TextEncoder().encode(JSON.stringify(value)), { at: 0 }); h.flush(); } finally { h.close(); }
}

/**
 * Where the bands come from: rows of the picture at half size, two tiles of rows at a time.
 * Helpers decode and halve in parallel (each is a tiles worker); with none, that is done here.
 */
function bandSource(file, tiff, n, helpers, memory = 512 * 1024 * 1024) {
  const img = n ? tiff.overviews[n - 1] : tiff;
  const bandBytes = img.width * TILE * 4;
  const rowBytes = img.across * img.blockW * img.blockH * 4;
  const count = typeof Worker === 'undefined' ? 0 : Math.max(0, Math.min(helpers || 0, Math.floor(memory / (bandBytes + rowBytes))));
  if (count < 2) {
    const reader = createBlockReader(img, fileReader(file), { budget: Math.max(64 * 1024 * 1024, rowBytes * 1.2) });
    return { band: (y, h) => halfBand(reader, img.width, y, h), ahead: 1, close() {} };
  }
  const workers = [], waiting = new Map();
  let seq = 0;
  for (let i = 0; i < count; i++) {
    const w = new Worker(new URL('./tiles.worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const p = waiting.get(e.data.req);
      waiting.delete(e.data.req);
      if (e.data.error) p.reject(e.data.known ? new TiffError(e.data.error) : new Error(e.data.error));
      else p.resolve(e.data.rgba);
    };
    w.postMessage({ type: 'open', id: 'p', file, budget: Math.max(32 * 1024 * 1024, rowBytes * 1.2) });
    workers.push(w);
  }
  return {
    ahead: count,
    band(y, h) {
      const req = ++seq, band = Math.floor(y / (2 * TILE));
      return new Promise((resolve, reject) => {
        waiting.set(req, { resolve, reject });
        workers[band % count].postMessage({ type: 'halfband', req, id: 'p', n, width: img.width, y, h });
      });
    },
    close() { for (const w of workers) w.terminate(); },
  };
}

/** What the map needs for the levels the file carries itself; `pending` is how many smaller levels are still to be made. */
function bareMeta(tiff, plan) {
  const fileLevels = plan.filter((L) => L.from === 'file'), pending = plan.length - fileLevels.length;
  return { v: 2, width: tiff.width, height: tiff.height, tile: TILE, bytes: 0, striped: !tiff.tiled,
    levels: fileLevels.map((L) => ({ w: L.w, h: L.h, cols: L.cols, rows: L.rows, from: L.from, n: L.n })), ...(pending ? { pending } : {}) };
}

/** Show the picture at once, from its file only: nothing is made, only meta.json is written (small levels made before stay unused and go). */
async function bare({ id, file }) {
  const t0 = performance.now();
  const tiff = await openTiff(fileReader(file), file.size, { decodeJpeg });
  const plan = planLevels(tiff), meta = bareMeta(tiff, plan);
  const { dir } = await imageDir(id, true);
  await writeJson(dir, 'meta.json', meta);
  for await (const name of dir.keys()) if (/^L\d+\.bin$/.test(name)) await dir.removeEntry(name);
  self.postMessage({ type: 'done', id, width: tiff.width, height: tiff.height, geo: tiff.geo, bytes: 0, tiles: 0, inFile: meta.levels.length - 1, made: 0,
    pending: meta.pending || 0, ms: Math.round(performance.now() - t0), notes: tiff.notes });
}

async function prepare({ id, file, helpers, memory }) {
  const t0 = performance.now();
  const tiff = await openTiff(fileReader(file), file.size, { decodeJpeg });
  const { width, height } = tiff;
  const plan = planLevels(tiff);
  const fileLevels = plan.filter((L) => L.from === 'file'), made = plan.filter((L) => L.from === 'store');
  self.postMessage({ type: 'info', id, width, height, geo: tiff.geo, compression: tiff.compression, tiled: tiff.tiled, notes: tiff.notes, inFile: fileLevels.length - 1, toMake: made.length });

  const { store } = await imageDir(id, true);
  // an exact copy kept earlier stays; everything else from an earlier try goes. Until the small levels are complete, meta.json
  // says to show the picture from the file only, so the picture stays on the map while they are made (and after a cancel)
  const dir = await store.getDirectoryHandle(id, { create: true });
  await writeJson(dir, 'meta.json', bareMeta(tiff, plan));
  for await (const name of dir.keys()) if (!name.startsWith('source.') && name !== 'meta.json') await dir.removeEntry(name);

  const base = fileLevels.at(-1);              // the smallest picture in the file: the lower levels are made from it
  const handles = [], positions = [], indexes = [];
  let written = 0, tilesDone = 0;
  const pool = Array.from({ length: ENCODERS }, () => {
    const cv = new OffscreenCanvas(TILE, TILE);
    return { cv, ctx: cv.getContext('2d'), busy: null };
  });
  const closeAll = () => { for (const h of handles) { try { h.close(); } catch { /* already closed */ } } };
  let source = null;

  try {
    if (made.length) {
      // the first level to make is half the picture; the bands arrive at that size already
      const top = made[0];
      const reducer = createReducer(top.w, top.h, async (level, col, row, rgba) => {
        // wait for a free encoder, then encode without blocking the reading of the next rows
        let slot = pool.find((p) => !p.busy);
        if (!slot) { await Promise.race(pool.map((p) => p.busy)); slot = pool.find((p) => !p.busy); }
        slot.ctx.putImageData(new ImageData(rgba, TILE, TILE), 0, 0);
        // JPEG is about ten times quicker to make than WebP; it cannot hold see-through pixels, so tiles at the edge of the picture are WebP
        let opaque = true;
        for (let i = 3; i < rgba.length; i += 4) if (rgba[i] !== 255) { opaque = false; break; }
        slot.busy = slot.cv.convertToBlob({ type: opaque ? 'image/jpeg' : 'image/webp', quality: QUALITY }).then(async (blob) => {
          const buf = new Uint8Array(await blob.arrayBuffer());
          const at = positions[level];
          positions[level] += buf.length;
          handles[level].write(buf, { at });
          const j = (row * made[level].cols + col) * 2;
          indexes[level][j] = at; indexes[level][j + 1] = buf.length;
          written += buf.length; tilesDone++;
          slot.busy = null;
        });
      });
      const total = tileCount(made);
      for (const L of made) {
        const fh = await dir.getFileHandle(`L${L.n}.bin`, { create: true });
        handles.push(await fh.createSyncAccessHandle());
        positions.push(0);
        indexes.push(new Array(L.cols * L.rows * 2).fill(0));
      }
      // go down the picture two tiles of rows at a time (one tile of rows at half size); a few bands are fetched ahead
      source = bandSource(file, tiff, base.n, helpers, memory);
      const bands = Math.ceil(top.h / TILE), queue = [];
      const ask = (b) => { const y0 = b * 2 * TILE, p = source.band(y0, Math.min(2 * TILE, base.h - y0)); p.catch(() => {}); return { p, bh: Math.min(TILE, top.h - b * TILE) }; };
      let asked = 0;
      for (let b = 0; b < bands; b++) {
        if (cancelled) throw new Cancelled();
        while (asked < bands && asked < b + source.ahead) queue.push(ask(asked++));
        const { p, bh } = queue.shift();
        await reducer.push(await p, bh);
        self.postMessage({ type: 'progress', id, done: (b + 1) / bands, tiles: tilesDone, total, bytes: written });
      }
      await Promise.all(pool.map((p) => p.busy));
      for (const h of handles) h.flush();
    }
    closeAll();
    source?.close();
    const meta = {
      v: 2, width, height, tile: TILE, bytes: written, striped: !tiff.tiled,
      levels: plan.map((L) => ({ w: L.w, h: L.h, cols: L.cols, rows: L.rows, from: L.from, n: L.n, ...(L.from === 'store' ? { index: indexes[L.n - 1] } : {}) })),
    };
    await writeJson(dir, 'meta.json', meta);
    self.postMessage({ type: 'done', id, width, height, geo: tiff.geo, bytes: written, tiles: tilesDone, inFile: fileLevels.length - 1, made: made.length,
      ms: Math.round(performance.now() - t0), notes: tiff.notes });
  } catch (ex) {
    await Promise.allSettled(pool.map((p) => p.busy));
    closeAll();
    source?.close();
    try { for await (const name of dir.keys()) if (/^L\d+\.bin$/.test(name)) await dir.removeEntry(name); } catch { /* nothing written yet */ }
    throw ex;
  }
}

/** Keep an exact copy of the file in the browser, byte for byte. */
async function copy({ id, file }) {
  const t0 = performance.now();
  const { dir } = await imageDir(id, true);
  const h = await (await dir.getFileHandle('source.part', { create: true })).createSyncAccessHandle();
  try {
    h.truncate(0);
    for (let at = 0; at < file.size; at += COPY_CHUNK) {
      if (cancelled) throw new Cancelled();
      h.write(new Uint8Array(await file.slice(at, at + COPY_CHUNK).arrayBuffer()), { at });
      self.postMessage({ type: 'progress', id, done: Math.min(1, (at + COPY_CHUNK) / file.size), bytes: Math.min(file.size, at + COPY_CHUNK) });
    }
    h.flush();
    h.close();
    const part = await dir.getFileHandle('source.part');
    if (part.move) await part.move('source.bin');
    else {   // no rename in this browser: write it again under its final name
      const from = await part.getFile(), to = await (await dir.getFileHandle('source.bin', { create: true })).createSyncAccessHandle();
      try { to.truncate(0); for (let at = 0; at < from.size; at += COPY_CHUNK) to.write(new Uint8Array(await from.slice(at, at + COPY_CHUNK).arrayBuffer()), { at }); to.flush(); } finally { to.close(); }
      await dir.removeEntry('source.part');
    }
    self.postMessage({ type: 'done', id, bytes: file.size, ms: Math.round(performance.now() - t0) });
  } catch (ex) {
    try { h.close(); } catch { /* closed above */ }
    try { await dir.removeEntry('source.part'); } catch { /* not there */ }
    throw ex;
  }
}
