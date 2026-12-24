// A shared folder reached over a connection instead of through the computer's own file system.
//
// The sharing code (ui/backup.js) works on a folder handle as Chrome and Edge give it on a computer
// (showDirectoryPicker). A phone browser has no such folder, so this module gives the same handle over a
// small store with four calls, which a later step backs with OneDrive (Microsoft Graph) or a server of our
// own. The rest of the sharing code (master, own copies in users/, editor.json, history/, Take theirs or
// Keep mine) then runs unchanged on a phone.
//
// One thing is stricter than a local folder: a file that was read through this handle is written back only
// if nobody wrote it in between. The store refuses such a write, and close() throws an error named
// 'ConflictError', so a colleague's save is never replaced without a question. The sharing code reads the
// master before every save (savedIn), so the master is always guarded this way; a file not read here first,
// such as one's own copy after a reload, is written as on a local folder. { overwrite: true } skips the guard.
//
// A store is an object with:
//   list(path)                    -> [{ name, kind: 'file' | 'directory', size?, modified? }], or null when the folder is not there
//   read(path)                    -> { bytes: Uint8Array, version: string, modified?: number }, or null when the file is not there
//   write(path, bytes, { ifVersion }) -> new version; ifVersion is a version (write only over that one),
//                                     '' (write only if the file does not exist), or undefined (write in any case);
//                                     throws an error named 'ConflictError' when the condition fails
//   remove(path)                  -> nothing; folders are removed with what is in them
// Paths are names joined with '/', without a leading '/'; '' is the top of the shared folder.

export class ConflictError extends Error {
  constructor(path) { super(`"${path}" was changed by someone else since it was read`); this.name = 'ConflictError'; this.path = path; }
}

const join = (a, b) => (a ? `${a}/${b}` : b);
const notFound = (what) => Object.assign(new Error(`${what} was not found`), { name: 'NotFoundError' });
const badName = (name) => !name || name === '.' || name === '..' || /[\\/]/.test(name);

/** What was read last of each file, so that a write knows what it replaces. One per shared folder. */
function versionsOf(root) { return root._versions || (root._versions = new Map()); }

class RemoteFile {
  constructor(store, path, name, root) { this.kind = 'file'; this.name = name; this._store = store; this._path = path; this._root = root; }
  async getFile() {
    const r = await this._store.read(this._path);
    if (!r) throw notFound(this._path);
    versionsOf(this._root).set(this._path, r.version);
    return new File([r.bytes], this.name, { lastModified: r.modified || Date.now() });
  }
  /** @param overwrite true writes whatever is there now; otherwise only over what was last read here, if it was read */
  async createWritable({ keepExistingData = false, overwrite = false } = {}) {
    const parts = [], self = this, versions = versionsOf(this._root);
    if (keepExistingData) { const r = await this._store.read(this._path); if (r) { parts.push(r.bytes); versions.set(this._path, r.version); } }
    return {
      async write(data) {
        if (data && typeof data === 'object' && 'type' in data && data.type === 'write') data = data.data;
        if (typeof data === 'string') parts.push(new TextEncoder().encode(data));
        else if (data instanceof Blob) parts.push(new Uint8Array(await data.arrayBuffer()));
        else if (data instanceof ArrayBuffer) parts.push(new Uint8Array(data));
        else if (ArrayBuffer.isView(data)) parts.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
        else throw new TypeError('Only text, a Blob or bytes can be written');
      },
      async close() {
        const size = parts.reduce((n, p) => n + p.length, 0), bytes = new Uint8Array(size);
        let at = 0;
        for (const p of parts) { bytes.set(p, at); at += p.length; }
        const ifVersion = overwrite ? undefined : (versions.get(self._path));
        const v = await self._store.write(self._path, bytes, { ifVersion });
        versions.set(self._path, v);
      },
      async abort() { parts.length = 0; },
    };
  }
  async isSameEntry(other) { return other instanceof RemoteFile && other._store === this._store && other._path === this._path; }
  async queryPermission() { return 'granted'; }
  async requestPermission() { return 'granted'; }
}

