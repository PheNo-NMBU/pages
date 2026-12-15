// Passing an open project from MGIS2X Manager to the Field Trial Planner. Both apps are served from
// the same site, so one small browser database holds the file for the moment between the two
// pages. The planner takes it out again, so nothing is left behind.

const DB = 'pheno-handoff', STORE = 'items', KEY = 'project';
export const HANDOFF_PARAM = 'handoff';
export const HANDOFF_MAX_AGE_MS = 10 * 60 * 1000;

function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(mode, work) {
  return open().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let out;
    work(tx.objectStore(STORE), (v) => { out = v; });
    tx.oncomplete = () => { db.close(); resolve(out); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  }));
}

// What is handed over: the file as it was opened, its name and the time.
export function handoffItem(bytes, name, when) {
  return { name: String(name || 'project.mgis2x'), bytes, when: Number(when) || 0 };
}

// True when an item is complete and fresh enough to be opened.
export function handoffUsable(item, now) {
  return !!item && item.bytes instanceof Uint8Array && item.bytes.length > 0 && typeof item.name === 'string'
    && now - item.when >= 0 && now - item.when <= HANDOFF_MAX_AGE_MS;
}

export function putHandoff(item) {
  return run('readwrite', (s) => s.put(item, KEY));
}

// Reads the waiting item and removes it. Gives null when nothing usable is waiting.
export async function takeHandoff(now) {
  const item = await run('readwrite', (s, give) => {
    const req = s.get(KEY);
    req.onsuccess = () => { give(req.result); s.delete(KEY); };
  });
  return handoffUsable(item, now) ? item : null;
}
