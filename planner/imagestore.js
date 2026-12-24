// The user's images: a catalogue that lasts until the user removes an entry, and what is kept
// for each image in the browser's private storage. The full-size picture is always read from the
// user's own file (or an exact copy of it), never from a reduced copy. Original files are only read.

import { dbAll, dbDelete, dbGet, dbPut } from './db.js';
import { shownText, tx } from '../mgis2x/i18n.js';
import { levelScales } from './pyramid.js';

const STORE_DIR = 'planner-images';
const EDGE = 1024 * 1024;
const TILE_MEMORY = 384 * 1024 * 1024;     // decoded pieces of the files kept in memory, over all tile workers

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Recognise a file without reading all of it: name, size, date changed, and a hash of its
 * first and last megabyte. The same file gives the same id on every visit.
 */
export async function fingerprint(file, name = file.name) {
  const head = await file.slice(0, EDGE).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - EDGE)).arrayBuffer();
  const label = new TextEncoder().encode(`${name}|${file.size}|${file.lastModified}|`);
  const all = new Uint8Array(label.length + head.byteLength + tail.byteLength);
  all.set(label, 0); all.set(new Uint8Array(head), label.length); all.set(new Uint8Array(tail), label.length + head.byteLength);
  return hex(await crypto.subtle.digest('SHA-256', all)).slice(0, 24);
}

/**
 * The same file, whatever its date: name, size and a hash of its first and last megabyte. Dates change
 * when a file is synced or copied to another computer, so a picture is matched again by this, not by id.
 */
export async function contentPrint(file, name = file.name) {
  const head = await file.slice(0, EDGE).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - EDGE)).arrayBuffer();
  const label = new TextEncoder().encode(`${String(name).toLowerCase()}|${file.size}|`);
  const all = new Uint8Array(label.length + head.byteLength + tail.byteLength);
  all.set(label, 0); all.set(new Uint8Array(head), label.length); all.set(new Uint8Array(tail), label.length + head.byteLength);
  return hex(await crypto.subtle.digest('SHA-256', all)).slice(0, 24);
}

/** True when this file is the one the entry was made from: same name, size and content; the date does not count. */
export async function sameFile(rec, file, print = null) {
  if (!rec || String(rec.name).toLowerCase() !== String(file.name).toLowerCase() || rec.size !== file.size) return false;
  if (!rec.print) return true;            // an entry from before 0.54: name and size are all there is to go by
  return rec.print === (print || await contentPrint(file));
}

async function storeDir(create = false) {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(STORE_DIR, { create });
}

/** What is kept for this image: null when nothing, else the version of it (1 = an older reduced copy). */
export async function keptVersion(id) {
  try {
    const dir = await (await storeDir()).getDirectoryHandle(id);
    const meta = JSON.parse(await (await (await dir.getFileHandle('meta.json')).getFile()).text());
    return meta.v || 1;
  } catch { return null; }
}

/** The exact copy of the file kept in the browser, or null. */
export async function keptCopy(id) {
  try {
    const dir = await (await storeDir()).getDirectoryHandle(id);
    return await (await dir.getFileHandle('source.bin')).getFile();
  } catch { return null; }
}

/** Delete the exact copy; the image stays listed. */
export async function removeCopy(id) {
  try { await (await (await storeDir()).getDirectoryHandle(id)).removeEntry('source.bin'); } catch { /* no copy */ }
}

/** True when this browser can find a picked file again on a later visit. */
export const canRemember = () => typeof window !== 'undefined' && 'showOpenFilePicker' in window;

/**
 * The file an image is read from, without asking the user for anything.
 * @returns {Promise<{file: Blob}|{locked: true}|null>} locked: the browser wants the user's yes first; null: the file must be chosen again
 */
export async function findSource(rec) {
  const copy = await keptCopy(rec.id);
  if (copy && copy.size === rec.size) return { file: copy };
  if (rec.handle?.queryPermission) {
    try {
      if ((await rec.handle.queryPermission({ mode: 'read' })) !== 'granted') return { locked: true };
      const file = await rec.handle.getFile();
      if (file.size === rec.size && (file.lastModified === rec.lastModified || await sameFile(rec, file))) return { file };
    } catch { /* moved, renamed or deleted */ }
  }
  return null;
}

/** Ask the browser (it asks the user) to read the file again. Call from a tap or click. */
export async function unlockSource(rec) {
  try { if ((await rec.handle.requestPermission({ mode: 'read' })) !== 'granted') return { locked: true }; } catch { return { locked: true }; }
  return findSource(rec);
}

// ---- tiles straight from the file, cut in a few background workers ------------------------------------------

let workers = null, seq = 0;
const waiting = new Map();

