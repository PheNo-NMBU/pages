// Backup of everything to a folder, and restoring it on this or another computer.
import { tx, locale } from '../../mgis2x/i18n.js';
import { download, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { timeStamp } from '../../mgis2x/exporter.js';
import * as B from '../backup.js';
import { copyAgainstMaster } from '../history.js';
import { dbDelete, dbGet, dbPut } from '../db.js';
import { MGIS_CHOICES, buildMgisExport } from '../mgiswrite.js';
import { transformer } from '../crs.js';
import { makeZip } from '../../mgis2x/zip.js';
import { readZip, zipBlob } from '../bigzip.js';

const SHARED_KEY = 'sharedFolder';     // the folder shared with colleagues: {handle, name, role: 'publish'|'open', saved}
import * as PV from '../preview.js';

/** @param app {{S, toast, confirmSheet, shapes, images, prefs, applyPrefs, restoreWorkspace, version, fmtBytes}} */
export function setupBackup(app) {
  const { S, toast, confirmSheet, images, fmtBytes } = app;
  const canFolder = () => typeof window.showDirectoryPicker === 'function';
  const sorted = () => [...S().images].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  /** The backup as text, with a light preview of every image that can be read now: that is what a phone shows. */
  const previewCache = new Map();      // image id -> its light preview, made once per page
  async function text(say = () => {}) {
    const previews = {}, recs = sorted();
    for (let i = 0; i < recs.length; i++) {
      if (previewCache.has(recs[i].id)) { if (previewCache.get(recs[i].id)) previews[recs[i].id] = previewCache.get(recs[i].id); continue; }
      say(tx`Making a light preview of ${recs[i].name} (${i + 1} of ${recs.length})`);
      let p = null;
      try { p = await images.makePreview(recs[i].id); } catch { /* this picture goes without one */ }
      if (p) { previews[recs[i].id] = p; previewCache.set(recs[i].id, p); }
    }
    const out = B.serializeBackup(S().ws, app.shapes(), recs, app.prefs(), app.version, new Date(), previews);
    const by = app.myName?.() || '';
    return by ? `{"by":${JSON.stringify(by)},${out.slice(1)}` : out;      // who saved it: shown in the list of earlier versions
  }

  // ---- earlier versions of a shared folder: dated copies of the backup file in history/ -------------------------------
  const HISTORY_DIR = 'history', SNAP_EVERY = 10 * 60e3, SNAP_KEEP = 100, SNAP_DAYS = 90;
  let lastSnap = 0;
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  /** Keep a dated copy (without the previews, so it is small); at most one every 10 minutes unless `force`; the 100 newest stay, and the last of each day for 90 days. */
  async function snapshot(dir, content, tag = '', force = false) {
    if (!force && Date.now() - lastSnap < SNAP_EVERY) return;
    try {
      const d = JSON.parse(content);
      for (const im of d.images || []) delete im.preview;
      const hd = await dir.getDirectoryHandle(HISTORY_DIR, { create: true });
      await writeText(hd, `planner-backup_${stamp(new Date(d.saved || Date.now()))}${tag ? `_${tag}` : ''}.json`, JSON.stringify(d));
      if (!force) lastSnap = Date.now();
      const names = [];
      for await (const [n, x] of hd.entries()) if (x.kind === 'file' && /^planner-backup_.*\.json$/.test(n)) names.push(n);
      for (const n of B.snapshotsToDrop(names, SNAP_KEEP, SNAP_DAYS)) await hd.removeEntry(n);
    } catch { /* a copy for later; the save itself went through */ }
  }
  /** The earlier versions in a shared folder, newest first: dated copies, and copies OneDrive made when two saves met. */
  async function versionsIn(dir) {
    const out = [];
    const look = async (d, where) => {
      for await (const [n, x] of d.entries()) {
        if (x.kind !== 'file' || !/\.json$/i.test(n) || n === B.BACKUP_FILE || !/^planner-backup/i.test(n)) continue;
        try {
          const f = await x.getFile(), j = JSON.parse(await f.text());
          out.push({ name: n, where, handle: x, saved: j.saved || new Date(f.lastModified).toISOString(), by: j.by || '', seasons: j.workspace?.workspace?.groups?.filter((g) => !g.permanent).length ?? 0,
            fields: Object.keys(j.workspace?.workspace?.fields || {}).length, conflict: where === '' });
        } catch { /* not a backup */ }
      }
    };
    await look(dir, '');
    try { await look(await dir.getDirectoryHandle(HISTORY_DIR), HISTORY_DIR); } catch { /* none yet */ }
    return out.sort((a, b) => b.saved.localeCompare(a.saved));
  }
  /** The list of earlier versions of the shared folder, newest first, with who saved each and what it held. */
  async function versionsSheet() {
    const sh = await shared();
    if (!sh?.handle) return;
    if (!(await unlock(sh.handle, 'read'))) { toast(tx('The browser did not let the app read the folder.'), 'bad'); return; }
    const list = await versionsIn(sh.handle);
    const when = (t) => new Date(t).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
    const sheet = openSheet({ title: tx`Earlier versions in "${sh.name}"`, body: [
      h('p', { class: 'muted' }, list.length ? tx('Tap one to put it back. It replaces the seasons and layers here and becomes the newest version in the folder; the version it replaces is kept in this list too.') : tx('No earlier versions yet. A dated copy is kept each time this computer saves into the folder, at most one every 10 minutes.')),
      list.length ? h('div', { class: 'tablewrap' }, h('table', { class: 'histtable', id: 'versions-list' },
        h('tr', {}, h('th', {}, tx('Saved')), h('th', {}, tx('By')), h('th', {}, tx('Held')), h('th', {}, '')),
        list.map((v, i) => h('tr', { 'data-version': String(i), 'data-name': v.name },
          h('td', {}, when(v.saved), v.conflict ? h('div', { class: 'muted' }, tx('A copy OneDrive made: two saves met')) : v.name.includes('_replaced') ? h('div', { class: 'muted' }, tx('Put over by a later save')) : null),
          h('td', {}, v.by || 'Someone'), h('td', {}, tx`${v.seasons} season${v.seasons === 1 ? '' : 's'}, ${v.fields} layer${v.fields === 1 ? '' : 's'}`),
          h('td', {}, h('button', { class: 'btn small', 'data-act': 'put-back', onclick: async () => {
            if (!(await confirmSheet(tx('Put this version back?'), tx`The version saved ${when(v.saved)}${v.by ? tx` by ${v.by}` : ''} replaces what is shown here, and is saved into "${sh.name}" as the newest. The one it replaces stays in this list.`, tx('Put it back')))) return;
            sheet.close();
            await putBack(sh.handle, v);
          } }, tx('Put back'))))))) : null] });
  }
  /** Put an earlier version back: here, and then into the shared folder as the newest. */
  async function putBack(dir, v, say = () => {}) {
    const entries = await entriesOf(dir);
    const i = entries.findIndex((e) => e.name === B.BACKUP_FILE);
    const file = await v.handle.getFile(), main = { name: B.BACKUP_FILE, size: file.size, getFile: async () => file };
    if (i >= 0) entries[i] = main; else entries.push(main);
    entries.confirmed = true;
    const saved = await restore(entries, say);
    if (saved === false) return false;
    const sh = await shared();
    if (sh?.handle) { await remember({ ...sh, saved }); await syncNow('mine'); }
    return true;
  }
  let busy = false;

  async function writeText(dir, name, content) {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(content); await w.close();
  }

  /** Everything into a new folder inside the one the user picks; the picture files are copied as they are. */
  async function saveToFolder(say) {
    let root;
    try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'planner-backup' }); } catch (ex) { if (ex.name !== 'AbortError') toast(tx`The folder could not be opened: ${ex.message}`, 'bad'); return null; }
    const name = `planner-backup_${timeStamp(new Date())}`, content = await text(say), list = JSON.parse(content).images, recs = sorted();
    const dir = await root.getDirectoryHandle(name, { create: true });
    await writeText(dir, B.BACKUP_FILE, content);
    const { copied, skipped } = await copyPictures(dir, list, recs, say);
    app.onSaved?.();
    return { name, copied, skipped };
  }

  /** The small levels made for a picture go along into images/prepared/<file name>/, so another computer need not make them again. */
  async function copyLevels(imgDir, target, rec, fresh) {
    const files = await images.keptLevels(rec.id);
    if (!files.length) return;
    const dir = await (await imgDir.getDirectoryHandle(B.LEVELS_DIR, { create: true })).getDirectoryHandle(target, { create: true });
    const meta = files.find((f) => f.name === 'meta.json');
    if (fresh) {
      try { if ((await (await dir.getFileHandle('meta.json')).getFile()).size === meta.file.size) return; } catch { /* not there yet */ }
    }
    try {
      // meta.json last: a half-copied set is never taken for a whole one
      for (const f of [...files.filter((x) => x !== meta), meta]) await f.file.stream().pipeTo(await (await dir.getFileHandle(f.name, { create: true })).createWritable());
    } catch { /* the picture itself still goes; the other computer makes the levels then */ }
  }

  /**
   * Copy the picture files as they are into `images/` of a folder.
   * @param fresh true: a file of the same name and size that lies there already is left as it is
   */
  async function copyPictures(dir, list, recs, say, fresh = false) {
    const skipped = [], lightOnly = [], unread = [];      // unread: the pictures whose file this browser cannot read now
    let copied = 0, same = 0;
    if (!recs.length) return { copied, skipped, same, lightOnly, unread };
    const imgDir = await dir.getDirectoryHandle(B.IMAGE_DIR, { create: true });
    for (let i = 0; i < recs.length; i++) {
      const target = list[i].file.split('/').pop();
      if (fresh) {
        try { if ((await (await imgDir.getFileHandle(target)).getFile()).size === recs[i].size) { same++; await copyLevels(imgDir, target, recs[i], true); continue; } } catch { /* not there yet */ }
      }
      await copyLevels(imgDir, target, recs[i], fresh);
      const file = await images.fileOf(recs[i].id);
      if (!file) { if (recs[i].light) lightOnly.push(recs[i].name); else { skipped.push(recs[i].name); unread.push(recs[i]); } continue; }     // a light picture: its levels went along, but its .tif is not in the folder
      const w = await (await imgDir.getFileHandle(target, { create: true })).createWritable();
      const reader = file.stream().getReader();
      let done = 0, last = 0;
      try {
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          await w.write(value); done += value.length;
          if (Date.now() - last > 300) { last = Date.now(); say(tx`Copying ${recs[i].name}: ${fmtBytes(done)} of ${fmtBytes(file.size)} (picture ${i + 1} of ${recs.length})`); }
        }
        await w.close(); copied++;
      } catch (ex) { try { await w.abort(); } catch { /* nothing to undo */ } skipped.push(recs[i].name); toast(tx`${recs[i].name} could not be copied: ${ex.message}`, 'bad'); }
    }
    return { copied, skipped, same, lightOnly, unread };
  }

  // ---- one folder shared with colleagues (a synced OneDrive or Teams folder) -----------------------------------

  const shared = async () => { try { return (await dbGet('kv', SHARED_KEY))?.value || null; } catch { return null; } };
  // the folder as last known, for questions that cannot wait (may this change be made?)
  let known = null;
  shared().then((v) => { known = v; app.onRole?.(); });
  const remember = (value) => { known = value; app.onRole?.(); return dbPut('kv', { id: SHARED_KEY, value }).catch(() => {}); };
  const forget = () => { known = null; app.onRole?.(); return dbDelete('kv', SHARED_KEY).catch(() => {}); };
  /**
   * What may be changed here: 'local' (no shared folder: everything), 'edit' (the master), 'copy' (one's own copy),
   * or 'view' (the master, read only: nothing is changed until one starts a copy of one's own).
   */
  const role = () => (!known?.handle ? 'local' : mode() === 'edit' ? 'edit' : known.view === 'copy' ? 'copy' : 'view');
  // in a copy of one's own: which layers and seasons are the master's (they stay as they are there)
  let master = null;
  const idsOf = (ws) => ({ fields: new Set(Object.keys(ws?.fields || {})), groups: new Set((ws?.groups || []).map((g) => g.id)) });
  async function loadMaster() {
    if (role() !== 'copy') { master = null; return; }
    try { master = idsOf(JSON.parse(await (await (await known.handle.getFileHandle(B.BACKUP_FILE)).getFile()).text()).workspace?.workspace); } catch { /* not readable now: nothing is held back */ }
  }

  // which pictures lie in images/ of the shared folder ('name|size'), so each ortho can say whether it is there
  let folderFiles = null;
  const fileKey = (name, size) => `${String(name).toLowerCase()}|${size}`;
  async function refreshFolder() {
    const sh = await shared();
    let next = null;
    try {
      if (sh?.handle && (await sh.handle.queryPermission({ mode: 'read' })) === 'granted') {
        next = new Set();
        let im = null;
        try { im = await sh.handle.getDirectoryHandle(B.IMAGE_DIR); } catch { /* no pictures there yet */ }
        if (im) for await (const [n, e] of im.entries()) if (e.kind === 'file' && /\.tiff?$/i.test(n)) next.add(fileKey(n, (await e.getFile()).size));
      }
    } catch { next = null; }
    folderFiles = next;
    const sh2 = sh;
    app.images.setFolder({ name: sh2?.name || '', has: (r) => (folderFiles ? folderFiles.has(fileKey(r.name, r.size)) : null), add: addToFolder,
      locked: () => !!sh2?.handle && mode() === 'view' && sh2.view !== 'copy' });
  }
  /** One picture into images/ of the shared folder: the full .tif and its light levels. */
  async function addToFolder(id) {
    const sh = await shared(), r = S().images.find((x) => x.id === id);
    if (!sh?.handle || !r) { toast(tx('There is no shared folder yet: share to one under Backup and restore.'), 'warn'); return; }
    if (!(await unlock(sh.handle, 'readwrite'))) { toast(tx`The folder "${sh.name}" may not be written to.`, 'bad'); return; }
    if (!(await images.fileOf(id))) {
      toast(r.light ? tx`Only the light version of ${r.name} is in this browser. Choose its full .tif: it is then copied into the sync folder too.`
        : tx`This browser cannot read the file of ${r.name} now. Choose the .tif on your computer: it is then copied into the sync folder.`, 'warn', true, `copy-${id}`);
      await images.pick(id);
      if (await images.fileOf(id)) await addToFolder(id);      // chosen: copied in at once
      return;
    }
    const used = new Set();
    try {
      const out = await copyPictures(sh.handle, [{ file: `${B.IMAGE_DIR}/${B.freeFileName(used, r.name)}` }], [r], (t) => toast(t, '', true, `copy-${id}`), true);
      await refreshFolder();
      if (out.skipped.length) { toast(tx`${r.name} was not copied into the sync folder.`, 'bad', false, `copy-${id}`); return; }
      toast(tx`${r.name} is in the sync folder "${sh.name}": the full .tif and its light version.`, 'ok', false, `copy-${id}`);
      changed();
    } catch (ex) { toast(tx`${r.name} could not be copied: ${ex.message}`, 'bad', false, `copy-${id}`); }
  }

  /** The remembered folder, readable (or writable) now. Call from a tap or click: the browser may ask. */
  async function unlock(handle, mode) {
    try {
      if ((await handle.queryPermission({ mode })) === 'granted') return true;
      return (await handle.requestPermission({ mode })) === 'granted';
    } catch { return false; }
  }

  /** When the backup lying in a folder was saved, or '' when there is none. */
  async function savedIn(dir) {
    try { return JSON.parse(await (await (await dir.getFileHandle(B.BACKUP_FILE)).getFile()).text()).saved || ''; } catch { return ''; }
  }

  /**
   * Write everything straight into the folder (no new folder each time): pictures that lie there already are not
   * copied again, and the backup file is written last, so that a colleague never reads half a state.
   * @param dir a folder handle, or null to ask for one
   */
  async function publish(say, dir = null) {
    if (!dir) {
      try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'planner-shared' }); } catch (ex) { if (ex.name !== 'AbortError') toast(tx`The folder could not be opened: ${ex.message}`, 'bad'); return null; }
    } else if (!(await unlock(dir, 'readwrite'))) { toast(tx('The browser did not let the app write to the folder.'), 'bad'); return null; }
    const content = await text(say), data = JSON.parse(content), recs = sorted();
    const r = await copyPictures(dir, data.images, recs, say, true);
    await writeText(dir, B.BACKUP_FILE, content);
    await snapshot(dir, content, '', true);
    await remember({ handle: dir, name: dir.name, role: 'publish', saved: data.saved, view: 'master' });
    localStorage.setItem(MODE_KEY, 'edit');      // who shares the folder keeps the master; others view it until they choose to edit
    paintWhere();
    if (!(await editorLock(dir))) {
      const t = toast(tx('Guard the master with an editor password, so only editors change it.'), 'warn', false, 'guard-master');
      t.id = 'pw-hint';
      if (!t.querySelector('#pw-hint-set')) t.querySelector('span').after(h('button', { class: 'btn small primary', id: 'pw-hint-set', onclick: () => { t.remove(); unlockEditor(dir); } }, tx('Set a password')));
    }
    paintStatus(tx`Saved to the shared folder "${dir.name}" at ${new Date(data.saved).toLocaleTimeString(locale())}.`, 'ok', [], tx`Saved ${hm(data.saved)}`);
    return { name: dir.name, ...r };
  }

  /** Take what lies in the shared folder. @param dir a folder handle, or null to ask for one */
  async function openShared(say, dir = null, { confirmed = false, main = null, view = 'master' } = {}) {
    if (!dir) {
      // read and write: every change made here is saved back into the folder (see the auto-save below)
      try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'planner-shared' }); } catch (ex) { if (ex.name !== 'AbortError') toast(tx`The folder could not be opened: ${ex.message}`, 'bad'); return false; }
    } else if (!(await unlock(dir, 'read'))) { toast(tx('The browser did not let the app read the folder.'), 'bad'); return false; }
    const entries = await entriesOf(dir);
    if (!entries.length) { toast(tx`This folder holds nothing shared yet: the file ${B.BACKUP_FILE} is missing. Is the folder synced to this computer?`, 'bad'); return false; }
    if (main) {      // a personal copy instead of the master: the pictures still come from the folder
      const i = entries.findIndex((e) => e.name === B.BACKUP_FILE);
      if (i >= 0) entries.splice(i, 1);
      entries.push({ name: B.BACKUP_FILE, size: main.size, getFile: async () => main });
    }
    entries.confirmed = confirmed;
    entries.shared = dir.name;
    restoring = true;
    let saved;
    try { saved = await restore(entries, say); } finally { setTimeout(() => { restoring = false; }, 1500); }
    if (saved === false) return false;
    const prev = await shared();
    // the master's time is what a later save compares with; a copy keeps its own time
    await remember({ handle: dir, name: dir.name, role: 'open', saved: main ? (prev?.saved || '') : saved, view, ...(main ? { copySaved: saved } : {}) });
    paintStatus(main ? tx`Your own copy in "${dir.name}" is open.` : tx`Shared folder "${dir.name}": up to date`);
    paintWhere();
    return true;
  }

  // ---- view and editor modes: the master in the shared folder is what all see; a viewer's changes go to a copy of their own ----
  const MODE_KEY = 'planner-mode', USERS_DIR = 'users';
  const mode = () => (localStorage.getItem(MODE_KEY) === 'edit' ? 'edit' : 'view');
  const meName = () => String(app.myName?.() || '').trim();
  // without a name, each browser gets a name of its own, so two colleagues without names never write the same file
  const anonName = () => { let n = localStorage.getItem('planner-copyid'); if (!n) { n = `unnamed-${Math.random().toString(36).slice(2, 6)}`; localStorage.setItem('planner-copyid', n); } return n; };
  const copyName = () => `${(meName() || anonName()).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60)}.json`;
  /** Start a copy of one's own in users/ of the shared folder on purpose: asks the name first when none is set. */
  async function startCopy() {
    const sh = await shared();
    if (!sh?.handle) { open(); return; }
    if (!meName() && app.askName) { const n = await app.askName(); if (n === null) return; }
    if (!(await unlock(sh.handle, 'readwrite'))) { toast(tx`The folder "${sh.name}" may not be written to.`, 'bad'); return; }
    if (mode() === 'edit') setMode('view');
    master = idsOf(S().ws);
    await saveCopy(sh);
    toast(tx`Your own copy is ${USERS_DIR}/${copyName()} in "${sh.name}". Plan freely: the master is not changed, and an editor can take your layers into it.`, 'ok', true);
  }
  async function copyFile(dir) {
    try { return await (await (await dir.getDirectoryHandle(USERS_DIR)).getFileHandle(copyName())).getFile(); } catch { return null; }
  }
  /** A viewer's change: everything is written to users/<name>.json; the master is not touched. */
  async function saveCopy(sh) {
    if (writing) { lastChange = Date.now(); return; }
    writing = true;
    const started = Date.now();
    try {
      paintStatus(tx`Saving to your own copy in "${sh.name}"…`);
      const content = await text(() => {}), data = JSON.parse(content);
      await copyPictures(sh.handle, data.images, sorted(), () => {}, true);      // a picture added by a viewer lies by the others
      await writeText(await sh.handle.getDirectoryHandle(USERS_DIR, { create: true }), copyName(), content);
      setTimeout(() => afterWrite(started));
      await remember({ ...sh, view: 'copy', copySaved: data.saved });
      paintStatus(tx`Saved to your own copy (${USERS_DIR}/${copyName()}) at ${new Date(data.saved).toLocaleTimeString(locale())}. The master is unchanged.`, 'ok', [], tx`Saved ${hm(data.saved)}`);
      paintWhere();
    } catch (ex) {
      paintStatus(tx`Could not save your copy: ${ex.message}`, 'bad', [h('button', { class: 'btn small', id: 'shared-retry', onclick: () => syncNow(true) }, tx('Try again'))]);
    } finally { writing = false; refreshFolder(); }
  }
  /** Show the master; a copy of your own stays where it is, to come back to. */
  async function viewMaster() {
    const sh = await shared();
    if (!sh?.handle) return false;
    clearTimeout(timer);
    if (mode() === 'view' && sh.view === 'copy') await saveCopy(sh);
    return openShared(() => {}, sh.handle, { confirmed: true });
  }
  async function openMyCopy() {
    const sh = await shared();
    if (!sh?.handle || !(await unlock(sh.handle, 'read'))) return false;
    const f = await copyFile(sh.handle);
    if (!f) { toast(tx('You have no copy of your own yet: it starts with your first change while viewing.'), 'warn'); return false; }
    return openShared(() => {}, sh.handle, { confirmed: true, main: f, view: 'copy' });
  }
  // ---- the editor password: the master is changed only by those who know it ---------------------------------------
  // A page that runs in the browser cannot keep a secret from someone who edits the files by hand: the password stops
  // edits through the planner, and sharing the folder read-only with viewers in OneDrive stops the rest.
  const EDITOR_FILE = 'editor.json', EDITING_FILE = 'editing.json', UNLOCK_KEY = 'planner-editor-key', EDITING_FRESH = 5 * 60 * 1000;
  const readJson = async (dir, name) => { try { return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text()); } catch { return null; } };
  const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  async function hashOf(password, salt, iterations = 150000) {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations }, key, 256));
  }
  /** The password lock of the folder, or null when none is set. */
  const editorLock = async (dir) => { const l = await readJson(dir, EDITOR_FILE); return l?.hash && l?.salt ? l : null; };
  const unlocked = (lock) => !lock || localStorage.getItem(UNLOCK_KEY) === lock.hash;
  async function setPassword(dir, password) {
    const salt = hex(crypto.getRandomValues(new Uint8Array(16))), iterations = 150000, hash = await hashOf(password, salt, iterations);
    await writeText(dir, EDITOR_FILE, JSON.stringify({ salt, iterations, hash, set: new Date().toISOString(), by: meName() || '' }, null, 1));
    localStorage.setItem(UNLOCK_KEY, hash);
  }
  /** Ask for the password (or, when none is set, have one set). Call from a tap. */
  async function unlockEditor(dir) {
    const lock = await editorLock(dir);
    if (lock) {
      if (unlocked(lock)) return true;
      const pw = await app.askPassword?.(tx('Editor password'), { note: tx('Only editors with the password change the master. Ask the person who looks after the shared folder for it.') });
      if (pw == null) return false;
      if ((await hashOf(pw, lock.salt, lock.iterations || 150000)) !== lock.hash) { toast(tx('That is not the editor password: the master stays read only.'), 'bad'); return false; }
      localStorage.setItem(UNLOCK_KEY, lock.hash);
      return true;
    }
    const pw = await app.askPassword?.(tx('Set an editor password'), { twice: true, note: tx('The master has no password yet. Set one now: from then on, anyone who wants to edit the master is asked for it. For full protection, also share the folder read-only with viewers in OneDrive.') });
    if (!pw) return false;
    if (!(await unlock(dir, 'readwrite'))) { toast(tx('The folder may not be written to, so no password could be set.'), 'bad'); return false; }
    await setPassword(dir, pw);
    toast(tx('The editor password is set. Tell it only to those who may change the master.'), 'ok', true);
    return true;
  }
  async function changePassword() {
    const sh = await shared();
    if (!sh?.handle || mode() !== 'edit' || !(await unlock(sh.handle, 'readwrite'))) return;
    const pw = await app.askPassword?.(tx('New editor password'), { twice: true, note: tx('Editors who knew the old one are asked for the new one next time.') });
    if (!pw) return;
    await setPassword(sh.handle, pw);
    toast(tx('The editor password is changed.'), 'ok');
  }
  /** Say in the folder who edits the master just now, so a second editor knows before starting. */
  async function markEditing(dir, on = true) {
    try { if ((await dir.queryPermission({ mode: 'readwrite' })) !== 'granted') return; await writeText(dir, EDITING_FILE, JSON.stringify({ by: meName() || anonName(), at: on ? new Date().toISOString() : '' })); } catch { /* only a hint */ }
  }
  async function otherEditor(dir) {
    const e = await readJson(dir, EDITING_FILE);
    if (!e?.at || e.by === (meName() || anonName())) return null;
    return Date.now() - Date.parse(e.at) < EDITING_FRESH ? e : null;
  }

  async function setMode(next) {
    const sh = await shared();
    if (next === mode()) return;
    if (next === 'edit') {
      const other = sh?.handle ? await otherEditor(sh.handle) : null;
      const busy = other ? tx` ${other.by} is editing the master too (last seen ${new Date(other.at).toLocaleTimeString(locale())}): two editors at once can overwrite each other's changes.` : '';
      if (!(await confirmSheet(tx('Edit the master?'), tx`Every change is then saved into the master in "${sh?.name || tx('the shared folder')}" that everyone sees.${busy} ${sh?.view === 'copy' ? tx('Your own copy stays as it is; the master is shown now. Take layers from your copy with Copies of colleagues.') : ''}`, tx('Edit the master')))) return;
      if (sh?.handle && !(await unlockEditor(sh.handle))) return;
      clearTimeout(timer);
      if (sh?.view === 'copy') await saveCopy(sh);
      localStorage.setItem(MODE_KEY, 'edit');
      if (sh?.handle) { await openShared(() => {}, sh.handle, { confirmed: true }); markEditing(sh.handle); }
    } else {
      localStorage.setItem(MODE_KEY, 'view');
      if (sh?.handle) markEditing(sh.handle, false);
    }
    paintWhere();
    toast(next === 'edit' ? tx('Editor mode: changes go into the master.') : tx('View mode: the master is read only here. Start your own copy to plan.'));
  }
  /** The copies colleagues keep in users/: a field or layer from one can be taken into the master. */
  async function copiesSheet() {
    const sh = await shared();
    if (!sh?.handle || !(await unlock(sh.handle, 'read'))) return;
    const list = [];
    try {
      for await (const [n, x] of (await sh.handle.getDirectoryHandle(USERS_DIR)).entries()) {
        if (x.kind !== 'file' || !/\.json$/i.test(n)) continue;
        try { const f = await x.getFile(); list.push({ name: n.replace(/\.json$/i, ''), parsed: B.parseBackup(await f.text()), mine: n === copyName() }); } catch { /* not a copy */ }
      }
    } catch { /* no copies yet */ }
    const when = (t) => (t ? new Date(t).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '');
    const sheet = openSheet({ title: tx('Copies of colleagues'), body: [
      h('p', { class: 'muted' }, list.length ? tx`Each person who changes something while viewing has a copy in ${USERS_DIR}/. Open one to take fields from it into the master${mode() === 'edit' ? '' : tx(' (in editor mode)')}.` : tx('Nobody has a copy of their own yet.')),
      h('p', { class: 'muted', id: 'copies-how' }, tx`How a colleague makes one: open this shared folder (Add, Backup and restore, Open a shared folder), set their name in Settings, then tap the label at the top and choose Start my own copy. Any change they make while viewing the master also starts it. It is saved as ${USERS_DIR}/<their name>.json and shows up here.`),
      ...(mode() === 'view' && !list.some((c) => c.mine) ? [h('button', { class: 'btn', id: 'copies-start', onclick: () => { sheet.close(); startCopy(); } }, tx('Start my own copy'))] : []),
      ...list.map((c) => h('button', { class: 'choice', 'data-copy': c.name, onclick: () => { sheet.close(); takeSheet(c); } },
        h('span', {}, h('div', {}, `${c.name}${c.mine ? tx(' (you)') : ''}`), h('div', { class: 'sub' }, `${tx`Saved ${when(c.parsed.saved)} · ${Object.keys(c.parsed.workspace.fields).length} layers`}${c.parsed.basedOn ? tx` · sent from a phone or tablet, from the master of ${when(c.parsed.basedOn)}` : ''}`))))] });
  }
  async function takeSheet(c) {
    const ws = c.parsed.workspace, boxes = [];
    // what in the copy is new or changed against the master as it lies in the folder now
    let states = {};
    try { states = copyAgainstMaster(c.parsed, B.parseBackup(await (await (await (await shared()).handle.getFileHandle(B.BACKUP_FILE)).getFile()).text())); } catch { /* no master to compare with: all are offered */ }
    const TAGS = { new: tx('New'), changed: tx('Changed in the copy'), older: tx('Changed since in the master'), same: tx('The same as the master'), both: tx('Changed in both') };
    const showAll = h('button', { class: 'chip', id: 'take-all', 'aria-pressed': 'false', onclick: () => { const on = showAll.getAttribute('aria-pressed') !== 'true'; showAll.setAttribute('aria-pressed', String(on)); paint(); } }, tx('Show the unchanged too'));
    const list = h('div', { id: 'take-list' });
    const body = [h('p', { class: 'muted' }, tx('Only the layers that are new in the copy, or changed there since the master, are shown. A new one goes into the season of the same name; a changed one replaces the master\'s layer. The copy is not changed.')), showAll, list];
    function paint() {
      const all = showAll.getAttribute('aria-pressed') === 'true', kids = [];
      boxes.length = 0;
      for (const g of ws.groups) {
        const ids = g.fields.filter((id) => ws.fields[id] && (all || ['new', 'changed', 'both'].includes(states[id]?.state || 'new')));
        if (!ids.length) continue;
        kids.push(h('h3', {}, g.name));
        for (const id of ids) {
          const st = states[id]?.state || 'new', box = h('input', { type: 'checkbox', 'data-field': id, 'data-state': st });
          boxes.push(box);
          kids.push(h('label', { class: 'checkrow' }, box, ` ${ws.fields[id].name} `, h('span', { class: `tag take-${st}` }, TAGS[st])));
        }
      }
      if (!kids.length) kids.push(h('p', { class: 'muted', id: 'take-none' }, tx('Nothing in this copy is new or changed against the master.')));
      list.replaceChildren(...kids);
    }
    paint();
    const go = h('button', { class: 'btn primary', id: 'take-go', onclick: async () => {
      const picked = boxes.filter((b) => b.checked);
      if (!picked.length) return;
      if (mode() !== 'edit') { await setMode('edit'); if (mode() !== 'edit') return; }
      sheet.close();
      const replace = picked.filter((b) => ['changed', 'both', 'older', 'same'].includes(b.dataset.state) && states[b.dataset.field]?.master).map((b) => [b.dataset.field, states[b.dataset.field].master]);
      const add = picked.filter((b) => !replace.some(([id]) => id === b.dataset.field)).map((b) => b.dataset.field);
      const n = (add.length ? await app.takeFields(c.parsed, add) : 0) + (replace.length ? await app.replaceFields(c.parsed, replace) : 0);
      toast(tx`${n} layer${n === 1 ? '' : 's'} from the copy of ${c.name} put into the master.`);
    } }, tx('Put into the master'));
    const sheet = openSheet({ title: tx`The copy of ${c.name}`, body, foot: [go] });
  }
  // ---- a phone or tablet: no folder can be opened there, so the master comes as a file and the changes go back as one ----
  // The phone's file is a copy like those in users/, and says which master it started from (basedOn): an editor on a
  // computer takes it in under Copies of colleagues, and a layer that the master changed too since then is shown as a clash.
  const PHONE_KEY = 'planner-phone-master';
  const phoneMaster = () => { try { return JSON.parse(localStorage.getItem(PHONE_KEY) || 'null'); } catch { return null; } };
  async function openMasterFile(file, say = () => {}) {
    let parsed;
    try { parsed = B.parseBackup(await file.text()); } catch (ex) { toast(`${file.name}: ${ex.message}`, 'bad'); return false; }
    const saved = await restoreChosen([file], say);
    if (saved === false) return false;
    // one's own copy that was sent before goes on from the master it started from
    localStorage.setItem(PHONE_KEY, JSON.stringify({ saved: parsed.basedOn || saved || parsed.saved || '', file: file.name }));
    paintWhere();
    toast(tx('Plan here: your changes stay on this device until you send them under Backup and restore. The master is not changed.'), 'ok');
    return true;
  }
  async function sendChanges(say = () => {}) {
    const pm = phoneMaster();
    if (!pm) return false;
    if (!meName() && app.askName) { const n = await app.askName(); if (n === null) return false; }
    const data = JSON.parse(await text(say));
    data.basedOn = pm.saved;
    const name = copyName(), body = JSON.stringify(data);
    let sent = false;
    try {
      const file = new File([body], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); sent = true; }
    } catch (ex) { if (ex.name === 'AbortError') return false; }
    if (!sent) download(name, body, 'application/json');
    say(tx`${name} is ready${sent ? '' : tx(' in your downloads')}. Put it into the folder ${USERS_DIR} of the shared folder: in the OneDrive app open the shared folder, then ${USERS_DIR}, and upload the file (replace your older one). An editor then sees it under Copies of colleagues.`);
    return true;
  }

  /** Always at the top: where the work is saved now, and whether it is the master or a copy. */
  const whereBtn = h('button', { class: 'wherepill', id: 'where-pill', onclick: () => whereMenu() });
  document.querySelector('header.top .title')?.after(whereBtn);
  async function paintWhere() {
    const sh0 = await shared();
    if (sh0?.handle && mode() === 'edit') {
      try { if ((await sh0.handle.queryPermission({ mode: 'read' })) === 'granted' && !unlocked(await editorLock(sh0.handle))) { localStorage.setItem(MODE_KEY, 'view'); toast(tx('The editor password of the master was set or changed: you view the master now. Choose Edit the master to enter it.'), 'warn', true); } } catch { /* not readable now */ }
    }
    const sh = await shared(), m = mode();
    known = sh; app.onRole?.(); loadMaster();
    const pm = !sh?.handle ? phoneMaster() : null;
    const [label, tip, kind] = pm ? [tx('Copy on this device'), tx`Opened from the master saved ${String(pm.saved).slice(0, 16).replace('T', ' ')}. Your changes stay on this device until you send them under Backup and restore.`, 'copy']
      : !sh?.handle ? [tx('This browser'), tx('Saved in this browser only. Share to a folder under Backup and restore to work with colleagues.'), 'local']
      : m === 'edit' ? [tx('Editing master'), tx`Editor mode: every change is saved into the master in "${sh.name}", for everyone.`, 'edit']
        : sh.view === 'copy' ? [tx('My copy'), tx`View mode: your changes are saved in "${sh.name}/${USERS_DIR}/${copyName()}". The master is unchanged.`, 'copy']
          : [tx('Master (view)'), tx`Viewing the master in "${sh.name}": read only. Start your own copy to plan, or edit the master as an editor.`, 'view'];
    whereBtn.textContent = label;
    whereBtn.title = tip;
    whereBtn.setAttribute('aria-label', tip);
    whereBtn.dataset.kind = kind;
    refreshFolder();
  }
  async function whereMenu() {
    const sh = await shared(), m = mode();
    if (!sh?.handle) { open(); return; }
    const has = !!(await copyFile(sh.handle).catch(() => null));
    const key = await app.ask(tx`Shared folder "${sh.name}"`, [
      { head: m === 'edit' ? tx('Editor mode: changes go into the master') : sh.view === 'copy' ? tx('View mode: you see your own copy') : tx('View mode: you see the master') },
      ...(m === 'view' && sh.view === 'copy' ? [{ key: 'master', icon: 'open', label: tx('View the master'), sub: tx('Your copy is kept; come back to it with Open my copy') }] : []),
      ...(m === 'view' && sh.view !== 'copy' && has ? [{ key: 'mine', icon: 'open', label: tx('Open my copy'), sub: `${USERS_DIR}/${copyName()}` }] : []),
      ...(m === 'view' && sh.view !== 'copy' && !has ? [{ key: 'start', icon: 'pencil', label: tx('Start my own copy…'), sub: tx`To plan without changing the master: saved as ${USERS_DIR}/${meName() ? copyName() : '<your name>.json'}, and colleagues see it under Copies of colleagues` }] : []),
      ...(m === 'edit' ? [{ key: 'password', icon: 'settings', label: tx('Editor password…'), sub: tx('Change the password that guards the master') }] : []),
      m === 'edit' ? { key: 'view', label: tx('Back to view mode'), sub: tx('The master is then read only here; plan in a copy of your own') } : { key: 'edit', icon: 'pencil', label: tx('Edit the master…'), sub: tx('Changes are saved into the master that everyone sees') },
      { key: 'copies', label: tx('Copies of colleagues…'), sub: tx('Take fields from a copy into the master') },
      { key: 'versions', label: tx('Earlier versions…'), sub: tx('Dated copies of the master') },
      { key: 'backup', label: tx('Backup and restore…') },
    ]);
    if (key === 'master') viewMaster();
    else if (key === 'mine') openMyCopy();
    else if (key === 'start') startCopy();
    else if (key === 'password') changePassword();
    else if (key === 'edit' || key === 'view') setMode(key);
    else if (key === 'copies') copiesSheet();
    else if (key === 'versions') versionsSheet();
    else if (key === 'backup') open();
  }

  // ---- after a reload: the browser wants leave again to read files; one leave for the folder reconnects them all ----------
  const LASTDIR_KEY = 'backup-lastdir';
  const needing = () => S().images.filter((r) => (r.status === 'missing' || r.status === 'locked') && !r.preview && !r.light);
  async function foldersToTry() {
    const out = [], sh = await shared(), last = (await dbGet('kv', LASTDIR_KEY).catch(() => null))?.value;
    if (sh?.handle) out.push(sh.handle);
    if (last && !(sh?.handle && (await sh.handle.isSameEntry?.(last).catch(() => false)))) out.push(last);
    return out;
  }
  /** Find the pictures that wait for their file in the folders the app knows. `fromTap`: may ask for leave. @returns how many came back */
  async function reconnect(fromTap = false) {
    let n = 0;
    for (const dir of await foldersToTry()) {
      if (!needing().length) break;
      let ok = false;
      try { ok = (await dir.queryPermission({ mode: 'read' })) === 'granted' || (fromTap && (await dir.requestPermission({ mode: 'read' })) === 'granted'); } catch { ok = false; }
      if (!ok) continue;
      let entries = [];
      try { entries = await entriesOf(dir); } catch { continue; }
      const base = (p) => String(p || '').split('/').pop().toLowerCase();
      const add = [];
      for (const r of needing()) {
        const e = entries.find((x) => x.size === r.size && (x.name.toLowerCase() === r.name.toLowerCase() || x.name.toLowerCase() === base(r.where)));
        if (e) add.push({ file: await e.getFile(), handle: e.handle || null, where: `${dir.name}/${B.IMAGE_DIR}/${e.name}` });
      }
      if (add.length) { await images.add(add, null, { quiet: true }); n += add.length; }
      await images.tidyDoubles({ safe: true });
    }
    return n;
  }
  /** At the start: reconnect what can be without asking; for the rest, one button asks for leave to read the folder. */
  async function checkReconnect() {
    // one file listed twice by a version before 0.72 (picked, and read again from the folder): the entry that waits goes
    const tidied = await images.tidyDoubles({ safe: true });
    if (tidied) toast(tx`${tidied} orthomosaic${tidied === 1 ? ' was' : 's were'} listed twice: the second entry left the list. Your files are not touched.`, '', false, 'doubles');
    if (!canFolder() || !needing().length) return;
    const got = await reconnect(false);
    const left = needing().length, dirs = await foldersToTry();
    if (!left || !dirs.length) { if (got) paintStatus(tx`${got} orthomosaic${got === 1 ? '' : 's'} read again from the folder.`, 'ok', [], tx('Orthos read')); return; }
    paintStatus(tx`${left} orthomosaic${left === 1 ? ' is' : 's are'} read from the folder "${dirs[0].name}". After a reload the browser asks once more.`, 'warn', [
      h('button', { class: 'btn small primary', id: 'reconnect-folder', onclick: async () => {
        const n = await reconnect(true), still = needing().length;
        paintStatus(still ? tx`${n} read again; ${still} not found in the folder: choose those files in their menu.` : tx`All ${n} orthomosaic${n === 1 ? '' : 's'} read again from the folder.`, still ? 'warn' : 'ok', [], still ? tx`${still} orthos missing` : tx('Orthos read'));
      } }, tx('Allow the folder'))], tx('Orthos need leave'));
    showPop();
  }

  // ---- full or light pictures on this computer ----------------------------------------------------------------------
  /** 'light': pictures come from their prepared levels (half resolution and less) and the .tif files are never opened. */
  const quality = () => (localStorage.getItem('planner-quality') === 'light' ? 'light' : 'full');
  /** Backup entries paired with the prepared levels that came for them (matched by the file name in the backup). */
  function lightLevels(saved, levels = [], where = '') {
    const by = new Map(levels.map((l) => [l.name.toLowerCase(), l.files]));
    return saved.map((s) => { const f = String(s.file || s.name).split('/').pop(); return { saved: s, files: by.get(f.toLowerCase()), where: `${where ? `${where}/` : ''}${B.IMAGE_DIR}/${B.LEVELS_DIR}/${f}` }; }).filter((x) => x.files);
  }

  /** Full or light pictures on this computer: asked once here, used by every restore and shared folder. */
  function qualityRow() {
    const row = h('div', { class: 'bk-quality', id: 'bk-quality' });
    const paint = () => {
      const q = quality(), btn = (k, label, title) => h('button', { class: `chip${q === k ? ' on' : ''}`, id: `bk-q-${k}`, 'aria-pressed': String(q === k), title, onclick: () => { localStorage.setItem('planner-quality', k); paint(); } }, label);
      row.replaceChildren(h('div', { class: 'lab' }, tx('Orthomosaics on this computer')),
        h('div', { class: 'row' }, btn('full', tx('Full quality'), tx('Read each .tif file at full resolution')), btn('light', tx('Light'), tx('Half resolution and less, from the prepared levels; the .tif files are not opened, so OneDrive can keep them online only'))),
        h('p', { class: 'muted' }, q === 'light' ? tx('When you restore or open a shared folder, pictures come from images/prepared and the .tif files are not opened. In OneDrive, set images/prepared to Always keep on this device. A picture\'s menu has Use full quality.') : tx('Restores read the .tif files. Light saves space: only images/prepared is needed on this computer.')),
        h('p', { class: 'muted' }, tx('Kept for this browser only; colleagues choose for themselves. It counts for pictures opened from now on: those on the map now stay as they are.')));
    };
    paint();
    return row;
  }

  // ---- pictures still on their way: a synced folder (OneDrive, Teams) may get them after the backup file -----------
  const WAIT_KEY = 'backup-waiting';
  /** Remember the pictures of a restore that were not in the folder yet; they are looked for until they are there. */
  async function waitFor(dir, records, light = false) {
    const list = records.map((r) => ({ ...r, preview: undefined, file: String(r.file || r.name).split('/').pop() }));
    await dbPut('kv', { id: WAIT_KEY, value: list.length ? { dir, list, light } : null }).catch(() => {});
  }
  let looking = false;
  /** Look in the folder for pictures still on their way; a picture is taken once it has its full size. */
  async function lookForPictures() {
    if (looking || restoring) return;
    looking = true;
    try {
      const w = (await dbGet('kv', WAIT_KEY).catch(() => null))?.value;
      if (!w?.dir || !w.list?.length) return;
      if ((await w.dir.queryPermission({ mode: 'read' })) !== 'granted') return;
      let im;
      try { im = await w.dir.getDirectoryHandle(B.IMAGE_DIR); } catch { return; }
      const here = new Set(S().images.filter((r) => r.status === 'ready' && !r.preview && (w.light || !r.light)).map((r) => `${String(r.name).toLowerCase()}|${r.size}`));
      const left = [], came = [];
      if (w.light) {        // light: the prepared levels are what is waited for, complete with their meta.json
        let prep = null;
        try { prep = await im.getDirectoryHandle(B.LEVELS_DIR); } catch { /* none yet */ }
        const levels = [];
        for (const m of w.list) {
          if (here.has(`${m.name.toLowerCase()}|${m.size}`)) continue;
          let files = null;
          try { const d = await prep.getDirectoryHandle(m.file); files = []; for await (const [name, hd] of d.entries()) if (hd.kind === 'file') files.push({ name, getFile: () => hd.getFile() }); } catch { files = null; }
          if (files?.some((f) => f.name === 'meta.json')) levels.push({ name: m.file, files }); else left.push(m);
        }
        const got = levels.length ? await images.addLight(lightLevels(w.list.filter((m) => levels.some((l) => l.name === m.file)), levels, w.dir.name)) : 0;
        const missed = w.list.filter((m) => levels.some((l) => l.name === m.file) && !S().images.some((r) => r.light && r.name === m.name && r.size === m.size));
        await dbPut('kv', { id: WAIT_KEY, value: left.length + missed.length ? { ...w, list: [...left, ...missed] } : null }).catch(() => {});
        if (got) { await images.restoreSettings(w.list); toast(tx`${got === 1 ? tx('A picture has') : tx`${got} pictures have`} arrived in the folder and ${got === 1 ? 'is' : 'are'} on the map, light.${left.length ? tx` Still on the way: ${left.length}.` : ''}`, '', false, 'arrived'); }
        return;
      }
      for (const m of w.list) {
        if (here.has(`${m.name.toLowerCase()}|${m.size}`)) continue;
        let fh = null, f = null;
        try { fh = await im.getFileHandle(m.file); f = await fh.getFile(); } catch { /* not there yet */ }
        if (f && f.size === m.size) came.push({ m, file: f, handle: fh }); else left.push(m);
      }
      if (!came.length && left.length === w.list.length) return;
      await dbPut('kv', { id: WAIT_KEY, value: left.length ? { dir: w.dir, list: left } : null }).catch(() => {});
      if (!came.length) return;
      await images.add(came.map((c) => ({ file: c.file, handle: c.handle, where: `${w.dir.name}/${B.IMAGE_DIR}/${c.m.file}` })), null, { quiet: true });
      await images.restoreSettings(came.map((c) => c.m));
      await images.tidyDoubles({ safe: true });
      const names = came.map((c) => c.m.name);
      toast(tx`${names.length === 1 ? tx`${names[0]} has` : tx`${names.length} pictures have`} arrived in the folder and ${names.length === 1 ? 'is' : 'are'} now on the map at full resolution.${left.length ? tx` Still on the way: ${left.length}.` : ''}`, '', false, 'arrived');
    } catch { /* the folder is not there just now */ } finally { looking = false; }
  }
  setInterval(lookForPictures, 30000);
  window.addEventListener('focus', () => lookForPictures());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lookForPictures(); });

  // ---- auto-save: every change made here goes into the shared folder a few seconds later ----------------------
  // Before writing, the folder is read: when a colleague saved there after the version this page has, nothing is
  // overwritten; the user chooses between taking their version and putting this one over it.
  let restoring = false, timer = 0, writing = false, stopped = '', lastChange = 0;
  // a change made while a save runs is not in what that save wrote: it is saved once that save is done
  const afterWrite = (started) => { if (lastChange > started) changed(); else app.onSaved?.(); };
  // How saving into the shared folder goes: a short word beside the label at the top ("Saved 09:38"), never over the map.
  // A tap on it shows the whole message and its buttons just under it; a problem that needs an answer opens that by itself.
  const chip = h('button', { class: 'savechip', id: 'save-chip', type: 'button', hidden: true, 'aria-expanded': 'false', 'aria-controls': 'shared-status', onclick: () => (status.hidden ? showPop() : hidePop()) });
  const status = h('div', { class: 'sharedstatus', id: 'shared-status', hidden: true, role: 'status' });
  whereBtn.after(chip);
  document.body.append(status);
  function placePop() {
    const r = chip.getBoundingClientRect(), w = Math.min(420, innerWidth - 16);
    status.style.width = `${w}px`;
    status.style.top = `${Math.round(r.bottom + 6)}px`;
    status.style.left = `${Math.round(Math.max(8, Math.min(r.left, innerWidth - w - 8)))}px`;
  }
  function showPop() { if (chip.hidden) return; status.hidden = false; chip.setAttribute('aria-expanded', 'true'); placePop(); }
  function hidePop() { status.hidden = true; chip.setAttribute('aria-expanded', 'false'); }
  document.addEventListener('pointerdown', (e) => { if (!status.hidden && !status.contains(e.target) && !chip.contains(e.target)) hidePop(); });
  window.addEventListener('resize', () => { if (!status.hidden) placePop(); });
  const hm = (t) => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  /** The few words on the chip for a message, unless the caller gives them. */
  const shortOf = (text, kind) => (/^Saving/.test(text) ? tx('Saving…') : kind === 'bad' ? tx('Not saved') : kind === 'warn' ? tx('Needs a look') : tx('Up to date'));
  function paintStatus(text, kind = '', buttons = [], short = '') {
    status.className = `sharedstatus ${kind}`;
    status.replaceChildren(h('span', {}, text), h('button', { class: 'iconbtn', 'aria-label': tx('Close'), onclick: hidePop }, '✕'), ...(buttons.length ? [h('div', { class: 'row' }, ...buttons)] : []));
    chip.className = `savechip ${kind}`;
    chip.textContent = short || shortOf(text, kind);
    chip.title = text;
    chip.hidden = !text;
    if (!text) hidePop();
    else if (kind === 'bad') showPop();            // it needs an answer: shown at once, under the chip
    else if (!status.hidden) placePop();
  }
  /** Something changed here: save it into the shared folder soon. */
  function changed(byPictures = false) {
    // pictures listed by a restore are not a change; a change by the person always counts, even just after one
    if ((byPictures && restoring) || !canFolder() || role() === 'view') return;     // viewing the master changes nothing
    lastChange = Date.now();
    clearTimeout(timer);
    timer = setTimeout(() => { syncNow(false); }, 4000);
  }
  async function syncNow(fromTap) {
    const sh = await shared();
    if (!sh?.handle) return;
    if (writing) { lastChange = Date.now(); return; }      // saved again as soon as the save that runs now is done
    if (stopped && !fromTap) return;
    let ok = false;
    try { ok = (await sh.handle.queryPermission({ mode: 'readwrite' })) === 'granted' || (fromTap && (await sh.handle.requestPermission({ mode: 'readwrite' })) === 'granted'); } catch { ok = false; }
    if (!ok) {
      paintStatus(tx`Changes are not yet saved to the shared folder "${sh.name}".`, 'warn', [h('button', { class: 'btn small', id: 'shared-allow', onclick: () => syncNow(true) }, tx('Save them now'))], tx('Not saved'));
      return;
    }
    if (mode() === 'view') { if (sh.view === 'copy') await saveCopy(sh); return; }
    if (!unlocked(await editorLock(sh.handle))) { localStorage.setItem(MODE_KEY, 'view'); paintWhere(); paintStatus(tx('The master has an editor password that this browser does not know: nothing was saved into it. Choose Edit the master and give the password.'), 'bad'); return; }
    writing = true;
    const started = Date.now();
    try {
      const there = await savedIn(sh.handle);
      if (there && B.newerThan(there, sh.saved) && fromTap !== 'mine') {
        stopped = 'newer';
        paintStatus(tx`A colleague saved a newer version in "${sh.name}" (${there.slice(0, 16).replace('T', ' ')}). Your changes here are not saved there yet.`, 'bad', [
          h('button', { class: 'btn small', id: 'shared-take', onclick: async () => { stopped = ''; if (await openShared(() => {}, sh.handle)) paintStatus(tx`Shared folder "${sh.name}": up to date`); } }, tx('Take theirs')),
          h('button', { class: 'btn small', id: 'shared-mine', title: tx('Put this version over theirs; their changes since then are lost'), onclick: () => { stopped = ''; writing = false; syncNow('mine'); } }, tx('Keep mine'))]);
        return;
      }
      stopped = '';
      paintStatus(tx`Saving to the shared folder "${sh.name}"…`);
      if (there && fromTap === 'mine') {     // their version is put over: a dated copy of it stays in history/
        try { await snapshot(sh.handle, await (await (await sh.handle.getFileHandle(B.BACKUP_FILE)).getFile()).text(), 'replaced', true); } catch { /* nothing there to keep */ }
      }
      const content = await text(() => {}), data = JSON.parse(content);
      const r = await copyPictures(sh.handle, data.images, sorted(), () => {}, true);
      await writeText(sh.handle, B.BACKUP_FILE, content);
      setTimeout(() => afterWrite(started));
      markEditing(sh.handle);
      await snapshot(sh.handle, content);
      await remember({ ...sh, saved: data.saved });
      const lightOnly = r.lightOnly.length ? tx` Only light here, the full .tif is not in the folder: ${r.lightOnly.join(', ')}. Add the .tif files with Add, Orthomosaics to copy them in.` : '';
      paintStatus(tx`Saved to the shared folder "${sh.name}" at ${new Date(data.saved).toLocaleTimeString(locale())}.${notCopied(r.unread)}${r.skipped.length > r.unread.length ? tx` Could not be copied: ${r.skipped.filter((n) => !r.unread.some((x) => x.name === n)).join(', ')}.` : ''}${lightOnly}`,
        r.skipped.length || lightOnly ? 'warn' : 'ok', fetchButtons(r.unread), tx`Saved ${hm(data.saved)}${r.skipped.length || lightOnly ? tx` · ${r.skipped.length + r.lightOnly.length} not copied` : ''}`);
    } catch (ex) {
      paintStatus(tx`Could not save to the shared folder: ${ex.message}`, 'bad', [h('button', { class: 'btn small', id: 'shared-retry', onclick: () => syncNow(true) }, tx('Try again'))]);
    } finally { writing = false; refreshFolder(); }
  }
  /**
   * A picture of the workspace that is not in images/ of the shared folder yet, and whose .tif this browser cannot read now:
   * after a reload the browser asks before it reads a file again, or the file was moved, renamed or changed. Colleagues
   * cannot see it until it is copied in. Its menu, or the button here, gets the file; the next save copies it.
   */
  const notCopied = (unread) => (!unread.length ? '' : tx` Not in the shared folder yet, because this browser cannot read the file now: ${unread.map((x) => x.name).join(', ')}. ${unread.length === 1 ? tx('Allow it or choose the file') : tx('Allow them or choose the files')} (the .tif on your computer): it is then copied in, and colleagues see it too.`);
  function fetchButtons(unread) {
    return unread.slice(0, 3).map((rec, i) => {
      const r = S().images.find((x) => x.id === rec.id) || rec, locked = r.status === 'locked';
      const short = r.name.length > 26 ? `${r.name.slice(0, 12)}…${r.name.slice(-11)}` : r.name;
      const label = unread.length > 1 ? `${locked ? tx('Allow') : tx('Choose')} ${short}` : locked ? tx('Allow') : tx('Choose the file');
      return h('button', { class: 'btn small primary', id: `shared-fetch-${i}`, title: r.name, onclick: async () => {
        if (locked) await images.allow(r.id); else await images.pick(r.id);
        if (await images.fileOf(r.id)) syncNow(true);
      } }, label);
    });
  }
  /** Now and then: say when a colleague saved something newer in the shared folder. */
  async function watchShared() {
    const sh = await shared();
    if (!sh?.handle || writing || stopped) return;
    try {
      if ((await sh.handle.queryPermission({ mode: 'read' })) !== 'granted') return;
      const there = await savedIn(sh.handle);
      if (there && B.newerThan(there, sh.saved) && mode() === 'view' && sh.view !== 'copy') { await openShared(() => {}, sh.handle, { confirmed: true }); paintStatus(tx`The master in "${sh.name}" was updated: shown now.`, 'ok', [], tx('Master updated')); return; }
      if (there && B.newerThan(there, sh.saved) && mode() === 'view') {
        paintStatus(tx`The master in "${sh.name}" has a newer version (${new Date(there).toLocaleTimeString(locale())}). Your copy is kept.`, 'warn', [h('button', { class: 'btn small', id: 'shared-view-master', onclick: () => viewMaster() }, tx('View the master'))], tx('Newer master'));
        return;
      }
      if (there && B.newerThan(there, sh.saved)) {
        paintStatus(tx`A colleague saved a newer version in "${sh.name}" at ${new Date(there).toLocaleTimeString(locale())}.`, 'warn', [
          h('button', { class: 'btn small', id: 'shared-take', onclick: async () => { if (await openShared(() => {}, sh.handle)) paintStatus(tx`Shared folder "${sh.name}": up to date`); } }, tx('Take it'))], tx('Newer version'));
      }
    } catch { /* the folder is not there just now */ }
  }
  setInterval(watchShared, 60000);
  setInterval(refreshFolder, 60000);

  /** At the start: say so when the shared folder holds something newer. Nothing is asked and nothing is changed. */
  async function checkShared() {
    const sh = await shared();
    if (sh?.role !== 'open' || !sh.handle?.queryPermission) return false;
    try {
      if ((await sh.handle.queryPermission({ mode: 'read' })) !== 'granted') return false;
      if (!B.newerThan(await savedIn(sh.handle), sh.saved)) return false;
    } catch { return false; }
    toast(tx`The shared folder "${sh.name}" holds a newer version. Take it with Add, Backup and restore.`, 'warn', true);
    return true;
  }

  /** Seasons as MiniGIS project files (.mgis2x): one season, every season, what is outside seasons, or everything in one file. */
  function saveMgis(mode, groupId, say) {
    const r = buildMgisExport(S().ws, app.shapes(), mode, { groupId, convert: transformer });
    if (!r.files.length) { toast(r.notes[0] || tx('There is nothing to write.'), 'warn'); return null; }
    const one = r.files.length === 1, name = one ? r.files[0].name : `planner-seasons_${timeStamp(new Date())}.zip`;
    download(name, one ? r.files[0].bytes : makeZip(r.files, new Date()), one ? 'application/octet-stream' : 'application/zip');
    say(tx`Saved ${name} to your downloads: ${one ? '' : tx`${r.files.length} files, `}${r.layers} layer${r.layers === 1 ? '' : 's'}, ${r.shapes} shape${r.shapes === 1 ? '' : 's'}.${r.notes.length ? ` ${r.notes.join(' ')}` : ''}`);
    return r;
  }

  /**
   * Everything in one .zip download, for any browser: the backup, every picture file as it is, and the small levels
   * made for each, laid out like a backup folder. Nothing large is held in memory.
   */
  async function saveZip(say = () => {}, { light = false } = {}) {
    const content = await text(say), data = JSON.parse(content), recs = sorted(), entries = [{ name: B.BACKUP_FILE, blob: new Blob([content], { type: 'application/json' }) }], skipped = [];
    let pictures = 0;
    for (let i = 0; i < recs.length; i++) {
      // light: only the prepared levels (half resolution and less), not the .tif files
      const target = data.images[i].file.split('/').pop(), file = light ? null : await images.fileOf(recs[i].id), levels = await images.keptLevels(recs[i].id);
      if (file) entries.push({ name: `${B.IMAGE_DIR}/${target}`, blob: file });
      for (const l of levels) entries.push({ name: `${B.IMAGE_DIR}/${B.LEVELS_DIR}/${target}/${l.name}`, blob: l.file });
      if (file || ((light || recs[i].light) && levels.length)) pictures++; else skipped.push(recs[i].name);
    }
    const zip = await zipBlob(entries, say);
    const name = `planner-backup${light ? '-light' : ''}_${timeStamp(new Date())}.zip`;
    download(name, zip, 'application/zip');
    app.onSaved?.();
    return { name, pictures, skipped, bytes: zip.size };
  }

  /** The files inside a .zip made by saveZip (or any stored ZIP laid out like a backup folder), as restore() takes them. */
  async function entriesOfZip(file) {
    return entriesOfPaths(await readZip(file));
  }
  /**
   * A backup folder chosen the old way (an input that takes a folder: every browser, Brave too), read-only.
   * When the folder holds several backups, the newest one by its folder name is taken.
   */
  function entriesOfFolderFiles(files) {
    const all = files.map((f) => ({ name: f.webkitRelativePath || f.name, size: f.size, blob: f }));
    const mains = all.filter((e) => e.name.split('/').pop() === B.BACKUP_FILE).map((e) => e.name.slice(0, -B.BACKUP_FILE.length)).sort();
    const root = mains.at(-1);
    return entriesOfPaths(root === undefined ? all : all.filter((e) => e.name.startsWith(root)), true);
  }
  function entriesOfPaths(all, keepFile = false) {
    const out = [];
    out.levels = [];
    const levels = new Map();
    for (const e of all) {
      const parts = e.name.split('/').filter(Boolean), base = parts.at(-1);
      if (parts.length >= 4 && parts.at(-4) === B.IMAGE_DIR && parts.at(-3) === B.LEVELS_DIR) {
        const key = parts.at(-2);
        if (!levels.has(key)) levels.set(key, []);
        levels.get(key).push({ name: base, getFile: async () => e.blob });
      } else out.push({ name: base, size: e.size, path: keepFile ? e.name : '', getFile: async () => (keepFile ? e.blob : new File([e.blob], base)) });
    }
    for (const [name, files] of levels) if (files.some((f) => f.name === 'meta.json')) out.levels.push({ name, files });
    return out;
  }
  /** Restore from files a user chose: a .zip is opened and its insides restored. */
  async function restoreChosen(files, say = () => {}) {
    const zip = files.find((f) => /\.zip$/i.test(f.name));
    if (zip) {
      say(tx`Reading ${zip.name}…`);
      let entries;
      try { entries = await entriesOfZip(zip); } catch (ex) { toast(`${zip.name}: ${ex.message}`, 'bad'); return false; }
      entries.fromZip = zip.name;
      return restore(entries, say);
    }
    return restore(files.map((f) => ({ name: f.name, size: f.size, getFile: async () => f })), say);
  }

  async function saveFile(say = () => {}) {
    const name = `planner-backup_${timeStamp(new Date())}.json`;
    download(name, await text(say), 'application/json');
    toast(tx`Saved ${name} to your downloads. ${S().images.length ? tx('The picture files are not in it, only a light preview of each: enough to see them on a phone. For full resolution carry the files along and choose them together with this file when you restore.') : ''}`);
  }

  /**
   * Bring a backup back. `entries`: the files at hand ({name, size, getFile(), handle?}); one of them is the backup file.
   * @returns {Promise<string|false>} when the backup was saved ('' if it does not say), or false when nothing was restored
   */
  async function restore(entries, say = () => {}) {
    restoring = true;
    try { return await restoreInner(entries, say); } finally { progress.done(); setTimeout(() => { restoring = false; }, 1500); }
  }
  /** A card over the map while a restore runs: what it does now, and how far it is. */
  const progress = (() => {
    let card = null;
    return {
      set(text, frac) {
        if (!card) {
          card = h('div', { class: 'restoreprogress', id: 'restore-progress', role: 'status', 'aria-live': 'polite' },
            h('div', { class: 'rp-title' }, tx('Restoring')), h('div', { class: 'bar' }, h('i')), h('div', { class: 'rp-text muted' }));
          document.body.append(card);
        }
        card.querySelector('.bar > i').style.width = `${Math.round(Math.max(0, Math.min(1, frac)) * 100)}%`;
        card.querySelector('.rp-text').textContent = text;
      },
      done() { card?.remove(); card = null; },
    };
  })();
  async function restoreInner(entries, say = () => {}) {
    const main = entries.find((e) => e.name === B.BACKUP_FILE) || entries.find((e) => /^planner-(backup|workspace).*\.json$/i.test(e.name)) || entries.find((e) => /\.json$/i.test(e.name));
    if (!main) { toast(tx`No backup was found: the file ${B.BACKUP_FILE} is missing.`, 'bad'); return false; }
    let parsed;
    try { parsed = B.parseBackup(await (await main.getFile()).text()); } catch (ex) { toast(`${main.name}: ${ex.message}`, 'bad'); return false; }
    const n = parsed.workspace.groups.length, when = parsed.saved ? tx` saved ${parsed.saved.slice(0, 16).replace('T', ' ')}` : '';
    if (S().ws.groups.length && !entries.confirmed && !(await confirmSheet(tx('Restore this backup?'), tx`The seasons and layers shown now are replaced by the ${n} season${n === 1 ? '' : 's'} of the backup${when}. Images that are listed here stay.`, tx('Replace')))) return false;
    const step = (text, frac) => { progress.set(text, frac); say(text); };
    step(tx`Seasons and layers: ${n} season${n === 1 ? '' : 's'}`, 0.08);
    await app.restoreWorkspace(parsed);
    app.applyPrefs(parsed.prefs, Boolean(entries.shared));
    // the pictures take most of the time: 15 % to 90 % of the bar, one share each
    const total = Math.max(1, parsed.images.length);
    let done = 0;
    const onEach = (name) => { done++; step(tx`Picture ${Math.min(done, total)} of ${total}: ${name}`, 0.15 + 0.75 * Math.min(done, total) / total); };
    step(parsed.images.length ? tx`Pictures: 0 of ${total}` : tx('Settings'), 0.15);
    const pictures = entries.filter((e) => e !== main && /\.tiff?$/i.test(e.name));
    // small levels that came along: offered by the name and size of the picture they were made for
    if (entries.levels?.length) images.offerLevels(entries.levels.flatMap((l) => pictures.filter((p) => p.name === l.name).map((p) => ({ name: p.name, size: p.size, files: l.files }))));
    const matched = B.matchImages(parsed.images, pictures), missing = matched.missing;
    const srcName = entries.dir?.name || entries.fromZip?.replace(/^the folder "(.*)"$/, '$1') || '';
    const light = quality() === 'light', key = (r) => `${String(r.name).toLowerCase()}|${r.size}`;
    const readyHere = () => new Set(S().images.filter((r) => r.status === 'ready' && !r.preview && (light || !r.light)).map(key));
    const here = readyHere();
    // light on this computer: pictures come from their prepared levels, and no .tif is opened (OneDrive may keep them online only)
    let lightN = 0;
    if (light) {
      lightN = await images.addLight(lightLevels(parsed.images.filter((s) => !here.has(key(s))), entries.levels, srcName), { onEach });
    }
    const found = light ? [] : matched.found.filter((x) => !here.has(key(x.saved)));     // a picture that is listed here already is not added twice
    const known = light ? parsed.images.filter((s) => here.has(key(s))).length : matched.found.length - found.length;
    if (found.length) {
      step(tx`Reading ${found.length} picture${found.length === 1 ? '' : 's'}…`, 0.15 + 0.75 * done / total);
      // a picture out of a .zip takes the date it had, so it is known as the same picture each time the .zip is opened
      const dated = async (x) => { const f = await x.file.getFile(); return entries.fromZip && x.saved.lastModified ? new File([f], f.name, { lastModified: x.saved.lastModified }) : f; };
      await images.add(await Promise.all(found.map(async (x) => { const f = await dated(x); return { file: f, handle: x.file.handle || null, where: entries.dir ? `${entries.dir.name}/${B.IMAGE_DIR}/${f.name}` : x.file.path && !/\.zip$/i.test(entries.fromZip || '') ? x.file.path : entries.fromZip ? tx`inside ${entries.fromZip}` : '' }; })), null, { quiet: true, onEach });
    }
    // full quality, but the .tif is not there (a light backup, or still syncing): its prepared levels are the next best
    if (!light) lightN = await images.addLight(lightLevels(missing.filter((m) => !here.has(key(m))), entries.levels, srcName), { onEach });
    const shownAny = () => new Set(S().images.filter((r) => r.status === 'ready' && !r.preview).map(key));
    const wanted = light ? parsed.images.filter((m) => !readyHere().has(key(m))) : missing.filter((m) => !here.has(key(m)));     // waited for in a folder
    const lacking = wanted.filter((m) => !shownAny().has(key(m)));
    if (matched.found.length || lightN || parsed.images.some((r) => here.has(key(r)))) await images.restoreSettings(parsed.images);
    // what is not here as a file is shown from its light preview, when the backup has one
    step(tx('Light previews of what is not here'), 0.93);
    const shown = await images.addPreviews(lacking);
    if (shown) await images.restoreSettings(parsed.images);
    if (entries.dir) { await waitFor(entries.dir, wanted, light); await dbPut('kv', { id: LASTDIR_KEY, value: entries.dir }).catch(() => {}); }
    // the shared folder is what all see: a picture that came from its images folder and that it no longer lists was removed there
    let pruned = 0;
    if (entries.shared) {
      const listed = new Set(parsed.images.map(key)), from = `${entries.shared}/${B.IMAGE_DIR}/`;
      const gone = S().images.filter((r) => !listed.has(key(r)) && String(r.where || '').startsWith(from));
      if (gone.length) { await images.drop(gone.map((r) => r.id)); pruned = gone.length; }
    }
    // the same file listed twice (picked here, and now read from the folder): the entry that waits for its file goes
    const doubled = await images.tidyDoubles({ safe: true });
    const still = lacking.filter((m) => !PV.canPreview(m));
    const parts = [tx`Restored: ${n} season${n === 1 ? '' : 's'}`, parsed.images.length ? tx`${found.length + lightN + known} of ${parsed.images.length} pictures${lightN ? tx`, ${lightN === found.length + lightN + known ? 'all' : lightN} light (half resolution, the .tif files not opened)` : ''}${known ? tx` (${known} listed here already)` : ''}` : ''].filter(Boolean).join(', ');
    const fromZip = entries.fromZip && found.length ? tx` The pictures are read from ${entries.fromZip}: after closing this page open it again, or choose "Keep a copy in this browser" in a picture's menu.` : '';
    const waiting = entries.dir && lacking.length ? tx` ${lacking.length} picture${lacking.length === 1 ? ' is' : 's are'} not in the folder yet; if it is still syncing, ${lacking.length === 1 ? 'it is' : 'they are'} taken as soon as ${lacking.length === 1 ? 'it arrives' : 'they arrive'}.` : '';
    toast(`${parts}.${fromZip}${waiting}${shown ? tx` ${shown} shown as a light preview; add the file for full resolution.` : ''}${pruned ? tx` ${pruned} picture${pruned === 1 ? ' was' : 's were'} removed in the shared folder and left the list here.` : ''}${doubled ? tx` ${doubled} picture${doubled === 1 ? ' was' : 's were'} listed twice; the second entry left the list.` : ''}${still.length ? tx` Not found next to the backup: ${still.map((m) => m.name).join(', ')}. Add them with Add, Orthomosaics.` : ''}`, still.length ? 'warn' : '');
    return parsed.saved || '';
  }

  /** The files of a backup folder: the folder itself, or the newest backup folder inside it. */
  async function entriesOf(root) {
    const list = async (dir) => {
      const out = [];
      for await (const [name, hd] of dir.entries()) out.push({ name, hd });
      return out;
    };
    let dir = root, items = await list(root);
    if (!items.some((x) => x.name === B.BACKUP_FILE)) {
      const inner = items.filter((x) => x.hd.kind === 'directory' && x.name.startsWith('planner-backup')).sort((a, b) => b.name.localeCompare(a.name))[0];
      if (!inner) return [];
      dir = inner.hd; items = await list(dir);
    }
    const out = [];
    out.levels = [];
    out.dir = dir;
    const add = async (x) => { const f = await x.hd.getFile(); out.push({ name: x.name, size: f.size, getFile: async () => f, handle: x.hd }); };
    for (const x of items) {
      if (x.hd.kind === 'file') await add(x);
      else if (x.name === B.IMAGE_DIR) {
        for (const y of await list(x.hd)) {
          if (y.hd.kind === 'file') await add(y);
          else if (y.name === B.LEVELS_DIR) {
            for (const z of await list(y.hd)) {
              if (z.hd.kind !== 'directory') continue;
              const files = (await list(z.hd)).filter((q) => q.hd.kind === 'file').map((q) => ({ name: q.name, getFile: () => q.hd.getFile() }));
              if (files.some((q) => q.name === 'meta.json')) out.levels.push({ name: z.name, files });
            }
          }
        }
      }
    }
    return out;
  }

  function open() {
    const sharedBox = h('div', { id: 'bk-shared' });
    const when = (t) => (t ? t.slice(0, 16).replace('T', ' ') : tx('unknown'));
    const done = (r) => tx`Shared: folder "${r.name}"${r.copied ? tx`, ${r.copied} picture${r.copied === 1 ? '' : 's'} copied` : ''}${r.same ? tx`, ${r.same} there already` : ''}.${r.skipped.length ? tx` Not copied, because the file cannot be read now: ${r.skipped.join(', ')}. Choose the file again in the list of images, then share once more.` : ''}`;
    async function fillShared() {
      if (!canFolder()) {
        const pm = phoneMaster(), pick = h('input', { type: 'file', id: 'bk-phone-file', accept: '.json,application/json', hidden: true, onchange: run(async () => {
          const f = pick.files[0]; pick.value = '';
          if (f && (await openMasterFile(f, say))) sheet.close();
        }) });
        sharedBox.replaceChildren(h('h3', {}, tx('Shared folder on a phone or tablet')),
          h('p', { class: 'muted', id: 'bk-phone-how' }, tx('A phone cannot open the shared folder itself. Open the master from it as a file, plan here, and send your changes back as a file. An editor with the password takes them into the master on a computer; what a colleague changed in the master since is shown to the editor first and never replaced unasked.')),
          choice('bk-phone-open', pm ? tx('Open a newer master from a file…') : tx('Open the master from a file…'), tx`Choose ${B.BACKUP_FILE} in the shared folder, in the OneDrive app or under Files. What is shown here is replaced by it${pm ? tx(': send your changes first') : ''}.`, () => pick.click()),
          pick,
          ...(pm ? [choice('bk-phone-send', tx('Send my changes…'), tx`As ${copyName()}, based on the master saved ${when(pm.saved)}. Then put it into the folder ${USERS_DIR} of the shared folder with the OneDrive app.`, run(async () => { await sendChanges(say); }))] : []),
          h('h3', {}, tx('A backup of your own')));
        return;
      }
      const sh = await shared(), kids = [h('h3', {}, tx('Shared with colleagues'))];
      kids.push(h('p', { class: 'muted' }, tx('One folder that OneDrive or Teams keeps in step on every computer. Every computer that shares into it or opens it saves each change there by itself, a few seconds later. When a colleague saved something newer first, nothing is overwritten: you choose whose version to keep.')));
      if (sh?.role === 'publish') kids.push(choice('bk-share-again', tx`Share again to "${sh.name}"`, tx`Last shared ${when(sh.saved)}. Pictures that lie there already are not copied again.`, run(async () => { const r = await publish(say, sh.handle); if (r) { say(done(r)); fillShared(); } })));
      if (sh?.role === 'open') kids.push(choice('bk-update', tx`Take what is new from "${sh.name}"`, tx`Here now: the version saved ${when(sh.saved)}. What is shown here is replaced by what lies in the folder.`, run(async () => {
        if (!(await unlock(sh.handle, 'read'))) { toast(tx('The browser did not let the app read the folder.'), 'bad'); return; }
        const there = await savedIn(sh.handle);
        if (there && !B.newerThan(there, sh.saved) && !(await confirmSheet(tx('Nothing new in the folder'), tx`The folder holds the version saved ${when(there)}, the one you have. Take it again? Your own changes since then are replaced.`, tx('Take it again')))) return;
        if (await openShared(say, sh.handle)) sheet.close();
      })));
      kids.push(choice('bk-share', sh?.role === 'publish' ? tx('Share to another folder…') : tx('Share to a folder…'), tx('Everything, written straight into the folder you choose. Choose a folder inside your synced OneDrive or Teams files.'), run(async () => { const r = await publish(say); if (r) { say(done(r)); fillShared(); } })));
      kids.push(choice('bk-open-shared', sh?.role === 'open' ? tx('Open another shared folder…') : tx('Open a shared folder…'), tx('Choose the folder a colleague shared, in your synced OneDrive or Teams files. The pictures are read from where they lie.'), run(async () => { if (await openShared(say)) sheet.close(); })));
      if (sh) kids.push(choice('bk-versions', tx('Earlier versions…'), tx('Dated copies kept in the shared folder (one every 10 minutes of work, the last 100), and copies OneDrive made when two saves met. Put one back.'), run(async () => { sheet.close(); await versionsSheet(); })));
      if (sh) kids.push(h('button', { class: 'btn', id: 'bk-forget', onclick: async () => { await forget(); fillShared(); paintWhere(); } }, tx`Forget the folder "${sh.name}"`));
      kids.push(h('h3', {}, tx('A backup of your own')));
      sharedBox.replaceChildren(...kids);
    }
    const s = S(), fields = Object.keys(s.ws.fields).length, bytes = s.images.reduce((a, r) => a + (r.size || 0), 0);
    const status = h('p', { class: 'note', id: 'bk-status', hidden: true });
    const say = (t) => { status.textContent = t; status.hidden = !t; };
    const run = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (ex) { toast(tx`That did not work: ${ex.message}`, 'bad'); } finally { busy = false; } };
    const folderInput = h('input', { type: 'file', id: 'bk-folder-files', webkitdirectory: true, multiple: true, hidden: true, onchange: run(async () => {
      const files = [...folderInput.files];
      folderInput.value = '';
      if (!files.length) return;
      say(tx('Reading the folder…'));
      const entries = entriesOfFolderFiles(files);
      entries.fromZip = tx`the folder "${(files[0].webkitRelativePath || '').split('/')[0] || tx('you chose')}"`;
      if ((await restore(entries, say)) !== false) sheet.close();
    }) });
    const input = h('input', { type: 'file', id: 'bk-files', multiple: true, accept: '.json,.tif,.tiff,.zip', hidden: true, onchange: run(async () => {
      const files = [...input.files]; input.value = '';
      if (files.length && (await restoreChosen(files, say)) !== false) { localStorage.removeItem(PHONE_KEY); paintWhere(); sheet.close(); }
    }) });
    const seasons = s.ws.groups.filter((g) => !g.permanent);
    const seasonPick = h('select', { id: 'bk-mgis-pick' }, ...seasons.map((g) => h('option', { value: g.id }, g.name)));
    const choice = (id, label, sub, fn) => h('button', { class: 'choice', id, onclick: fn }, h('span', {}, h('div', {}, label), h('div', { class: 'sub' }, sub)));
    const sheet = openSheet({ title: tx('Backup and restore'), body: h('div', {},
      h('p', { class: 'muted', id: 'bk-what' }, tx`Here now: ${s.ws.groups.length} season${s.ws.groups.length === 1 ? '' : 's'} or group${s.ws.groups.length === 1 ? '' : 's'}, ${fields} layer${fields === 1 ? '' : 's'}, ${s.ws.guides?.length || 0} guide lines, ${s.images.length} orthomosaic${s.images.length === 1 ? '' : 's'}${bytes ? ` (${fmtBytes(bytes)})` : ''}.`),
      status,
      qualityRow(),
      sharedBox,
      canFolder() ? null : h('p', { class: 'muted', id: 'bk-nofolder' }, navigator.brave
        ? tx('Brave keeps folder saving off, so backups to a folder and the shared folder that saves itself are hidden. To turn them on, open brave://flags/#file-system-access-api, choose Enabled and restart Brave. The .zip below works without it.')
        : tx('This browser cannot save into folders, so backups to a folder and the shared folder are hidden. Chrome and Edge on a computer can. The .zip below works everywhere.')),
      canFolder() ? choice('bk-folder', tx('Back up to a folder…'), tx('Everything: seasons, layers, styles, guide lines, settings, and the picture files copied next to them. Carry the folder to the other computer on a disk.'), run(async () => {
        const r = await saveToFolder(say);
        if (!r) return;
        say(tx`Done: folder "${r.name}"${r.copied ? tx` with ${r.copied} picture${r.copied === 1 ? '' : 's'}` : ''}.${r.skipped.length ? tx` Not copied, because the file cannot be read now: ${r.skipped.join(', ')}. Choose the file again in the list of images, then back up once more.` : ''}`);
      })) : null,
      choice('bk-zip', tx('Download everything as one .zip…'), tx('Seasons, layers, settings, every orthomosaic file and the small levels made for it, in one file for any browser. Restore it here, or on another computer, with Restore from files.'), run(async () => {
        const r = await saveZip(say);
        say(tx`Saved ${r.name} (${fmtBytes(r.bytes)}) to your downloads${r.pictures ? tx` with ${r.pictures} picture${r.pictures === 1 ? '' : 's'}` : ''}.${r.skipped.length ? tx` Not in it, because the file cannot be read now: ${r.skipped.join(', ')}. Choose the file again in the list of images, then save once more.` : ''}`);
      })),
      s.images.length ? choice('bk-zip-light', tx('Download a light .zip…'), tx('The same, but each orthomosaic only at half resolution and less (its prepared levels), without the .tif files: much smaller. A picture whose .tif has its own small levels goes as a preview only.'), run(async () => {
        const r = await saveZip(say, { light: true });
        say(tx`Saved ${r.name} (${fmtBytes(r.bytes)}) to your downloads${r.pictures ? tx` with ${r.pictures} light picture${r.pictures === 1 ? '' : 's'}` : ''}.${r.skipped.length ? tx` Only as a preview: ${r.skipped.join(', ')}.` : ''}`);
      })) : null,
      choice('bk-file', tx('Download one backup file'), canFolder() ? tx('The same without the picture files, but with a light preview of each. Open it on a phone to see the orthomosaics there.') : tx('Seasons, layers, styles, guide lines, settings and a light preview of each orthomosaic, without the picture files. For everything in one file use the .zip above.'), run(async () => { await saveFile(say); say(''); })),
      canFolder() ? choice('bk-open-folder', tx('Restore from a folder…'), tx('Choose the backup folder. The pictures in it are read from where they lie, at full resolution.'), run(async () => {
        let root;
        try { root = await window.showDirectoryPicker({ mode: 'read', id: 'planner-backup' }); } catch (ex) { if (ex.name !== 'AbortError') toast(tx`The folder could not be opened: ${ex.message}`, 'bad'); return; }
        const entries = await entriesOf(root);
        if (!entries.length) { toast(tx`This folder holds no backup: the file ${B.BACKUP_FILE} is missing.`, 'bad'); return; }
        if ((await restore(entries, say)) !== false) sheet.close();
      })) : choice('bk-open-folder', tx('Restore from a folder…'), tx('Choose the backup folder: the one with planner-backup.json and the images folder. The browser may ask whether to upload the files; they are only read here, nothing leaves this computer.'), () => folderInput.click()),
      folderInput,
      choice('bk-open-files', tx('Restore from files…'), tx('Choose the backup .zip, or the backup file with the picture files (.tif) if you have them. A workspace file works here too.'), () => input.click()),
      input,
      h('div', { id: 'bk-mgis' }, h('h3', {}, tx('As MiniGIS project files')),
        h('p', { class: 'muted' }, tx('The layers with their tables and labels as .mgis2x files, in the coordinate system of the map. Orthomosaics, colours and guide lines are not in them; a trial is written as its plots and lines. These files read back here and in MGIS2X Manager; they have not been tried in MiniGIS itself, so open one there before you rely on it.')),
        seasons.length ? h('label', { class: 'bk-pick' }, tx('Season '), seasonPick) : null,
        ...MGIS_CHOICES.filter((c) => (c.key === 'permanent' ? s.ws.groups.some((g) => g.permanent) : c.key === 'all' ? s.ws.groups.length : seasons.length))
          .map((c) => choice(`bk-mgis-${c.key}`, c.key === 'season' ? tx('The season chosen above as a MiniGIS file') : c.label, c.sub, run(async () => { saveMgis(c.key, seasonPick.value, say); })))),
      h('p', { class: 'muted' }, tx('Keys of satellite sources you pasted yourself are never written to a backup; type them in again under Settings. Keys shared with the team travel in it sealed and open with the team passphrase. The files you back up from are only read.'))) });
    fillShared();
    return sheet;
  }

  return { qualityRow, changePassword, role, masterIds: () => (role() === 'copy' ? master : null), startCopy, refreshFolder, addToFolder, paintWhere, setMode, mode, viewMaster, openMyCopy, copiesSheet, reconnect, checkReconnect, versionsSheet, lookForPictures, changed, syncNow, open, restore, restoreChosen, saveZip, saveToFolder, saveMgis, text, publish, openShared, checkShared, shared };
}
