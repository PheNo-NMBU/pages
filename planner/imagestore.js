// The user's images: a catalogue that lasts until the user removes an entry, and the converted
// tiles in the browser's private storage. Original files are only ever read.

import { dbAll, dbDelete, dbGet, dbPut } from './db.js';

const STORE_DIR = 'planner-images';
const EDGE = 1024 * 1024;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/**
 * Recognise a file without reading all of it: name, size, date changed, and a hash of its
 * first and last megabyte. The same file gives the same id on every visit.
 */
export async function fingerprint(file) {
  const head = await file.slice(0, EDGE).arrayBuffer();
  const tail = await file.slice(Math.max(0, file.size - EDGE)).arrayBuffer();
  const label = new TextEncoder().encode(`${file.name}|${file.size}|${file.lastModified}|`);
  const all = new Uint8Array(label.length + head.byteLength + tail.byteLength);
  all.set(label, 0); all.set(new Uint8Array(head), label.length); all.set(new Uint8Array(tail), label.length + head.byteLength);
  return hex(await crypto.subtle.digest('SHA-256', all)).slice(0, 24);
}

async function storeDir(create = false) {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(STORE_DIR, { create });
}

/** True when the converted copy of this image is still in storage. */
export async function hasTiles(id) {
  try {
    const dir = await (await storeDir()).getDirectoryHandle(id);
    await dir.getFileHandle('meta.json');
    return true;
  } catch { return false; }
}

/**
 * Open the converted copy for drawing.
 * @returns {Promise<{meta: object, tile: (level: number, col: number, row: number) => Blob|null}>}
 */
export async function openTiles(id) {
  const dir = await (await storeDir()).getDirectoryHandle(id);
  const meta = JSON.parse(await (await (await dir.getFileHandle('meta.json')).getFile()).text());
  const files = await Promise.all(meta.levels.map(async (_, i) => (await dir.getFileHandle(`L${i}.bin`)).getFile()));
  return {
    meta,
    tile(level, col, row) {
      const L = meta.levels[level];
      if (!L || col < 0 || row < 0 || col >= L.cols || row >= L.rows) return null;
      const k = (row * L.cols + col) * 2, len = L.index[k + 1];
      return len ? files[level].slice(L.index[k], L.index[k] + len, 'image/webp') : null;
    },
  };
}

export const listImages = async () => (await dbAll('images')).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const getImage = (id) => dbGet('images', id);
export const saveImage = (rec) => dbPut('images', rec);

/** Remove an image from the list and delete its converted copy. The user's own file is not touched. */
export async function removeImage(id) {
  try { await (await storeDir()).removeEntry(id, { recursive: true }); } catch { /* copy already gone */ }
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

/**
 * Convert a file in a background worker.
 * @param {File} file
 * @param {string} id from fingerprint()
 * @param {{onInfo?: Function, onProgress?: Function}} cb
 * @returns {{promise: Promise<object>, cancel: () => void}} promise resolves with the worker's done message;
 *          rejects with an Error (name 'Cancelled' after cancel(); .known = true for a readable reason)
 */
export function convertImage(file, id, cb = {}) {
  const worker = new Worker(new URL('./convert.worker.js', import.meta.url), { type: 'module' });
  const promise = new Promise((resolve, reject) => {
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'info') cb.onInfo?.(m);
      else if (m.type === 'progress') cb.onProgress?.(m);
      else if (m.type === 'done') { worker.terminate(); resolve(m); }
      else if (m.type === 'cancelled') { worker.terminate(); const err = new Error('Cancelled'); err.name = 'Cancelled'; reject(err); }
      else if (m.type === 'error') { worker.terminate(); const err = new Error(m.message); err.known = m.known; reject(err); }
    };
    worker.onerror = (e) => { worker.terminate(); reject(new Error(e.message || 'The converter stopped.')); };
  });
  worker.postMessage({ type: 'convert', id, file });
  return { promise, cancel: () => worker.postMessage({ type: 'cancel' }) };
}