function tileWorkers() {
  if (!workers) {
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
    workers = Array.from({ length: n }, () => {
      const w = new Worker(new URL('./tiles.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => {
        const p = waiting.get(e.data.req);
        waiting.delete(e.data.req);
        if (!p) return;
        if (e.data.error) p.reject(new Error(shownText(e.data.error))); else p.resolve(e.data.bitmap);
      };
      return w;
    });
  }
  return workers;
}

/**
 * Open an image for drawing.
 * @param {string} id
 * @param {Blob|null} file the user's file or its exact copy; not needed for an older reduced copy (version 1)
 * @returns {Promise<{meta: object, tile: (level: number, col: number, row: number) => Promise<ImageBitmap|Blob|null>, close: () => void}>}
 *          level 0 = full size. A tile is a bitmap (cut from the file) or a blob (a kept small level).
 */
export async function openTiles(id, file, { light = false } = {}) {
  const dir = await (await storeDir()).getDirectoryHandle(id);
  const meta = JSON.parse(await (await (await dir.getFileHandle('meta.json')).getFile()).text());
  const stored = await Promise.all(meta.levels.map(async (L, i) => (L.from === 'file' ? null : (await dir.getFileHandle(`L${meta.v >= 2 ? L.n : i}.bin`)).getFile())));
  const fromFile = meta.levels.some((L) => L.from === 'file');
  if (fromFile && !file && light) {
    // light: only the levels made and kept here, half resolution and less; the file is never opened
    const off = meta.levels.findIndex((L) => L.from !== 'file');
    if (off < 0) throw new Error(tx('This image has no light levels.'));
    const view = { ...meta, levels: meta.levels.slice(off), scales: levelScales(meta).slice(off) };
    return {
      meta: view, light: true,
      async tile(level, col, row) {
        const L = view.levels[level];
        if (!L || col < 0 || row < 0 || col >= L.cols || row >= L.rows) return null;
        const k = (row * L.cols + col) * 2, len = L.index[k + 1];
        return len ? stored[level + off].slice(L.index[k], L.index[k] + len) : null;
      },
      close() {},
    };
  }
  if (fromFile && !file) throw new Error(tx('The file of this image is needed.'));
  const pool = fromFile ? tileWorkers() : [];
  for (const w of pool) w.postMessage({ type: 'open', id, file, budget: Math.floor(TILE_MEMORY / pool.length) });
  // strips run across the whole picture: tiles of one row go to one worker, which then decodes each strip once
  const striped = meta.striped;
  return {
    meta,
    async tile(level, col, row) {
      const L = meta.levels[level];
      if (!L || col < 0 || row < 0 || col >= L.cols || row >= L.rows) return null;
      if (L.from !== 'file') {
        const k = (row * L.cols + col) * 2, len = L.index[k + 1];
        return len ? stored[level].slice(L.index[k], L.index[k] + len) : null;     // JPEG or WebP: the browser tells them apart
      }
      const req = ++seq;
      return new Promise((resolve, reject) => {
        waiting.set(req, { resolve, reject });
        pool[(striped ? row : row * 2 + col) % pool.length].postMessage({ type: 'tile', req, id, n: L.n, col, row });
      });
    },
    close() { for (const w of pool) w.postMessage({ type: 'close', id }); },
  };
}

export const listImages = async () => (await dbAll('images')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const getImage = (id) => dbGet('images', id);
/** Save a catalogue entry. What is only true while the page is open (status) is not saved. */
export const saveImage = ({ status, ...rec }) => dbPut('images', rec);

/**
 * The small levels made for an image (meta.json and L<n>.bin), to carry to another computer with the picture.
 * Empty when nothing was made: a file with its own small levels needs none.
 * @returns {Promise<{name: string, file: File}[]>}
 */
export async function keptLevels(id) {
  const out = [];
  try {
    const dir = await (await storeDir()).getDirectoryHandle(id);
    for await (const [name, hd] of dir.entries()) if (hd.kind === 'file' && (name === 'meta.json' || /^L\d+\.bin$/.test(name))) out.push({ name, file: await hd.getFile() });
  } catch { return []; }
  return out.some((x) => x.name !== 'meta.json') ? out : [];
}

/**
 * Take small levels made on another computer for this picture, so they need not be made again.
 * @param files {{name: string, getFile: () => Promise<Blob>}[]} @param fits (meta) => true when they belong to this picture
 * @returns the meta, or null when they do not fit or are incomplete (then nothing is kept)
 */
export async function importLevels(id, files, fits) {
  const byName = new Map(files.map((f) => [f.name, f]));
  let meta;
  try { meta = JSON.parse(await (await byName.get('meta.json').getFile()).text()); } catch { return null; }
  if (meta?.v !== 2 || !Array.isArray(meta.levels) || !fits(meta)) return null;
  const need = meta.levels.filter((L) => L.from !== 'file').map((L) => `L${L.n}.bin`);
  if (!need.length || need.some((n) => !byName.has(n))) return null;
  const dir = await (await storeDir(true)).getDirectoryHandle(id, { create: true });
  try {
    for (const name of need) {
      const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await (await byName.get(name).getFile()).stream().pipeTo(w);
    }
    const w = await (await dir.getFileHandle('meta.json', { create: true })).createWritable();
    await w.write(JSON.stringify(meta)); await w.close();
  } catch { try { await (await storeDir()).removeEntry(id, { recursive: true }); } catch { /* nothing to undo */ } return null; }
  return meta;
}

/** Remove an image from the list and delete what was kept for it. The user's own file is not touched. */
export async function removeImage(id) {
  try { await (await storeDir()).removeEntry(id, { recursive: true }); } catch { /* already gone */ }
  await dbDelete('images', id);
}

/** Space used and available, in bytes (estimates from the browser). */
export async function storageEstimate() {
  try {
    const e = await navigator.storage.estimate();
    return { used: e.usage || 0, quota: e.quota || 0 };
  } catch { return { used: 0, quota: 0 }; }
}

/** Ask the browser not to clear this storage by itself. @returns {Promise<boolean>} */
export async function keepStorage() {
  try { return (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { return false; }
}

function job(message, cb) {
  const worker = new Worker(new URL('./prepare.worker.js', import.meta.url), { type: 'module' });
  const promise = new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'info') cb.onInfo?.(m);
      else if (m.type === 'progress') cb.onProgress?.(m);
      else if (m.type === 'done') { worker.terminate(); resolve(m); }
      else if (m.type === 'cancelled') { worker.terminate(); const err = new Error('Cancelled'); err.name = 'Cancelled'; reject(err); }
      else if (m.type === 'error') { worker.terminate(); const err = new Error(shownText(m.message)); err.known = m.known; reject(err); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || tx('The background work stopped.'))); };
  });
  worker.postMessage(message);
  return { promise, cancel: () => worker.postMessage({ type: 'cancel' }) };
}