class RemoteDir {
  constructor(store, path, name, root) { this.kind = 'directory'; this.name = name; this._store = store; this._path = path; this._root = root || this; }
  async _list() { const l = await this._store.list(this._path); if (!l) throw notFound(this._path || this.name); return l; }
  async getFileHandle(name, { create = false } = {}) {
    if (badName(name)) throw new TypeError(`"${name}" is not a file name`);
    const path = join(this._path, name), hit = (await this._list()).find((e) => e.name === name);
    if (hit?.kind === 'directory') throw Object.assign(new Error(`"${path}" is a folder`), { name: 'TypeMismatchError' });
    if (!hit && !create) throw notFound(path);
    return new RemoteFile(this._store, path, name, this._root);
  }
  async getDirectoryHandle(name, { create = false } = {}) {
    if (badName(name)) throw new TypeError(`"${name}" is not a folder name`);
    const path = join(this._path, name), hit = (await this._list()).find((e) => e.name === name);
    if (hit?.kind === 'file') throw Object.assign(new Error(`"${path}" is a file`), { name: 'TypeMismatchError' });
    if (!hit && !create) throw notFound(path);
    if (!hit) await this._store.mkdir?.(path);
    return new RemoteDir(this._store, path, name, this._root);
  }
  async removeEntry(name) {
    const path = join(this._path, name);
    if (!(await this._list()).some((e) => e.name === name)) throw notFound(path);
    await this._store.remove(path);
    versionsOf(this._root).delete(path);
  }
  async *entries() {
    for (const e of await this._list()) {
      const path = join(this._path, e.name);
      yield [e.name, e.kind === 'directory' ? new RemoteDir(this._store, path, e.name, this._root) : new RemoteFile(this._store, path, e.name, this._root)];
    }
  }
  async *keys() { for await (const [n] of this.entries()) yield n; }
  async *values() { for await (const [, x] of this.entries()) yield x; }
  [Symbol.asyncIterator]() { return this.entries(); }
  async isSameEntry(other) { return other instanceof RemoteDir && other._store === this._store && other._path === this._path; }
  async queryPermission() { return 'granted'; }
  async requestPermission() { return 'granted'; }
}

/**
 * The top of a shared folder reached over a connection, as a folder handle.
 * @param store see the top of this file
 * @param name what the folder is called on screen
 */
export function remoteFolder(store, name) { return new RemoteDir(store, '', name); }

export const isRemote = (handle) => handle instanceof RemoteDir || handle instanceof RemoteFile;

/**
 * A store kept in memory: for the tests and the browser checks, and the model the real stores follow.
 * Versions count up per file, as OneDrive's eTag changes with every write.
 */
export function memoryStore(files = {}) {
  const data = new Map(), dirs = new Set(['']);
  let n = 0;
  const parentsOf = (path) => { const p = path.split('/'); for (let i = 1; i < p.length; i++) dirs.add(p.slice(0, i).join('/')); };
  const put = (path, bytes) => { parentsOf(path); data.set(path, { bytes, version: `v${++n}`, modified: Date.now() }); return data.get(path).version; };
  for (const [path, v] of Object.entries(files)) put(path, typeof v === 'string' ? new TextEncoder().encode(v) : v);
  return {
    data,
    async list(path) {
      if (!dirs.has(path)) return null;
      const out = new Map(), pre = path ? `${path}/` : '';
      for (const [p, f] of data) if (p.startsWith(pre) && !p.slice(pre.length).includes('/')) out.set(p.slice(pre.length), { name: p.slice(pre.length), kind: 'file', size: f.bytes.length, modified: f.modified });
      for (const d of dirs) if (d && d.startsWith(pre) && !d.slice(pre.length).includes('/')) out.set(d.slice(pre.length), { name: d.slice(pre.length), kind: 'directory' });
      return [...out.values()];
    },
    async read(path) { const f = data.get(path); return f ? { bytes: f.bytes.slice(), version: f.version, modified: f.modified } : null; },
    async write(path, bytes, { ifVersion } = {}) {
      const now = data.get(path);
      if (ifVersion !== undefined && (ifVersion === '' ? !!now : now?.version !== ifVersion)) throw new ConflictError(path);
      return put(path, bytes.slice());
    },
    async mkdir(path) { parentsOf(`${path}/x`); },
    async remove(path) {
      data.delete(path);
      for (const p of [...data.keys()]) if (p.startsWith(`${path}/`)) data.delete(p);
      for (const d of [...dirs]) if (d === path || d.startsWith(`${path}/`)) dirs.delete(d);
    },
  };
}
