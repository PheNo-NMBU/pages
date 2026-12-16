// Backup of everything to a folder, and restoring it on this or another computer.
import { download, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { timeStamp } from '../../mgis2x/exporter.js';
import * as B from '../backup.js';
import { dbDelete, dbGet, dbPut } from '../db.js';
import { MGIS_CHOICES, buildMgisExport } from '../mgiswrite.js';
import { transformer } from '../crs.js';
import { makeZip } from '../../mgis2x/zip.js';

const SHARED_KEY = 'sharedFolder';     // the folder shared with colleagues: {handle, name, role: 'publish'|'open', saved}
import * as PV from '../preview.js';

/** @param app {{S, toast, confirmSheet, shapes, images, prefs, applyPrefs, restoreWorkspace, version, fmtBytes}} */
export function setupBackup(app) {
  const { S, toast, confirmSheet, images, fmtBytes } = app;
  const canFolder = () => typeof window.showDirectoryPicker === 'function';
  const sorted = () => [...S().images].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  /** The backup as text, with a light preview of every image that can be read now: that is what a phone shows. */
  async function text(say = () => {}) {
    const previews = {}, recs = sorted();
    for (let i = 0; i < recs.length; i++) {
      say(`Making a light preview of ${recs[i].name} (${i + 1} of ${recs.length})`);
      try { const p = await images.makePreview(recs[i].id); if (p) previews[recs[i].id] = p; } catch { /* this picture goes without one */ }
    }
    return B.serializeBackup(S().ws, app.shapes(), recs, app.prefs(), app.version, new Date(), previews);
  }
  let busy = false;

  async function writeText(dir, name, content) {
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(content); await w.close();
  }

  /** Everything into a new folder inside the one the user picks; the picture files are copied as they are. */
  async function saveToFolder(say) {
    let root;
    try { root = await window.showDirectoryPicker({ mode: 'readwrite', id: 'planner-backup' }); } catch (ex) { if (ex.name !== 'AbortError') toast(`The folder could not be opened: ${ex.message}`, 'bad'); return null; }
    const name = `planner-backup_${timeStamp(new Date())}`, content = await text(say), list = JSON.parse(content).images, recs = sorted();
    const dir = await root.getDirectoryHandle(name, { create: true });
    await writeText(dir, B.BACKUP_FILE, content);
    const { copied, skipped } = await copyPictures(dir, list, recs, say);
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
    const skipped = [];
    let copied = 0, same = 0;
    if (!recs.length) return { copied, skipped, same };
    const imgDir = await dir.getDirectoryHandle(B.IMAGE_DIR, { create: true });
    for (let i = 0; i < recs.length; i++) {
      const target = list[i].file.split('/').pop();
      if (fresh) {
        try { if ((await (await imgDir.getFileHandle(target)).getFile()).size === recs[i].size) { same++; await copyLevels(imgDir, target, recs[i], true); continue; } } catch { /* not there yet */ }
      }
      await copyLevels(imgDir, target, recs[i], fresh);
      const file = await images.fileOf(recs[i].id);
      if (!file) { skipped.push(recs[i].name); continue; }
      const w = await (await imgDir.getFileHandle(target, { create: true })).createWritable();
      const reader = file.stream().getReader();
      let done = 0, last = 0;
      try {
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          await w.write(value); done += value.length;
          if (Date.now() - last > 300) { last = Date.now(); say(`Copying ${recs[i].name}: ${fmtBytes(done)} of ${fmtBytes(file.size)} (picture ${i + 1} of ${recs.length})`); }
        }
        await w.close(); copied++;
      } catch (ex) { try { await w.abort(); } catch { /* nothing to undo */ } skipped.push(recs[i].name); toast(`${recs[i].name} could not be copied: ${ex.message}`, 'bad'); }
    }
    return { copied, skipped, same };
  }

  // ---- one folder shared with colleagues (a synced OneDrive or Teams folder) -----------------------------------

  const shared = async () => { try { return (await dbGet('kv', SHARED_KEY))?.value || null; } catch { return null; } };
  const remember = (value) => dbPut('kv', { id: SHARED_KEY, value }).catch(() => {});
  const forget = () => dbDelete('kv', SHARED_KEY).catch(() => {});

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
      try { dir = await window.showDirectoryPicker({ mode: 'readwrite', id: 'planner-shared' }); } catch (ex) { if (ex.name !== 'AbortError') toast(`The folder could not be opened: ${ex.message}`, 'bad'); return null; }
    } else if (!(await unlock(dir, 'readwrite'))) { toast('The browser did not let the app write to the folder.', 'bad'); return null; }
    const content = await text(say), data = JSON.parse(content), recs = sorted();
    const r = await copyPictures(dir, data.images, recs, say, true);
    await writeText(dir, B.BACKUP_FILE, content);
    await remember({ handle: dir, name: dir.name, role: 'publish', saved: data.saved });
    return { name: dir.name, ...r };
  }

  /** Take what lies in the shared folder. @param dir a folder handle, or null to ask for one */
  async function openShared(say, dir = null) {
    if (!dir) {
      try { dir = await window.showDirectoryPicker({ mode: 'read', id: 'planner-shared' }); } catch (ex) { if (ex.name !== 'AbortError') toast(`The folder could not be opened: ${ex.message}`, 'bad'); return false; }
    } else if (!(await unlock(dir, 'read'))) { toast('The browser did not let the app read the folder.', 'bad'); return false; }
    const entries = await entriesOf(dir);
    if (!entries.length) { toast(`This folder holds nothing shared yet: the file ${B.BACKUP_FILE} is missing. Is the folder synced to this computer?`, 'bad'); return false; }
    const saved = await restore(entries, say);
    if (saved === false) return false;
    await remember({ handle: dir, name: dir.name, role: 'open', saved });
    return true;
  }

  /** At the start: say so when the shared folder holds something newer. Nothing is asked and nothing is changed. */
  async function checkShared() {
    const sh = await shared();
    if (sh?.role !== 'open' || !sh.handle?.queryPermission) return false;
    try {
      if ((await sh.handle.queryPermission({ mode: 'read' })) !== 'granted') return false;
      if (!B.newerThan(await savedIn(sh.handle), sh.saved)) return false;
    } catch { return false; }
    toast(`The shared folder "${sh.name}" holds a newer version. Take it with Add, Backup and restore.`, 'warn', true);
    return true;
  }

  /** Seasons as MiniGIS project files (.mgis2x): one season, every season, what is outside seasons, or everything in one file. */
  function saveMgis(mode, groupId, say) {
    const r = buildMgisExport(S().ws, app.shapes(), mode, { groupId, convert: transformer });
    if (!r.files.length) { toast(r.notes[0] || 'There is nothing to write.', 'warn'); return null; }
    const one = r.files.length === 1, name = one ? r.files[0].name : `planner-seasons_${timeStamp(new Date())}.zip`;
    download(name, one ? r.files[0].bytes : makeZip(r.files, new Date()), one ? 'application/octet-stream' : 'application/zip');
    say(`Saved ${name} to your downloads: ${one ? '' : `${r.files.length} files, `}${r.layers} layer${r.layers === 1 ? '' : 's'}, ${r.shapes} shape${r.shapes === 1 ? '' : 's'}.${r.notes.length ? ` ${r.notes.join(' ')}` : ''}`);
    return r;
  }

  async function saveFile(say = () => {}) {
    const name = `planner-backup_${timeStamp(new Date())}.json`;
    download(name, await text(say), 'application/json');
    toast(`Saved ${name} to your downloads. ${S().images.length ? 'The picture files are not in it, only a light preview of each: enough to see them on a phone. For full resolution carry the files along and choose them together with this file when you restore.' : ''}`);
  }

  /**
   * Bring a backup back. `entries`: the files at hand ({name, size, getFile(), handle?}); one of them is the backup file.
   * @returns {Promise<string|false>} when the backup was saved ('' if it does not say), or false when nothing was restored
   */
  async function restore(entries, say = () => {}) {
    const main = entries.find((e) => e.name === B.BACKUP_FILE) || entries.find((e) => /^planner-(backup|workspace).*\.json$/i.test(e.name)) || entries.find((e) => /\.json$/i.test(e.name));
    if (!main) { toast(`No backup was found: the file ${B.BACKUP_FILE} is missing.`, 'bad'); return false; }
    let parsed;
    try { parsed = B.parseBackup(await (await main.getFile()).text()); } catch (ex) { toast(`${main.name}: ${ex.message}`, 'bad'); return false; }
    const n = parsed.workspace.groups.length, when = parsed.saved ? ` saved ${parsed.saved.slice(0, 16).replace('T', ' ')}` : '';
    if (S().ws.groups.length && !(await confirmSheet('Restore this backup?', `The seasons and layers shown now are replaced by the ${n} season${n === 1 ? '' : 's'} of the backup${when}. Images that are listed here stay.`, 'Replace'))) return false;
    await app.restoreWorkspace(parsed);
    app.applyPrefs(parsed.prefs);
    const pictures = entries.filter((e) => e !== main && /\.tiff?$/i.test(e.name));
    // small levels that came along: offered by the name and size of the picture they were made for
    if (entries.levels?.length) images.offerLevels(entries.levels.flatMap((l) => pictures.filter((p) => p.name === l.name).map((p) => ({ name: p.name, size: p.size, files: l.files }))));
    const matched = B.matchImages(parsed.images, pictures), missing = matched.missing;
    const here = new Set(S().images.map((r) => `${String(r.name).toLowerCase()}|${r.size}`));
    const found = matched.found.filter((x) => !here.has(`${String(x.saved.name).toLowerCase()}|${x.saved.size}`));     // a picture that is listed here already is not added twice
    const known = matched.found.length - found.length;
    const lacking = missing.filter((m) => !here.has(`${String(m.name).toLowerCase()}|${m.size}`));
    if (found.length) {
      say(`Reading ${found.length} picture${found.length === 1 ? '' : 's'}…`);
      await images.add(await Promise.all(found.map(async (x) => ({ file: await x.file.getFile(), handle: x.file.handle || null }))));
    }
    if (matched.found.length || parsed.images.some((r) => here.has(`${String(r.name).toLowerCase()}|${r.size}`))) await images.restoreSettings(parsed.images);
    // what is not here as a file is shown from its light preview, when the backup has one
    const shown = await images.addPreviews(lacking);
    if (shown) await images.restoreSettings(parsed.images);
    const still = lacking.filter((m) => !PV.canPreview(m));
    const parts = [`Restored: ${n} season${n === 1 ? '' : 's'}`, parsed.images.length ? `${found.length + known} of ${parsed.images.length} pictures${known ? ` (${known} listed here already)` : ''}` : ''].filter(Boolean).join(', ');
    toast(`${parts}.${shown ? ` ${shown} shown as a light preview; add the file for full resolution.` : ''}${still.length ? ` Not found next to the backup: ${still.map((m) => m.name).join(', ')}. Add them with Add, Orthomosaics.` : ''}`, still.length ? 'warn' : '');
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
    const when = (t) => (t ? t.slice(0, 16).replace('T', ' ') : 'unknown');
    const done = (r) => `Shared: folder "${r.name}"${r.copied ? `, ${r.copied} picture${r.copied === 1 ? '' : 's'} copied` : ''}${r.same ? `, ${r.same} there already` : ''}.${r.skipped.length ? ` Not copied, because the file cannot be read now: ${r.skipped.join(', ')}. Choose the file again in the list of images, then share once more.` : ''}`;
    async function fillShared() {
      if (!canFolder()) { sharedBox.replaceChildren(); return; }
      const sh = await shared(), kids = [h('h3', {}, 'Shared with colleagues')];
      kids.push(h('p', { class: 'muted' }, 'One folder that OneDrive or Teams keeps in step on every computer. One person shares into it; the others open it and take what is new.'));
      if (sh?.role === 'publish') kids.push(choice('bk-share-again', `Share again to "${sh.name}"`, `Last shared ${when(sh.saved)}. Pictures that lie there already are not copied again.`, run(async () => { const r = await publish(say, sh.handle); if (r) { say(done(r)); fillShared(); } })));
      if (sh?.role === 'open') kids.push(choice('bk-update', `Take what is new from "${sh.name}"`, `Here now: the version saved ${when(sh.saved)}. What is shown here is replaced by what lies in the folder.`, run(async () => {
        if (!(await unlock(sh.handle, 'read'))) { toast('The browser did not let the app read the folder.', 'bad'); return; }
        const there = await savedIn(sh.handle);
        if (there && !B.newerThan(there, sh.saved) && !(await confirmSheet('Nothing new in the folder', `The folder holds the version saved ${when(there)}, the one you have. Take it again? Your own changes since then are replaced.`, 'Take it again'))) return;
        if (await openShared(say, sh.handle)) sheet.close();
      })));
      kids.push(choice('bk-share', sh?.role === 'publish' ? 'Share to another folder…' : 'Share to a folder…', 'Everything, written straight into the folder you choose. Choose a folder inside your synced OneDrive or Teams files.', run(async () => { const r = await publish(say); if (r) { say(done(r)); fillShared(); } })));
      kids.push(choice('bk-open-shared', sh?.role === 'open' ? 'Open another shared folder…' : 'Open a shared folder…', 'Choose the folder a colleague shared, in your synced OneDrive or Teams files. The pictures are read from where they lie.', run(async () => { if (await openShared(say)) sheet.close(); })));
      if (sh) kids.push(h('button', { class: 'btn', id: 'bk-forget', onclick: async () => { await forget(); fillShared(); } }, `Forget the folder "${sh.name}"`));
      kids.push(h('h3', {}, 'A backup of your own'));
      sharedBox.replaceChildren(...kids);
    }
    const s = S(), fields = Object.keys(s.ws.fields).length, bytes = s.images.reduce((a, r) => a + (r.size || 0), 0);
    const status = h('p', { class: 'note', id: 'bk-status', hidden: true });
    const say = (t) => { status.textContent = t; status.hidden = !t; };
    const run = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (ex) { toast(`That did not work: ${ex.message}`, 'bad'); } finally { busy = false; } };
    const input = h('input', { type: 'file', id: 'bk-files', multiple: true, accept: '.json,.tif,.tiff', hidden: true, onchange: run(async () => {
      const files = [...input.files]; input.value = '';
      if (files.length && (await restore(files.map((f) => ({ name: f.name, size: f.size, getFile: async () => f })), say)) !== false) sheet.close();
    }) });
    const seasons = s.ws.groups.filter((g) => !g.permanent);
    const seasonPick = h('select', { id: 'bk-mgis-pick' }, ...seasons.map((g) => h('option', { value: g.id }, g.name)));
    const choice = (id, label, sub, fn) => h('button', { class: 'choice', id, onclick: fn }, h('span', {}, h('div', {}, label), h('div', { class: 'sub' }, sub)));
    const sheet = openSheet({ title: 'Backup and restore', body: h('div', {},
      h('p', { class: 'muted', id: 'bk-what' }, `Here now: ${s.ws.groups.length} season${s.ws.groups.length === 1 ? '' : 's'} or group${s.ws.groups.length === 1 ? '' : 's'}, ${fields} layer${fields === 1 ? '' : 's'}, ${s.ws.guides?.length || 0} guide lines, ${s.images.length} orthomosaic${s.images.length === 1 ? '' : 's'}${bytes ? ` (${fmtBytes(bytes)})` : ''}.`),
      status,
      sharedBox,
      canFolder() ? choice('bk-folder', 'Back up to a folder…', 'Everything: seasons, layers, styles, guide lines, settings, and the picture files copied next to them. Carry the folder to the other computer on a disk.', run(async () => {
        const r = await saveToFolder(say);
        if (!r) return;
        say(`Done: folder "${r.name}"${r.copied ? ` with ${r.copied} picture${r.copied === 1 ? '' : 's'}` : ''}.${r.skipped.length ? ` Not copied, because the file cannot be read now: ${r.skipped.join(', ')}. Choose the file again in the list of images, then back up once more.` : ''}`);
      })) : null,
      choice('bk-file', 'Download one backup file', canFolder() ? 'The same without the picture files, but with a light preview of each. Open it on a phone to see the orthomosaics there.' : 'Seasons, layers, styles, guide lines, settings and a light preview of each orthomosaic. This browser cannot write folders, so for full resolution carry the picture files along yourself.', run(async () => { await saveFile(say); say(''); })),
      canFolder() ? choice('bk-open-folder', 'Restore from a folder…', 'Choose the backup folder. The pictures in it are read from where they lie, at full resolution.', run(async () => {
        let root;
        try { root = await window.showDirectoryPicker({ mode: 'read', id: 'planner-backup' }); } catch (ex) { if (ex.name !== 'AbortError') toast(`The folder could not be opened: ${ex.message}`, 'bad'); return; }
        const entries = await entriesOf(root);
        if (!entries.length) { toast(`This folder holds no backup: the file ${B.BACKUP_FILE} is missing.`, 'bad'); return; }
        if ((await restore(entries, say)) !== false) sheet.close();
      })) : null,
      choice('bk-open-files', 'Restore from files…', 'Choose the backup file, and with it the picture files (.tif) if you have them. A workspace file works here too.', () => input.click()),
      input,
      h('div', { id: 'bk-mgis' }, h('h3', {}, 'As MiniGIS project files'),
        h('p', { class: 'muted' }, 'The layers with their tables and labels as .mgis2x files, in the coordinate system of the map. Orthomosaics, colours and guide lines are not in them; a trial is written as its plots and lines. These files read back here and in MGIS2X Manager; they have not been tried in MiniGIS itself, so open one there before you rely on it.'),
        seasons.length ? h('label', { class: 'bk-pick' }, 'Season ', seasonPick) : null,
        ...MGIS_CHOICES.filter((c) => (c.key === 'permanent' ? s.ws.groups.some((g) => g.permanent) : c.key === 'all' ? s.ws.groups.length : seasons.length))
          .map((c) => choice(`bk-mgis-${c.key}`, c.key === 'season' ? 'The season chosen above as a MiniGIS file' : c.label, c.sub, run(async () => { saveMgis(c.key, seasonPick.value, say); })))),
      h('p', { class: 'muted' }, 'Keys of satellite sources are never written to a backup; type them in again under Settings. The files you back up from are only read.')) });
    fillShared();
    return sheet;
  }

  return { open, restore, saveToFolder, saveMgis, text, publish, openShared, checkShared, shared };
}