/**
 * Get a file ready for the map in a background worker: make the small levels it does not carry itself.
 * Nothing is made for the full-size picture; that is read from the file.
 * @param {Blob} file
 * @param {string} id from fingerprint()
 * @param {{onInfo?: Function, onProgress?: Function}} cb
 * @returns {{promise: Promise<object>, cancel: () => void}} promise resolves with the worker's done message;
 *          rejects with an Error (name 'Cancelled' after cancel(); .known = true for a readable reason)
 */
export function prepareImage(file, id, cb = {}, { background = false } = {}) {
  // helpers decode in parallel; a device with little memory gets fewer, so that the page is not closed by the system.
  // In the background, two cores are left for the map and the page, so that panning and the panel stay smooth
  const memory = navigator.deviceMemory || 4, most = memory >= 8 ? 6 : memory >= 4 ? 3 : 1, cores = navigator.hardwareConcurrency || 2;
  const helpers = Math.max(1, Math.min(background ? Math.ceil(most / 2) : most, cores - (background ? 2 : 1)));
  return job({ type: 'prepare', id, file, helpers, memory: (memory >= 8 ? 768 : 320) * 1024 * 1024 / (background ? 2 : 1) }, cb);
}

/**
 * Get a file ready to show at once, read only from the file: nothing is made (a file without small levels of its own,
 * one that is not cloud optimized, is shown when zoomed in; prepareImage can add the small levels later).
 * Same return as prepareImage; done.pending is how many small levels are still to make.
 */
export const bareImage = (file, id) => job({ type: 'bare', id, file }, {});

/** Keep an exact copy of a file in the browser, byte for byte. Same return as prepareImage. */
export const copyImage = (file, id, cb = {}) => job({ type: 'copy', id, file }, cb);

// ---- the order of the list ----------------------------------------------------------------------------------

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** The order a sort gives (pure). @param {{name: string, added?: string}[]} list */
export function sortedImages(list, key) {
  const out = list.slice();
  if (key === 'name') out.sort((a, b) => byName.compare(a.name, b.name));
  else if (key === 'name-desc') out.sort((a, b) => byName.compare(b.name, a.name));
  else if (key === 'new') out.sort((a, b) => String(b.added || '').localeCompare(String(a.added || '')));
  else if (key === 'old') out.sort((a, b) => String(a.added || '').localeCompare(String(b.added || '')));
  return out;
}

/** Take the entry at `from` out and put it in at `to` (pure). */
export function moved(list, from, to) {
  const out = list.slice();
  out.splice(Math.max(0, Math.min(out.length - 1, to)), 0, ...out.splice(from, 1));
  return out;
}
