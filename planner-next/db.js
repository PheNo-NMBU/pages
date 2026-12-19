// A small promise wrapper around IndexedDB: the catalogue of images, the fields of every season
// group, and the workspace (groups, styles, placements). Everything stays in this browser.

const NAME = 'pheno-planner', VERSION = 1;
export const STORES = ['images', 'fields', 'kv'];
let opening = null;

function open() {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const req = indexedDB.open(NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return opening;
}

function run(store, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = tx.onabort = () => reject(tx.error);
  }));
}

export const dbGet = (store, id) => run(store, 'readonly', (s) => s.get(id));
export const dbAll = (store) => run(store, 'readonly', (s) => s.getAll());
export const dbPut = (store, value) => run(store, 'readwrite', (s) => s.put(value));
export const dbDelete = (store, id) => run(store, 'readwrite', (s) => s.delete(id));
export const dbClear = (store) => run(store, 'readwrite', (s) => s.clear());
