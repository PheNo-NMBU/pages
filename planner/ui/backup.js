// Backup of everything to a folder, and restoring it on this or another computer.
import { download, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { timeStamp } from '../../mgis2x/exporter.js';
import * as B from '../backup.js';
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
    const skipped = [];
    let copied = 0;
    if (recs.length) {
      const imgDir = await dir.getDirectoryHandle(B.IMAGE_DIR, { create: true });
      for (let i = 0; i < recs.length; i++) {
        const file = await images.fileOf(recs[i].id);
        if (!file) { skipped.push(recs[i].name); continue; }
        const w = await (await imgDir.getFileHandle(list[i].file.split('/').pop(), { create: true })).createWritable();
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
    }
    return { name, copied, skipped };
  }

  async function saveFile(say = () => {}) {
    const name = `planner-backup_${timeStamp(new Date())}.json`;
    download(name, await text(say), 'application/json');
    toast(`Saved ${name} to your downloads. ${S().images.length ? 'The picture files are not in it, only a light preview of each: enough to see them on a phone. For full resolution carry the files along and choose them together with this file when you restore.' : ''}`);
  }

  /**
   * Bring a backup back. `entries`: the files at hand ({name, size, getFile(), handle?}); one of them is the backup file.
   * @returns {Promise<boolean>}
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
    return true;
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
    const add = async (x) => { const f = await x.hd.getFile(); out.push({ name: x.name, size: f.size, getFile: async () => f, handle: x.hd }); };
    for (const x of items) {
      if (x.hd.kind === 'file') await add(x);
      else if (x.name === B.IMAGE_DIR) for (const y of await list(x.hd)) if (y.hd.kind === 'file') await add(y);
    }
    return out;
  }

  function open() {
    const s = S(), fields = Object.keys(s.ws.fields).length, bytes = s.images.reduce((a, r) => a + (r.size || 0), 0);
    const status = h('p', { class: 'note', id: 'bk-status', hidden: true });
    const say = (t) => { status.textContent = t; status.hidden = !t; };
    const run = (fn) => async () => { if (busy) return; busy = true; try { await fn(); } catch (ex) { toast(`That did not work: ${ex.message}`, 'bad'); } finally { busy = false; } };
    const input = h('input', { type: 'file', id: 'bk-files', multiple: true, accept: '.json,.tif,.tiff', hidden: true, onchange: run(async () => {
      const files = [...input.files]; input.value = '';
      if (files.length && await restore(files.map((f) => ({ name: f.name, size: f.size, getFile: async () => f })), say)) sheet.close();
    }) });
    const choice = (id, label, sub, fn) => h('button', { class: 'choice', id, onclick: fn }, h('span', {}, h('div', {}, label), h('div', { class: 'sub' }, sub)));
    const sheet = openSheet({ title: 'Backup and restore', body: h('div', {},
      h('p', { class: 'muted', id: 'bk-what' }, `Here now: ${s.ws.groups.length} season${s.ws.groups.length === 1 ? '' : 's'} or group${s.ws.groups.length === 1 ? '' : 's'}, ${fields} layer${fields === 1 ? '' : 's'}, ${s.ws.guides?.length || 0} guide lines, ${s.images.length} orthomosaic${s.images.length === 1 ? '' : 's'}${bytes ? ` (${fmtBytes(bytes)})` : ''}.`),
      status,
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
        if (await restore(entries, say)) sheet.close();
      })) : null,
      choice('bk-open-files', 'Restore from files…', 'Choose the backup file, and with it the picture files (.tif) if you have them. A workspace file works here too.', () => input.click()),
      input,
      h('p', { class: 'muted' }, 'Keys of satellite sources are never written to a backup; type them in again under Settings. The files you back up from are only read.')) });
    return sheet;
  }

  return { open, restore, saveToFolder, text };
}
