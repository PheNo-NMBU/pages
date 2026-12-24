// The user's images (orthomosaics) in the panel: adding, the list with its order, the menu.
// An image is shown from the user's own file at full resolution; only small levels for looking
// from far away are made and kept here, and only when the file does not carry them.

import { tx, shownText, locale } from '../../mgis2x/i18n.js';
import { $, esc, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { loadPref, savePref } from '../../mgis2x/ui/store.js';
import * as O from '../orthonames.js';
import { svgIcon } from './menuicons.js';
import * as PV from '../preview.js';
import { findDoubles, safeDoubles } from '../orthodoubles.js';
import { epsgInfo } from '../../mgis2x/utm.js';
import { TiffError, openTiff } from '../tiff.js';
import { fileReader } from '../blocks.js';
import { planLevels } from '../pyramid.js';
import { conversionName, datumOf, transformer, zoneFor, zoneName } from '../crs.js';
import { bareImage, canRemember, contentPrint, copyImage, findSource, fingerprint, sameFile, importLevels, keepStorage, keptCopy, keptLevels, keptVersion, listImages, openTiles, prepareImage, removeCopy,
  removeImage, saveImage, moved, sortedImages, storageEstimate, unlockSource } from '../imagestore.js';

const BYTES_PER_PIXEL = 0.5;      // measured size of a kept small level, per pixel of it
const SORTS = [
  { key: 'name', label: tx('Name, A to Z') }, { key: 'name-desc', label: tx('Name, Z to A') },
  { key: 'date', label: tx('Date in the name, newest on top') },
  { key: 'new', label: tx('Added last, first') }, { key: 'old', label: tx('Added first, first') },
];
const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></g></svg>';
export function setupImages({ S, store, setWs, mapview, toast, ask, confirmSheet, supportedEpsg, closeLayerSheet, fmtInt, fmtBytes, sw, shiftImage, unshiftImage }) {
  const tiles = new Map();          // image id -> opened image (see imagestore.openTiles)
  const files = new Map();          // image id -> the file it is read from now
  const live = h('div', { class: 'sronly', 'aria-live': 'polite', id: 'images-live' });
  document.body.append(live);
  let pendingId = null;             // the entry a chosen file is meant for

  const find = (id) => S().images.find((r) => r.id === id);
  const fmtTime = (ms) => (ms >= 90000 ? `${Math.round(ms / 60000)} min` : `${Math.max(1, Math.round(ms / 1000))} s`);

  async function setImage(id, patch) {
    const images = S().images.map((r) => (r.id === id ? { ...r, ...patch } : r));
    store.set({ images });
    await saveImage(images.find((r) => r.id === id));
  }

  async function setOrder(list, said) {
    const images = list.map((r, k) => ({ ...r, order: k }));
    store.set({ images });
    for (const r of images) await saveImage(r);
    if (said) live.textContent = said;
  }

  async function show(id, file, light = false) {
    const next = await openTiles(id, file, { light }), old = tiles.get(id);
    // the tile workers know a picture by its id: opening it from its file again replaced what they held, so closing the old
    // one would close the new one too, and anything still drawing from the old one (a check of a flight) would fail
    const reopened = !!file && !next.light && next.meta.levels.some((L) => L.from === 'file');
    if (old && old !== next && !reopened) old.close();
    tiles.set(id, next);
    if (file) files.set(id, file); else files.delete(id);
  }
  function hide(id) {
    tiles.get(id)?.close();
    tiles.delete(id);
    files.delete(id);
  }

  // ---- adding -------------------------------------------------------------------------------------------------

  /** Open the file chooser. Where the browser can, the place of the file is remembered, so it need not be chosen again. */
  async function pick(forId = null) {
    if (!canRemember()) { pendingId = forId; $('#file-images').click(); return; }
    let handles;
    try {
      handles = await window.showOpenFilePicker({ multiple: !forId, id: 'planner-images',
        types: [{ description: tx('Orthomosaics (GeoTIFF)'), accept: { 'image/tiff': ['.tif', '.tiff'] } }] });
    } catch (ex) {
      if (ex.name === 'AbortError') return;
      pendingId = forId; $('#file-images').click();       // the chooser is not allowed here: the plain one works everywhere
      return;
    }
    await add(await Promise.all(handles.map(async (handle) => ({ file: await handle.getFile(), handle }))), forId);
  }

  /** @param {{file: File, handle?: object|Promise<object>|null}[]} entries */
  /** `quiet`: no word for each picture that went well (a restore says it once for all).
   *  `auto`: small levels a file lacks are made in the background by themselves. Pictures the user adds get them; pictures that come
   *  with a workspace or a shared folder do not: they are shown from the file at once, and making the levels is offered instead. */
  async function add(entries, forId = null, { quiet = false, onEach = () => {}, auto = !quiet } = {}) {
    const bare = [];
    // one message for the whole batch, changed as each picture is done, instead of one more for every picture
    const n = entries.length;
    for (const [i, e] of entries.entries()) {
      // removed from this computer on purpose: a workspace or the sync folder does not bring it back; adding it by hand does
      if (!quiet && !forId) undismiss(e.file);
      else if (isDismissed(e.file)) { onEach(e.file.name); continue; }
      const note = quiet ? () => {} : (t) => toast(n > 1 ? tx`${i + 1} of ${n}: ${t}` : t, '', false, 'ortho-add');
      try { const id = await addOne(e.file, await e.handle || null, forId, note, e.where || '', auto); if (id && !auto && find(id)?.pending) bare.push(id); } catch (ex) { toast(`${e.file.name}: ${ex.message}`, 'bad'); }
      onEach(e.file.name);
    }
    if (bare.length) {
      const one = bare.length === 1;
      toast(tx`${one ? find(bare[0]).name : tx`${bare.length} orthomosaics`} ${one ? 'is' : 'are'} not cloud optimized (no small levels for zooming out). ${one ? 'It is' : 'They are'} shown straight from the file when you zoom in. To zoom out over ${one ? 'it' : 'them'}, use Make small levels in My images: that runs in the background. Saving ${one ? 'it' : 'them'} as a Cloud Optimized GeoTIFF makes this unnecessary.`, 'warn', true, 'ortho-bare');
    }
  }
  // ---- pictures removed from this computer only: name and size, kept in this browser ----
  const DISMISS_KEY = 'planner-removed-orthos';
  const dkey = (x) => `${String(x.name).toLowerCase()}|${x.size}`;
  const dismissed = () => { try { return new Set(JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]')); } catch { return new Set(); } };
  const isDismissed = (x) => dismissed().has(dkey(x));
  const setDismissed = (set) => { try { localStorage.setItem(DISMISS_KEY, JSON.stringify([...set])); } catch { /* private mode */ } };
  function dismiss(x) { const d = dismissed(); d.add(dkey(x)); setDismissed(d); }
  function undismiss(x) { const d = dismissed(); if (d.delete(dkey(x))) setDismissed(d); }

  /** Take pictures off the list (what was kept for them goes too; the files are not touched). */
  async function drop(ids) {
    const set = new Set(ids);
    for (const id of set) { stopLevels(id); hide(id); await removeImage(id); }
    store.set({ images: S().images.filter((x) => !set.has(x.id)) });
  }

  /**
   * One file listed twice (picked by hand and read again from the sync folder, by a version before 0.72): one entry stays,
   * the others leave the list. The files are not touched, and nothing is kept away from later restores.
   * `safe`: only where the entry that stays is on the map and none that goes is (done by itself after a restore).
   * @returns how many entries left the list
   */
  async function tidyDoubles({ safe = false } = {}) {
    const all = findDoubles(S().images, inFolder), list = safe ? safeDoubles(all) : all;
    for (const d of list) if (Object.keys(d.carry).length) await setImage(d.keep.id, d.carry);
    const ids = list.flatMap((d) => d.drop.map((r) => r.id));
    if (ids.length) await drop(ids);
    return ids.length;
  }

  const addFiles = (files, forId = null) => add(files.map((file) => ({ file })), forId);
  // small levels made on another computer, offered by a backup or a shared folder: 'name|size' -> files
  const offered = new Map();
  const offerLevels = (list) => { for (const x of list) offered.set(`${x.name.toLowerCase()}|${x.size}`, x.files); };

  function fromInput(e) {
    const files = [...e.target.files];
    e.target.value = '';
    const forId = pendingId;
    pendingId = null;
    return addFiles(forId ? files.slice(0, 1) : files, forId);
  }

  const laterHint = (handle) => (handle ? '' : tx(' The next time you open this page, choose the file again, or use "Keep a copy in this browser" in its menu.'));

  /** @returns the id of the picture on the map, or nothing when it was not added */
  async function addOne(file, handle, forId, note = toast, where = '', auto = true) {
    let id = await fingerprint(file);
    const print = await contentPrint(file);
    // the date of a file changes when it is synced or copied: the same name, size and content is the same picture
    if (forId && id !== forId) {
      if (!(await sameFile(find(forId), file, print))) { toast(tx`${file.name} is not the file this entry was made from (name, size or content differ).`, 'bad'); return; }
      id = forId;
    } else if (!find(id)) {
      // the full file of a light picture takes its place, with its season, order and opacity
      const nm = file.name.toLowerCase();
      const same = S().images.find((r) => !r.preview && r.print === print) || S().images.find((r) => r.light && !r.print && r.size === file.size && String(r.name).toLowerCase() === nm);
      if (same) id = same.id;
      // an entry from before 0.54 has no fingerprint of its content: name and size are all there is to go by
      else {
        const older = S().images.find((r) => !r.preview && !r.light && !r.print && r.size === file.size && String(r.name).toLowerCase() === nm);
        if (older) id = older.id;
      }
    }
    const known = find(id), kept = await keptVersion(id);
    if (known && kept === 2) {
      await show(id, file);
      await setImage(id, { visible: true, status: 'ready', old: false, light: false, lastModified: file.lastModified, print, ...(handle ? { handle } : {}), ...(where ? { where } : {}) });
      note(tx`${file.name} is ${known.light ? tx('now shown at full quality') : tx('known: shown at once')}.`);
      if (known.pending && auto) makeLevels(id);
      setTimeout(() => mapview.fit(mapview.imageExtent(id)), 60);
      return id;
    }
    const tiff = await openTiff(fileReader(file), file.size, { decodeJpeg: async () => new Uint8ClampedArray(0) }).catch((ex) => { throw ex instanceof TiffError ? ex : new Error(tx`could not be read (${ex.message})`); });
    if (tiff.geo.problem) throw new Error(tiff.geo.problem);
    const epsg = known?.geo?.epsg || await supportedEpsg(tiff.geo.epsg, file.name);
    if (!epsg) return;
    const plan = planLevels(tiff), toMake = plan.filter((L) => L.from === 'store');

    const finish = async (done) => {
      const order = Math.min(0, ...S().images.map((r) => r.order ?? 0)) - 1;
      const copy = await keptCopy(id);
      const rec = { ...(known || { added: new Date().toISOString(), opacity: 100, order }), id, v: 2, name: file.name, size: file.size, lastModified: file.lastModified, print,
        width: done.width, height: done.height, geo: { ...done.geo, epsg, epsgInFile: tiff.geo.epsg }, bytes: done.bytes, ms: done.ms, packing: tiff.compression,
        tiled: tiff.tiled, inFile: done.inFile, made: done.made, pending: done.pending || 0, kept: !!copy, notes: done.notes, status: 'ready', visible: true, old: false, handle: handle || known?.handle || null,
        where: where || (file.webkitRelativePath ? file.webkitRelativePath : '') || (known?.light ? '' : known?.where) || '' };
      await saveImage(rec);
      for (const p of S().images.filter((x) => (x.preview || x.light) && x.id !== id && x.size === file.size && x.name.toLowerCase() === file.name.toLowerCase())) { hide(p.id); await removeImage(p.id); }     // the file takes the place of its preview
      await show(id, file);
      let ws = S().ws;
      if (!ws.zone) { ws = { ...ws, zone: epsgInfo(epsg).kind === 'utm' ? epsg : zoneFor(done.geo.originX, done.geo.originY) }; setWs(ws); }
      const images = await listImages();
      for (const r of images) r.status = r.id === id ? 'ready' : find(r.id)?.status || 'missing';
      store.set({ images });
      setTimeout(() => mapview.fit(mapview.imageExtent(id)), 60);
      return rec;
    };

    const carried = toMake.length && offered.get(`${file.name.toLowerCase()}|${file.size}`);
    if (carried) {     // made once on another computer and carried here with the picture: nothing to make again
      const meta = await importLevels(id, carried, (m) => m.width === tiff.width && m.height === tiff.height && m.levels.length === plan.length);
      if (meta) {
        await finish({ width: tiff.width, height: tiff.height, geo: tiff.geo, bytes: meta.bytes || 0, inFile: plan.filter((L) => L.from === 'file').length - 1, made: toMake.length, ms: 0, notes: tiff.notes });
        note(tx`${file.name} is on the map: its small levels came along from the other computer, so nothing was made again.${laterHint(handle)}`);
        return id;
      }
    }
    if (!toMake.length) {       // the file carries its own small levels: nothing to make, nothing to wait for
      const done = await prepareImage(file, id).promise;
      await finish(done);
      note(tx`${file.name} is on the map at full resolution, read straight from your file.${laterHint(handle)}`);
      return id;
    }
    // not cloud optimized: on the map at once, read from the file when zoomed in; the small levels for zooming out are made
    // in the background (or offered), and nothing waits for them
    await finish(await bareImage(file, id).promise);
    if (auto) {
      makeLevels(id, { quietStart: true });
      note(tx`${file.name} is on the map: zoom in to see it at full resolution. It is not cloud optimized, so small levels for zooming out are being made in the background; you can keep working.${laterHint(handle)}`);
    }
    return id;
  }

  // ---- small levels for zooming out, made in the background, one picture at a time ------------------------------

  const levelJobs = new Map();      // image id -> {job, done (0..1), queued}
  const levelQueue = [];
  let levelTick = 0;
  /** How far the background work on a picture is, in words, or ''. */
  const levelState = (id) => { const j = levelJobs.get(id); return !j ? '' : j.queued ? 'waiting' : `${Math.round(j.done * 100)} %`; };
  const needsLevels = (r) => r && r.pending && r.status === 'ready' && !r.preview && !r.light && files.has(r.id);

  /** Queue a picture for its small levels. Returns false when it cannot be done now (the file is not open here, or no space). */
  async function makeLevels(id, { quietStart = false } = {}) {
    const r = find(id);
    if (!needsLevels(r) || levelJobs.has(id)) return levelJobs.has(id);
    const need = (r.pending ? planLevels({ width: r.width, height: r.height, overviews: [] }).slice(1).reduce((a, L) => a + L.w * L.h, 0) / 4 ** (r.inFile || 0) : 0) * BYTES_PER_PIXEL;
    const space = await storageEstimate(), free = space.quota ? space.quota - space.used : Infinity;
    if (need > free) { toast(tx`${r.name}: not enough space in this browser for its small levels (about ${fmtBytes(need)}, ${fmtBytes(free)} free). It stays shown from the file when zoomed in.`, 'warn', true); return false; }
    keepStorage();
    levelJobs.set(id, { job: null, done: 0, queued: true });
    levelQueue.push(id);
    if (!quietStart) refresh();
    runLevels();
    return true;
  }

  function stopLevels(id) {
    const j = levelJobs.get(id);
    if (!j) return;
    if (j.job) j.job.cancel();
    else { levelJobs.delete(id); levelQueue.splice(levelQueue.indexOf(id), 1); refresh(); }
  }

  const refresh = () => store.set({ images: [...S().images] });
  /** The words on a picture's row only, without drawing the whole list again. */
  function showProgress(id) {
    const el = document.querySelector(`[data-image="${CSS.escape(id)}"] .ilevels`);
    if (el) el.textContent = tx`Making small levels in the background: ${levelState(id)}`;
  }

  let levelRunning = false;
  async function runLevels() {
    if (levelRunning) return;
    levelRunning = true;
    try {
      while (levelQueue.length) {
        const id = levelQueue.shift(), state = levelJobs.get(id), file = files.get(id);
        if (!state) continue;
        if (!file || !find(id)) { levelJobs.delete(id); continue; }
        state.queued = false;
        refresh();
        const t0 = Date.now();
        state.job = prepareImage(file, id, { onProgress: (p) => {
          state.done = p.done;
          if (Date.now() - levelTick > 500) { levelTick = Date.now(); showProgress(id); }
        } }, { background: true });
        try {
          const done = await state.job.promise;
          levelJobs.delete(id);
          const r = find(id);
          if (!r) continue;          // removed meanwhile
          await patch(id, { pending: null, made: done.made, bytes: done.bytes, ms: done.ms, inFile: done.inFile });
          if (files.get(id) === file) { await show(id, file); refresh(); }      // the map now uses the small levels too
          toast(tx`${r.name}: small levels made in ${fmtTime(Date.now() - t0)} (${fmtBytes(done.bytes)}). It now shows when zoomed out as well.`, '', false, 'ortho-levels');
        } catch (ex) {
          levelJobs.delete(id);
          refresh();
          const r = find(id);
          if (ex.name !== 'Cancelled' && r) toast(tx`${r.name}: the small levels could not be made (${ex.message}). It stays shown from the file when zoomed in.`, 'warn', true);
        }
      }
    } finally { levelRunning = false; }
  }

  /** Read the catalogue at the start and open every image whose file can be found without asking. */
  async function load() {
    let images = [];
    try {
      images = await listImages();
      for (const r of images) {
        if (r.preview) { tiles.set(r.id, { preview: r.previewData, close() {} }); r.status = 'ready'; continue; }     // here only as a light picture from a backup
        if (r.light) { try { await show(r.id, null, true); r.status = 'ready'; } catch { r.status = 'missing'; } continue; }     // half resolution and less, from the levels; the file is not opened
        const kept = await keptVersion(r.id);
        r.old = kept === 1;
        if (kept === 1) { await show(r.id, null); r.status = 'ready'; continue; }
        const src = kept === 2 ? await findSource(r) : null;
        r.kept = !!(await keptCopy(r.id));
        if (src?.file) { try { await show(r.id, src.file); r.status = 'ready'; } catch { r.status = 'missing'; } }
        else r.status = src?.locked ? 'locked' : 'missing';
      }
    } catch { images = []; /* no image storage in this browser: the list stays empty */ }
    return images;
  }

  async function allow(id) {
    const r = find(id), src = await unlockSource(r);
    if (src?.file) { await show(id, src.file); await setImage(id, { status: 'ready' }); return; }
    if (src?.locked) { toast(tx`${r.name}: the browser did not give leave to read the file.`, 'warn'); return; }
    await setImage(id, { status: 'missing' });
    toast(tx`${r.name} is no longer where it was, or was changed. Choose the file.`, 'warn');
  }

  /** The map could not read from the file any more (moved, renamed, changed, or the disk is gone). */
  function lost(id) {
    const r = find(id);
    if (!r || r.status !== 'ready') return;
    hide(id);
    setImage(id, { status: 'missing' });
    toast(tx`${r.name} can no longer be read: was the file moved or changed, or its disk taken out? Choose the file again.`, 'warn', true);
  }

  // ---- the list ------------------------------------------------------------------------------------------------

  // ---- the list: one list in drawing order, or in groups read from the names ("yyyymmdd location drone") --------------
  let groupBy = loadPref('imagesBy', null), shut = new Set(loadPref('imagesShut', []));
  /** How the list is grouped now: the user's choice, else by season as soon as a name starts with a date. */
  const grouping = () => groupBy || (S().images.some((r) => O.parseOrthoName(r.name)) ? 'season' : 'list');
  const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /** Where a picture lies on the map: [minX, minY, maxX, maxY] in the map's system (or the picture's own when none is set). */
  function footprint(r) {
    if (!r?.geo?.resX || !r.width) return null;
    const sh = r.shift || [0, 0], x0 = r.geo.originX + sh[0], y1 = r.geo.originY + sh[1], x1 = x0 + r.width * r.geo.resX, y0 = y1 - r.height * Math.abs(r.geo.resY);
    const to = S().ws.zone || r.geo.epsg, tf = transformer(r.geo.epsg, to);
    if (!tf) return null;
    const pts = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map((p) => tf(p.slice()));
    return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  }
  /** The name of the field that lies most under an area, for naming a group of pictures. */
  function fieldNameAt(ex) {
    const ws = S().ws;
    let best = '', most = 0;
    for (const g of ws.groups) for (const id of g.fields) {
      const f = ws.fields[id], e = f && mapview.fieldExtent(id);
      if (!e) continue;
      const w = Math.min(e[2], ex[2]) - Math.max(e[0], ex[0]), hh = Math.min(e[3], ex[3]) - Math.max(e[1], ex[1]);
      if (w > 0 && hh > 0 && w * hh > most) { most = w * hh; best = f.name; }
    }
    return best;
  }
  const groupsNow = () => O.groupImages(S().images, grouping(), { extentOf: footprint, nameOf: fieldNameAt });
  const groupOf = (key) => groupsNow().find((g) => g.key === key);
  /** The picture drawn on top at a place on the map (in the map's system), or null. */
  function topAt(p) {
    for (const r of S().images) {
      if (r.status !== 'ready' || r.visible === false) continue;
      const e = footprint(r);
      if (e && p[0] >= e[0] && p[0] <= e[2] && p[1] >= e[1] && p[1] <= e[3]) return r;
    }
    return null;
  }
  /** What to say about a picture under the pointer: its date, place and drone from the name, and the field under it. */
  function describe(r, p) {
    const facts = O.nameFacts(r.name), field = fieldNameAt([p[0] - 0.5, p[1] - 0.5, p[0] + 0.5, p[1] + 0.5]);
    return { facts: facts || r.name, field, name: r.name };
  }

  /** Change one picture's record; a value of null takes the key away. */
  async function patch(id, change) {
    const r = find(id);
    if (!r) return;
    const next = { ...r, ...change };
    for (const [k, v] of Object.entries(change)) if (v === null) delete next[k];
    store.set({ images: S().images.map((x) => (x.id === id ? next : x)) });
    await saveImage(next);
  }

  async function setMany(ids, patch) {
    const set = new Set(ids), images = S().images.map((r) => (set.has(r.id) ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r));
    store.set({ images });
    for (const r of images) if (set.has(r.id)) await saveImage(r);
  }

  function rowHtml(r, n, s, ws, grouped) {
    const ready = r.status === 'ready', facts = O.nameFacts(r.name);
    const mix = ws.zone && datumOf(r.geo.epsg) && datumOf(ws.zone) && datumOf(r.geo.epsg) !== datumOf(ws.zone);
    let out = `<div class="pimg${grouped ? ' ingroup' : ''}" data-image="${esc(r.id)}"><div class="prow">
        ${n > 1 && !grouped ? `<button class="draghandle" data-act="i-drag" data-id="${esc(r.id)}" data-own-touch aria-label="${tx`Move ${esc(r.name)}: drag, or press the up or down arrow key`}" title="${tx`Drag to change the order`}">${GRIP}</button>` : ''}
        ${sw(r.visible !== false && ready, 'i-toggle', r.id, tx`Show ${r.name}`, ready ? '' : 'disabled')}
        <button class="grow" data-act="i-zoom" data-id="${esc(r.id)}" title="${tx`Zoom to this image`}"><span><div class="pname inames"><span class="pn" title="${esc(r.name)}">${esc(r.name)}</span><span class="itags">${r.shift ? itag('moved', 'move', tx('Moved into place by hand; the file is unchanged')) : ''}${r.preview ? itag('preview', 'toggle', tx('Preview: a light picture from a backup; the full file is not on this device')) : ''}${r.light ? itag('light', 'feather', tx('Light: half resolution and less, from the prepared levels; the full file is not opened on this computer')) : ''}${folderTag(r)}${r.pending && !r.preview && !r.light ? itag('notcog', 'layers', tx('Not cloud optimized: no small levels for zooming out yet. Shown from the file when zoomed in')) : ''}${r.status === 'missing' || r.status === 'locked' ? itag('missing', 'missing', tx('Not available: the file is not here')) : ''}</span></div>
          ${s.imagesCompact ? '' : `<div class="psub">${facts ? `${esc(facts)} · ` : ''}${fmtInt(r.width)} × ${fmtInt(r.height)} · ${esc(zoneName(r.geo.epsg))}</div>`}
          ${r.status === 'missing' ? `<div class="pwarn">${tx`Choose the file again to show it.`}</div>` : ''}
          ${ready && r.pending && !r.preview && !r.light ? `<div class="pnote ilevels">${levelJobs.has(r.id) ? tx`Making small levels in the background: ${levelState(r.id)}` : tx('Not cloud optimized: zoom in to see it. Make small levels to see it from further out.')}</div>` : ''}
          ${r.status === 'locked' ? `<div class="pwarn">${tx`The browser asks before it reads the file again.`}</div>` : ''}
          ${r.old && ready ? `<div class="pwarn">${tx`An older, reduced copy is shown. Choose the file once to see it at full resolution.`}</div>` : ''}
          ${mix ? `<div class="pwarn">${tx`${datumOf(r.geo.epsg)} image on an ${datumOf(ws.zone)} map: it may sit up to about 0.8 m off.`}</div>` : ''}</span></button>
        <button class="iconbtn" data-act="i-menu" data-id="${esc(r.id)}" aria-label="${tx`More for ${esc(r.name)}`}">⋯</button></div>`;
    if (r.status === 'missing' || (r.old && ready)) out += `<div class="pact"><button class="btn small" data-act="i-file" data-id="${esc(r.id)}">${tx`Choose the file`}</button></div>`;
    if (r.status === 'locked') out += `<div class="pact"><button class="btn small" data-act="i-allow" data-id="${esc(r.id)}">${tx`Allow`}</button></div>`;
    if (needsLevels(r)) out += `<div class="pact">${levelJobs.has(r.id) ? `<button class="btn small" data-act="i-levels-stop" data-id="${esc(r.id)}">${tx`Stop`}</button>` : `<button class="btn small" data-act="i-levels" data-id="${esc(r.id)}" title="${tx`Made in the background; the picture stays on the map and you can keep working`}">${tx`Make small levels`}</button>`}</div>`;
    if (ready && !s.imagesCompact) out += `<div class="prange"><input type="range" min="0" max="100" step="5" value="${r.opacity ?? 100}" data-act="i-opacity" data-id="${esc(r.id)}" aria-label="${tx`Opacity of ${esc(r.name)}`}"><span>${r.opacity ?? 100} %</span></div>`;
    return `${out}</div>`;
  }

  function panelHtml() {
    const s = S(), ws = s.ws, n = s.images.length, by = grouping(), grouped = by !== 'list';
    // every way of listing them as an icon button in plain sight, with the rest of the list's buttons beside them
    const ICONS = { season: 'calendar', area: 'area', location: 'goto', drone: 'flight', list: 'field' };
    const ib = (act, id, icon, tip, pressed = null, extra = '') => `<button class="iconbtn secbtn" data-act="${act}"${id ? ` data-id="${id}"` : ''} title="${esc(tip)}" aria-label="${esc(tip)}"${pressed === null ? '' : ` aria-pressed="${pressed}"`}${extra}>${svgIcon(icon)}</button>`;
    const anyOn = s.images.some((r) => r.visible !== false && r.status === 'ready'), gone = unavailable().length, keys = grouped ? groupsNow().map((g) => g.key) : [], allShut = keys.length && keys.every((k) => shut.has(k));
    let out = `<div class="psec"><h3>${tx`My images`}</h3><span class="secbtns">${n ? ib('i-all', '', anyOn ? 'showall' : 'hideall', anyOn ? tx('Hide every image') : tx('Show every image'), anyOn) : ''}${keys.length > 1 ? ib('i-allopen', '', allShut ? 'down' : 'up', allShut ? tx('Open every group') : tx('Close every group')) : ''}${n > 1 ? ib('i-sort', '', 'sortaz', tx('Sort: which picture is drawn on top')) : ''}${gone ? ib('i-clear-gone', '', 'remove', tx`Clear ${gone} image${gone === 1 ? '' : 's'} that ${gone === 1 ? 'is' : 'are'} not available here`, null, ' id="i-clear-gone"') : ''}${n ? `<button class="btn small" data-act="i-manage" id="i-manage" title="${tx`Where each orthomosaic is, whether it is in the sync folder, optimized and has a light version, and how it is shown in this browser`}">${tx`Manage`}</button>` : ''}<button class="btn small" data-act="add-images">${tx`Add image`}</button></span></div>`;
    if (n > 1) out += `<div class="ptypes imgby" role="group" aria-label="${tx`List the images`}">${O.GROUPINGS.map((g) => ib('i-by', g.key, ICONS[g.key] || 'dot', `${g.label}: ${g.sub}`, by === g.key)).join('')}<span class="imgsep"></span>${ib('i-compact', '', s.imagesCompact !== false ? 'names' : 'details', s.imagesCompact !== false ? tx('Show details under each name') : tx('Names only'), s.imagesCompact === false)}</div>`;
    const lacking = s.images.filter((r) => needsLevels(r) && !levelJobs.has(r.id));
    if (lacking.length > 1) out += `<div class="pact"><button class="btn small" data-act="i-levels-all" title="${tx`One picture after another, in the background`}">${tx`Make small levels for all ${lacking.length} not cloud optimized`}</button></div>`;
    if (!n) out += `<div class="pnote">${tx`Orthomosaics (GeoTIFF) are shown at full resolution, read from your own file. They stay listed here until you remove them.`}</div>`;
    if (!grouped) { for (const r of s.images) out += rowHtml(r, n, s, ws, false); return out; }
    for (const g of groupsNow()) {
      const ready = g.items.filter((r) => r.status === 'ready'), on = ready.filter((r) => r.visible !== false).length, open = !shut.has(g.key);
      out += `<div class="prow igroup" data-igroup="${esc(g.key)}">${sw(on > 0, 'i-gtoggle', g.key, tx`Show the images of ${g.label}`, ready.length ? '' : 'disabled')}
        <button class="grow" data-act="i-gzoom" data-id="${esc(g.key)}" title="${tx`Zoom to the images shown of ${esc(g.label)}`}"><span><div class="pname">${esc(g.label)}</div><div class="psub">${tx`${on} of ${g.items.length} shown`}</div></span></button>
        <button class="iconbtn" data-act="i-gexpand" data-id="${esc(g.key)}" aria-expanded="${open}" aria-label="${tx`Show the images of ${esc(g.label)}`}">${CHEV}</button>
        <button class="iconbtn" data-act="i-gmenu" data-id="${esc(g.key)}" aria-label="${tx`More for ${esc(g.label)}`}">⋯</button></div>`;
      if (open) for (const r of g.items) out += rowHtml(r, n, s, ws, true);
    }
    return out;
  }

  async function groupingMenu() {
    const compact = S().imagesCompact !== false;
    const key = await ask(tx('List the images'), [{ head: tx('Group') }, ...O.GROUPINGS.map((g) => ({ ...g })), { head: tx('Show') },
      { key: 'x-compact', icon: compact ? 'names' : 'compact', label: compact ? tx('Show details') : tx('Names only'), sub: compact ? tx('Date, place, size and opacity under each name') : tx('One short line for each picture') },
], grouping());
    if (!key) return;
    if (key === 'x-compact') { store.set({ imagesCompact: !compact }); savePref('imagesCompact', !compact); return; }
    setGrouping(key);
  }
  function setGrouping(key) {
    groupBy = key; savePref('imagesBy', key);
    shut = new Set(); savePref('imagesShut', []);
    store.set({ images: [...S().images] });
  }

  async function groupMenu(key) {
    const g = groupOf(key);
    if (!g) return;
    const ready = g.items.filter((r) => r.status === 'ready'), ids = ready.map((r) => r.id), newest = O.newestPerLocation(ready);
    const pick = await ask(tx`${g.label}: ${g.items.length} image${g.items.length === 1 ? '' : 's'}`, [
      { key: 'all', label: tx('Show all') }, { key: 'none', label: tx('Hide all') },
      ...(newest.size && newest.size < ready.length ? [{ key: 'newest', label: tx('Show only the newest of each location'), sub: tx('By the date at the start of the name; the others here are hidden') }] : []),
      { key: 'only', label: tx('Show only these'), sub: tx('Hides every image outside this group') },
      { key: 'opacity', label: tx('Opacity for all of them…') }, { key: 'top', label: tx('Draw them on top of the other images') }, { key: 'zoom', label: tx('Zoom to') },
    ]);
    if (pick === 'all') await setMany(ids, { visible: true });
    else if (pick === 'none') await setMany(ids, { visible: false });
    else if (pick === 'newest') await setMany(ids, (r) => ({ visible: newest.has(r.id) }));
    else if (pick === 'only') { const mine = new Set(ids); await setMany(S().images.map((r) => r.id), (r) => ({ visible: mine.has(r.id) })); }
    else if (pick === 'opacity') {
      const v = await ask(tx('Opacity'), [100, 80, 60, 40, 20].map((x) => ({ key: String(x), label: `${x} %` })));
      if (v) await setMany(ids, { opacity: Number(v) });
    } else if (pick === 'top') { const mine = new Set(g.items.map((r) => r.id)); await setOrder([...g.items, ...S().images.filter((r) => !mine.has(r.id))], tx`The images of ${g.label} are drawn on top.`); }
    else if (pick === 'zoom') zoomGroup(key);
  }

  function zoomGroup(key) {
    const g = groupOf(key), ex = [Infinity, Infinity, -Infinity, -Infinity];
    const shown = (g?.items || []).filter((r) => r.status === 'ready' && r.visible !== false), list = shown.length ? shown : (g?.items || []).filter((r) => r.status === 'ready');
    for (const r of list) { const e = mapview.imageExtent(r.id); if (e) { ex[0] = Math.min(ex[0], e[0]); ex[1] = Math.min(ex[1], e[1]); ex[2] = Math.max(ex[2], e[2]); ex[3] = Math.max(ex[3], e[3]); } }
    if (ex[0] === Infinity) return;
    mapview.fit(ex); closeLayerSheet();
  }

  /** A click in the panel. @returns {boolean} true when it was about images */
  function action(act, id) {
    if (act === 'add-images') pick();
    else if (act === 'i-toggle') setImage(id, { visible: find(id).visible === false });
    else if (act === 'i-zoom') { if (find(id).status === 'ready') { mapview.fit(mapview.imageExtent(id)); closeLayerSheet(); } }
    else if (act === 'i-menu') menu(id);
    else if (act === 'i-props') { const r = find(id); if (r && !r.preview && r.geo) details(r); else menu(id); }     // a double click: its properties
    else if (act === 'i-file') pick(id);
    else if (act === 'i-allow') allow(id);
    else if (act === 'i-manage') manage();
    else if (act === 'i-levels') makeLevels(id);
    else if (act === 'i-levels-stop') stopLevels(id);
    else if (act === 'i-levels-all') { for (const r of S().images) if (needsLevels(r)) makeLevels(r.id, { quietStart: true }); refresh(); }
    else if (act === 'i-sort') sortMenu();
    else if (act === 'i-group') groupingMenu();
    else if (act === 'i-by') setGrouping(id);
    else if (act === 'i-compact') { const c = S().imagesCompact !== false; store.set({ imagesCompact: !c }); savePref('imagesCompact', !c); }
    else if (act === 'i-all') { const ready = S().images.filter((r) => r.status === 'ready'), on = ready.some((r) => r.visible !== false); setMany(ready.map((r) => r.id), { visible: !on }); }
    else if (act === 'i-allopen') { const keys = groupsNow().map((g) => g.key), close = !keys.every((k) => shut.has(k)); shut = new Set(close ? keys : []); savePref('imagesShut', [...shut]); store.set({ images: [...S().images] }); }
    else if (act === 'i-clear-gone') clearGone();
    else if (act === 'i-gmenu') groupMenu(id);
    else if (act === 'i-gzoom') zoomGroup(id);
    else if (act === 'i-gexpand') { shut.has(id) ? shut.delete(id) : shut.add(id); savePref('imagesShut', [...shut]); store.set({ images: [...S().images] }); }
    else if (act === 'i-gtoggle') { const g = groupOf(id), ready = (g?.items || []).filter((r) => r.status === 'ready'), on = ready.some((r) => r.visible !== false); setMany(ready.map((r) => r.id), { visible: !on }); }
    else return act === 'i-drag';
    return true;
  }

  const setOpacity = (id, value) => setImage(id, { opacity: value });

  /** Take the pictures that are not available here off the list: those only this browser had, and synced ones only while that is allowed. */
  async function clearGone() {
    const list = unavailable(), held = S().images.filter((r) => (r.status === 'missing' || r.status === 'locked' || r.status === 'failed') && !mayRemove(r)).length;
    if (!list.length) { toast(held ? tx`Pictures in the sync folder are cleared only while editing the master or in your own copy (${held} not available here).` : tx('Every picture is available.')); return; }
    if (!(await confirmSheet(tx`Clear ${list.length} picture${list.length === 1 ? '' : 's'}?`, tx`Not available here: ${list.map((r) => r.name).join(', ')}. They leave the list; the files are not touched.${held ? tx` ${held} in the sync folder stay${held === 1 ? 's' : ''}: those are cleared only while editing the master or in your own copy.` : ''}`, tx('Clear')))) return;
    const ids = new Set(list.map((r) => r.id));
    for (const id of ids) { hide(id); await removeImage(id); }
    store.set({ images: S().images.filter((x) => !ids.has(x.id)) });
    toast(tx`${list.length} picture${list.length === 1 ? '' : 's'} cleared.`);
  }

  async function sortMenu() {
    const key = await ask(tx('Sort the images'), SORTS.map((o) => ({ ...o, sub: o.key === 'name' ? tx('Numbers and dates in a name are put in order') : '' })));
    if (key) await setOrder(key === 'date' ? O.sortedByDate(S().images) : sortedImages(S().images, key), tx`Images sorted: ${SORTS.find((o) => o.key === key).label}.`);
  }

  function move(id, to) {
    const list = S().images, from = list.findIndex((r) => r.id === id);
    to = Math.max(0, Math.min(list.length - 1, to));
    if (from < 0 || to === from) return Promise.resolve();
    return setOrder(moved(list, from, to), tx`${list[from].name} moved to place ${to + 1} of ${list.length}.`);
  }

  // the shared (sync) folder: set by the backup once it is known; has(r) is true, false or null (no folder, or not readable now)
  let folder = null;
  const setFolder = (f) => { folder = f; store.set({ folderTick: Date.now() }); };
  const inFolder = (r) => (folder && !r.preview ? folder.has(r) : null);
  const itag = (cls, icon, tip) => `<span class="itag ${cls}" title="${esc(tip)}" aria-label="${esc(tip)}" role="img">${svgIcon(icon)}</span>`;
  const folderTag = (r) => { const x = inFolder(r); return x === true ? itag('infolder', 'cloud', tx('In the sync folder: the full .tif lies in its images folder, with its light version')) : x === false ? itag('notinfolder', 'device', tx('This browser only: not in the sync folder. Its menu has Add to the sync folder.')) : ''; };
  // what may be taken out of the list: a picture only this browser has, always; one in the sync folder only while the master is edited or in one's own copy
  const mayRemove = (r) => inFolder(r) !== true || !folder?.locked?.();
  const unavailable = () => S().images.filter((r) => (r.status === 'missing' || r.status === 'locked' || r.status === 'failed') && mayRemove(r));

  async function menu(id) {
    const r = find(id), i = S().images.indexOf(r), n = S().images.length, ready = r.status === 'ready';
    const key = await ask(r.name, [
      ...(ready ? [{ key: 'zoom', label: tx('Zoom to') }] : []), ...(r.preview ? [{ key: 'full', label: tx('Choose the full file…'), sub: tx('This is a light preview from a backup. With the file on this device it is shown at full resolution.') }] : [{ key: 'details', label: tx('Details') }]),
      ...(r.light ? [{ key: 'full', icon: 'open', label: tx('Use full quality…'), sub: tx('Choose the .tif file (in images of the backup or shared folder). It is read from there; OneDrive fetches it if it is online only.') }] : []),
      ...(needsLevels(r) && !levelJobs.has(id) ? [{ key: 'levels', label: tx('Make small levels'), sub: tx('Not cloud optimized: made in the background, so it shows when zoomed out too. You can keep working.') }] : []),
      ...(levelJobs.has(id) ? [{ key: 'levels-stop', label: tx('Stop making small levels'), sub: tx`${levelState(id)}; it stays shown from the file when zoomed in` }] : []),
      ...(ready && !r.old && !r.kept && !r.preview && !r.light ? [{ key: 'keep', label: tx('Keep a copy in this browser…'), sub: tx`An exact copy of the file (${fmtBytes(r.size)}), so it opens by itself next time` }] : []),
      ...(r.kept ? [{ key: 'unkeep', label: tx('Delete the copy kept in this browser…'), sub: fmtBytes(r.size) }] : []),
      ...(i > 0 ? [{ key: 'top', label: tx('Move to the top'), sub: tx('Images higher in the list are drawn on top') }, { key: 'up', label: tx('Move up') }] : []),
      ...(i < n - 1 ? [{ key: 'down', label: tx('Move down') }, { key: 'bottom', label: tx('Move to the bottom') }] : []),
      ...(ready && shiftImage ? [{ key: 'shift', label: tx('Move it into place…'), sub: tx('For a picture that sits a little off: tap a spot on it, then where that spot really is') }] : []),
      ...(r.shift ? [{ key: 'unshift', label: tx('Put it back where the file says'), sub: tx('Takes the move by hand away') }] : []),
      ...(ready && S().imagesCompact !== false ? [{ key: 'opacity', label: tx('Opacity…'), sub: `${r.opacity ?? 100} %` }] : []),
      ...(inFolder(r) === false ? [{ key: 'tofolder', icon: 'open', label: tx('Add to the sync folder'), sub: tx('The full .tif and its light version are copied into images of the shared folder') }] : []),
      { key: 'where', icon: 'open', label: tx('Where is it?'), sub: `${whereText(r)}${inFolder(r) === true ? tx('. Also in images of the sync folder') : ''}` },
      { key: 'season', label: tx('Season…'), sub: r.season ? tx`Set by hand: ${r.season}` : O.parseOrthoName(r.name) ? tx`${O.seasonOf(r)}, from the date in the name` : tx('The name has no date: set the year by hand') },
      { key: 'remove', label: tx('Remove…'), danger: true },
    ]);
    if (key === 'opacity') {
      const v = await ask(tx`Opacity of "${r.name}"`, [100, 80, 60, 40, 20].map((x) => ({ key: String(x), label: `${x} %` })), String(r.opacity ?? 100));
      if (v) setImage(id, { opacity: Number(v) });
      return;
    }
    if (key === 'tofolder') { folder.add(id); return; }
    if (key === 'levels') { makeLevels(id); return; }
    if (key === 'levels-stop') { stopLevels(id); return; }
    if (key === 'where') { whereSheet(r); return; }
    if (key === 'full') { pick(r.light && !String(id).startsWith('light-') ? id : null); return; }
    if (key === 'shift') { shiftImage(id); return; }
    if (key === 'unshift') { unshiftImage(id); return; }
    if (key === 'season') {
      const now = new Date().getFullYear(), years = Array.from({ length: 8 }, (_, k) => String(now + 1 - k));
      const y = await ask(tx`Season of "${r.name}"`, [{ key: '-', label: tx('From the name'), sub: O.parseOrthoName(r.name)?.year || tx('no date in the name') }, ...years.map((x) => ({ key: x, label: x }))], r.season ? String(r.season) : '-');
      if (y) { const { season: _, ...rest } = find(id); const next = y === '-' ? rest : { ...rest, season: y }; store.set({ images: S().images.map((x) => (x.id === id ? next : x)) }); await saveImage(next); }
      return;
    }
    if (key === 'zoom') { mapview.fit(mapview.imageExtent(id)); closeLayerSheet(); }
    else if (key === 'details') details(r);
    else if (key === 'keep') keepCopy(id);
    else if (key === 'unkeep') {
      const found = r.handle ? tx('The browser still knows where your file is.') : tx('The next time you open this page, you choose the file again.');
      if (!(await confirmSheet(tx('Delete the copy?'), tx`The copy of "${r.name}" (${fmtBytes(r.size)}) is deleted from this browser. The image stays on the map and in the list. ${found} Your original file is not touched.`, tx('Delete the copy')))) return;
      const src = r.handle ? await findSource({ ...r, id: '-' }) : null;     // the file itself, not the copy
      hide(id);
      await removeCopy(id);
      if (src?.file) await show(id, src.file);
      await setImage(id, { kept: false, status: src?.file ? 'ready' : src?.locked ? 'locked' : 'missing' });
    } else if (key === 'top') move(id, 0);
    else if (key === 'up') move(id, i - 1);
    else if (key === 'down') move(id, i + 1);
    else if (key === 'bottom') move(id, n - 1);
    else if (key === 'remove') {
      if (!mayRemove(r)) {
        // viewing the master: it stays there for colleagues, and leaves this computer's list for good
        if (!(await confirmSheet(tx('Remove it from this computer?'), tx`"${r.name}" leaves the list here and is not brought back when the shared folder is opened again. It stays in the master for colleagues (removing it there needs Edit the master). Adding the file by hand brings it back. Your file is not touched.`, tx('Remove here')))) return;
        dismiss(r);
        await drop([id]);
        return;
      }
      const keptBytes = (r.bytes || 0) + (r.kept ? r.size : 0);
      if (!(await confirmSheet(tx('Remove this image?'), tx`"${r.name}" leaves the list${keptBytes ? tx` and what was kept for it in this browser (${fmtBytes(keptBytes)}) is deleted` : ''}. Your original file is not touched.`, tx('Remove')))) return;
      await drop([id]);
    }
  }

  /** Where an image is read from, in words: a browser knows the folder it was given and the path inside it, not the whole disk path. */
  /**
   * Where an ortho is, with the paths to copy. A web page cannot open Explorer or Finder, and the browser never tells it the
   * full path of a file on the computer: what is known is the file's name and, for the sync folder, the folder's name.
   */
  function whereSheet(r) {
    const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast(tx('Copied.'), '', false, 'copied'); } catch { toast(tx('This browser did not allow copying. Select the text and copy it by hand.'), 'warn'); } };
    const fileName = r.handle?.name || r.name;
    const rows = [[tx('The file'), fileName]];
    if (r.where && !r.where.startsWith('inside ')) rows.push([tx('Found in'), r.where]);
    if (inFolder(r) === true && folder?.name) rows.push([tx('In the sync folder'), `${folder.name}/images/${r.name}`]);
    const row = ([label, value], i) => h('div', { class: 'field wherefield' }, h('div', { class: 'lab' }, label),
      h('div', { class: 'row' }, h('code', { class: 'wherepath', id: `where-${i}` }, value), h('button', { class: 'btn small', id: `where-copy-${i}`, onclick: () => copy(value) }, tx('Copy'))));
    openSheet({ title: tx`Where is ${r.name}?`, body: h('div', { class: 'wherebox', id: 'where-box' },
      h('p', {}, `${whereText(r)}.`), ...rows.map(row),
      h('p', { class: 'muted' }, tx('A web page cannot open Explorer or Finder, and the browser does not tell it the full path of a file. To find the file, copy its name and paste it into the search box of Explorer (or Finder), or open the sync folder and its images folder.'))) });
  }

  function whereText(r) {
    const from = r.where ? ` (${r.where})` : '';
    if (r.preview) return tx('Only a light preview, kept in this browser: the file is not on this device');
    if (r.light) return tx`Light levels kept in this browser, made from ${r.where || tx('images/prepared of the backup')}; the .tif is not opened`;
    if (r.old) return tx('A reduced copy kept in this browser');
    if (r.kept) return tx`An exact copy in this browser's own storage${from}`;
    if (r.where) return r.where.startsWith('inside ') ? tx`Read ${r.where}` : `${r.where}`;
    return tx`${r.handle?.name || r.name}: a file you chose. The browser does not tell which folder it is in`;
  }
  function details(r) {
    const levels = r.old ? tx('A reduced copy made by an older version of this app') : tx('Your file, every pixel as it is stored: nothing is reduced');
    const small = r.old ? '-' : [r.inFile ? tx`${r.inFile} in the file` : '', r.made ? tx`${r.made} made here (${fmtBytes(r.bytes)})` : '',
      r.pending ? tx`${r.pending} not made yet: the file is not cloud optimized. Make small levels (in its menu) runs in the background; or save it as a Cloud Optimized GeoTIFF, for example with gdal_translate -of COG` : ''].filter(Boolean).join(', ') || tx('none needed');
    const again = r.kept ? tx`An exact copy is kept in this browser (${fmtBytes(r.size)})` : r.handle ? tx('The browser remembers where the file is; it may ask before reading it') : tx('You choose the file again when you open this page the next time');
    const sheet = openSheet({ title: r.name, body: [h('div', { class: 'tablewrap', 'data-own-touch': true }, h('table', {}, [
      [tx('Size'), tx`${fmtInt(r.width)} × ${fmtInt(r.height)} pixels`], [tx('Pixel size on the ground'), `${(r.geo.resX * 100).toFixed(2)} cm`],
      [tx('Original file'), `${fmtBytes(r.size)}, ${r.packing || ''}${r.old ? '' : r.tiled ? tx(', in tiles') : tx(', in strips')}`],
      [tx('Shown from'), levels], [tx('Small levels for zooming out'), small], ...(r.old ? [[tx('Copy for the map'), fmtBytes(r.bytes)]] : [[tx('On a later visit'), again]]),
      [tx('Where it is'), whereText(r)], [tx('Added'), new Date(r.added).toLocaleString(locale())], [tx('Coordinate system'), `${zoneName(r.geo.epsg)} (EPSG ${r.geo.epsg})${r.geo.epsgInFile ? '' : tx(', chosen by hand')}`],
      [tx('Conversion to the map'), conversionName(r.geo.epsg, S().ws.zone)], ...(r.notes?.length ? [[tx('Notes'), r.notes.map(shownText).join(' ')]] : []),
    ].map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, String(v)))))), h('p', { class: 'muted' }, tx('Your original file is only read and is never changed.'))],
      foot: [h('button', { class: 'btn', id: 'img-where', onclick: () => { sheet.close(); whereSheet(r); } }, tx('Where is it…')), h('button', { class: 'btn', id: 'img-menu', onclick: () => { sheet.close(); menu(r.id); } }, tx('More…'))] });
  }

  async function keepCopy(id) {
    const r = find(id), file = files.get(id), space = await storageEstimate();
    const free = space.quota ? space.quota - space.used : Infinity;
    if (!file) { toast(tx`${r.name}: choose the file first.`, 'warn'); return; }
    if (r.size > free) { toast(tx`Not enough space in this browser: the copy needs ${fmtBytes(r.size)}, ${fmtBytes(free)} is free.`, 'bad'); return; }
    await new Promise((resolve) => {
      let finished = false;
      const status = h('p', { class: 'note', id: 'copy-status' }, tx('Copying…'));
      const bar = h('div', { class: 'bar' }, h('i'));
      const cancel = h('button', { class: 'btn', id: 'copy-cancel', onclick: () => { if (!finished) { cancel.disabled = true; job.cancel(); } else sheet.close(); } }, tx('Cancel'));
      const sheet = openSheet({ title: r.name, onClose: () => { if (!finished) job.cancel(); resolve(); },
        body: [h('p', {}, tx`An exact copy of the file (${fmtBytes(r.size)}) is put in this browser, byte for byte. Your file is only read.`), bar, status], foot: [cancel] });
      keepStorage();
      const job = copyImage(file, id, { onProgress: (p) => { bar.firstChild.style.width = `${(p.done * 100).toFixed(1)}%`; status.textContent = `${Math.round(p.done * 100)} % · ${fmtBytes(p.bytes)}`; } });
      job.promise.then(async (done) => {
        finished = true;
        await setImage(id, { kept: true });
        sheet.close();
        toast(tx`${r.name}: a copy is kept in this browser (${fmtBytes(done.bytes)}, ${fmtTime(done.ms)}). It opens by itself next time.`);
      }).catch((ex) => {
        finished = true;
        if (ex.name === 'Cancelled') { sheet.close(); toast(tx`${r.name}: no copy was kept.`, 'warn'); return; }
        bar.hidden = true; cancel.disabled = false; cancel.textContent = tx('Close');
        status.className = 'note bad'; status.textContent = ex.message;
      });
    });
  }

  // ---- changing the order: drag the handle (finger, pen or mouse), or arrow keys on it -------------------------------------

  function bind(el) {
    let d = null;
    const scrollerOf = (node) => { for (let p = node; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p; } return document.scrollingElement; };
    const place = () => {
      const dy = d.y - d.startY + (d.scroller.scrollTop - d.scroll0), me = d.rects[d.from], mid = me.top + me.height / 2 + dy;
      let to = d.from;
      d.rects.forEach((r, i) => { const m = r.top + r.height / 2; if (i < d.from && mid < m) to = Math.min(to, i); if (i > d.from && mid > m) to = Math.max(to, i); });
      d.to = to;
      d.items.forEach((it, i) => {
        if (i === d.from) it.style.transform = `translateY(${dy}px)`;
        else it.style.transform = i >= to && i < d.from ? `translateY(${me.height}px)` : i <= to && i > d.from ? `translateY(${-me.height}px)` : '';
      });
    };
    const tick = () => {
      if (!d) return;
      const box = d.scroller.getBoundingClientRect(), edge = 56;
      const top = Math.max(0, box.top), bottom = Math.min(innerHeight, box.bottom);
      // near the upper or lower edge the list rolls on, but only towards where the finger is taking the image
      if (d.y < top + edge && d.y < d.startY - 8) d.scroller.scrollTop -= 10; else if (d.y > bottom - edge && d.y > d.startY + 8) d.scroller.scrollTop += 10;
      place();
      d.raf = requestAnimationFrame(tick);
    };
    const stop = (commit) => {
      if (!d) return;
      const was = d;
      d = null;
      cancelAnimationFrame(was.raf);
      for (const it of was.items) { it.style.transform = ''; it.classList.remove('dragging', 'shifting'); }
      el.classList.remove('reordering');
      if (commit && was.to !== was.from) move(was.id, was.to);
    };
    el.addEventListener('pointerdown', (e) => {
      const handle = e.target.closest?.('.draghandle');
      if (!handle || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      handle.focus();
      const item = handle.closest('.pimg'), items = [...el.querySelectorAll('.pimg')], scroller = scrollerOf(el);
      d = { id: handle.dataset.id, items, from: items.indexOf(item), to: items.indexOf(item), startY: e.clientY, y: e.clientY, scroller, scroll0: scroller.scrollTop,
        rects: items.map((it) => { const r = it.getBoundingClientRect(); return { top: r.top, height: r.height }; }), pointer: e.pointerId, raf: 0 };
      try { handle.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      item.classList.add('dragging');
      for (const it of items) if (it !== item) it.classList.add('shifting');
      el.classList.add('reordering');
      d.raf = requestAnimationFrame(tick);
    });
    el.addEventListener('pointermove', (e) => { if (d && e.pointerId === d.pointer) { d.y = e.clientY; e.preventDefault(); } });
    el.addEventListener('pointerup', (e) => { if (d && e.pointerId === d.pointer) stop(true); });
    el.addEventListener('pointercancel', (e) => { if (d && e.pointerId === d.pointer) stop(false); });
    el.addEventListener('keydown', (e) => {
      const handle = e.target.closest?.('.draghandle');
      if (!handle) return;
      if (e.key === 'Escape' && d) { e.stopPropagation(); stop(false); return; }
      const id = handle.dataset.id, i = S().images.findIndex((r) => r.id === id), n = S().images.length;
      const to = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: n - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      move(id, to).then(() => requestAnimationFrame(() => el.querySelector(`.draghandle[data-id="${CSS.escape(id)}"]`)?.focus()));
    });
  }


  // ---- one place to manage the orthomosaics: where each one is, synced, optimized, light, and how they are shown here ----

  const QUALITY_KEY = 'planner-quality';
  const quality = () => (localStorage.getItem(QUALITY_KEY) === 'light' ? 'light' : 'full');

  /** The facts of one picture, in plain words, with what can be done about each (pure apart from the state it reads). */
  function factsOf(r) {
    const job = levelJobs.has(r.id), open = files.has(r.id), sync = inFolder(r);
    const shown = r.preview ? { ok: false, text: tx('Light preview only: the .tif is not on this device') }
      : r.light ? { ok: true, text: tx('Light version (half resolution and less); the .tif is not opened') }
        : r.status === 'ready' ? { ok: true, text: tx('Full resolution, read from the .tif') }
          : r.status === 'locked' ? { ok: false, text: tx('The browser asks before it reads the .tif again') } : { ok: false, text: tx('The .tif is not here') };
    const synced = r.preview ? null : sync === true ? { ok: true, text: tx('Yes: the .tif lies in images of the sync folder') }
      : sync === false ? { ok: false, text: tx('No: only this browser has it') } : { ok: null, text: tx('No sync folder open in this browser (Backup and restore shares to one)') };
    const optimized = r.preview || r.old ? null : r.inFile ? { ok: true, text: tx`Yes: the file is cloud optimized (${r.inFile} small level${r.inFile === 1 ? '' : 's'} inside)` }
      : r.pending ? { ok: false, text: job ? tx`Making small levels: ${levelState(r.id)}` : tx('No: shown only when zoomed in') }
        : r.made ? { ok: true, text: tx`Small levels made here (${fmtBytes(r.bytes || 0)})` } : { ok: true, text: tx('Not needed: a small picture') };
    const light = r.preview || r.old ? null : r.light ? { ok: true, text: tx('This is it') }
      : r.made && !r.pending ? { ok: true, text: sync === true ? tx('Yes: made here, and goes into images/prepared of the sync folder') : tx('Yes: made here') }
        : r.inFile ? { ok: null, text: tx('In the file itself: Light shows a preview of it') }
          : r.pending ? { ok: false, text: tx('No: Make small levels makes it') } : { ok: true, text: tx('Not needed: a small picture') };
    const acts = [];
    const twin = S().images.find((x) => x.id !== r.id && !x.preview && !r.preview && x.size === r.size && String(x.name).toLowerCase() === String(r.name).toLowerCase());
    if (twin) acts.push(['m-drop', tx('Remove this entry')]);
    if (r.status === 'missing' && !r.preview) acts.push(['m-file', r.light ? tx('Use full quality…') : tx('Choose the file…')]);
    if (r.status === 'locked') acts.push(['m-allow', tx('Allow')]);
    if (r.preview || (r.light && r.status === 'ready')) acts.push(['m-file', r.preview ? tx('Choose the full file…') : tx('Use full quality…')]);
    if (job) acts.push(['m-stop', tx('Stop')]);
    else if (needsLevels(r)) acts.push(['m-levels', tx('Make small levels')]);
    if (sync === false && !r.preview && (open || r.kept)) acts.push(['m-folder', tx('Add to the sync folder')]);
    if (r.status === 'ready' && !r.preview) acts.push(['m-zoom', tx('Zoom to')]);
    const double = twin ? { ok: false, text: tx`Listed twice: the other entry is read from ${whereText(twin)}. Remove one of them.` } : null;
    return { shown, synced, optimized, light, acts, double, where: whereText(r) };
  }

  function manage() {
    let sheet = null, timer = null;
    const body = h('div', { id: 'img-manager' });
    const line = (label, f) => (f ? h('div', { class: `mfact ${f.ok === true ? 'ok' : f.ok === false ? 'no' : ''}` }, h('span', { class: 'mlabel' }, label), h('span', {}, f.text)) : null);
    function paint() {
      const list = S().images, q = quality();
      const facts = list.map((r) => [r, factsOf(r)]);
      const lacking = list.filter((r) => needsLevels(r) && !levelJobs.has(r.id));
      const unsynced = list.filter((r) => inFolder(r) === false && !r.preview && (files.has(r.id) || r.kept));
      const notHere = list.filter((r) => r.status !== 'ready');
      const doubles = findDoubles(list, inFolder), extra = doubles.reduce((a, d) => a + d.drop.length, 0);
      const chip = (k, label, title) => h('button', { class: `chip${q === k ? ' on' : ''}`, id: `m-q-${k}`, 'aria-pressed': String(q === k), title, onclick: () => { localStorage.setItem(QUALITY_KEY, k); paint(); } }, label);
      body.replaceChildren(...[     // a part that is not needed is null, which replaceChildren would write as text
        h('p', { class: 'muted' }, tx`${list.length} orthomosaic${list.length === 1 ? '' : 's'}: ${list.length - notHere.length} on the map here${folder ? tx`, ${list.filter((r) => inFolder(r) === true).length} in the sync folder` : ''}, ${list.filter((r) => r.pending).length} not optimized. Your .tif files are only read, never changed.`),
        h('div', { class: 'mview' }, h('div', { class: 'mlabel' }, tx('How this browser shows the orthomosaics of a workspace or sync folder')),
          h('div', { class: 'row' }, chip('full', tx('Full quality'), tx('Read each .tif at full resolution')), chip('light', tx('Light'), tx('Half resolution and less, from the light versions; the .tif files are not opened'))),
          h('p', { class: 'muted' }, q === 'light' ? tx('Light: the next time a workspace or the sync folder is opened, orthomosaics come from their light versions and the .tif files are not opened, so OneDrive can keep them online only. One that has no light version yet is shown in full.') : tx('Full quality: each .tif is read, at full resolution. Light uses less of this computer and works with files that OneDrive keeps online only.'))),
        doubles.length ? h('div', { class: 'mdoubles', id: 'm-doubles' },
          h('p', { class: 'note warn' }, tx`${doubles.length === 1 ? tx`${doubles[0].keep.name} is` : tx`${doubles.length} orthomosaics are`} listed twice: the same file, once as a file you chose and once read from another place. One entry of each is enough.`),
          h('button', { class: 'btn small primary', id: 'm-doubles-all', onclick: async () => {
            const what = doubles.length === 1 ? tx`the second entry of ${doubles[0].keep.name}` : tx`${extra} second entries`;
            if (!(await confirmSheet(tx('Remove all doubles?'), tx`${what[0].toUpperCase()}${what.slice(1)} leave${extra === 1 ? 's' : ''} the list. Of each file the entry that works best stays: the one on the map, read from the sync folder where it can be. Your files are not touched.`, tx('Remove doubles')))) return;
            const n = await tidyDoubles();
            toast(tx`${n} double${n === 1 ? '' : 's'} removed. Each orthomosaic is listed once.`, '', false, 'doubles');
            paint();
          } }, tx`Remove all doubles (${extra})`)) : null,
        lacking.length || unsynced.length ? h('div', { class: 'row mall' },
          lacking.length ? h('button', { class: 'btn small', id: 'm-levels-all', onclick: () => { for (const r of lacking) makeLevels(r.id, { quietStart: true }); refresh(); paint(); } }, tx`Make small levels for ${lacking.length === 1 ? lacking[0].name : tx`all ${lacking.length}`}`) : null,
          unsynced.length ? h('button', { class: 'btn small', id: 'm-folder-all', onclick: async () => { for (const r of unsynced) await folder?.add(r.id); paint(); } }, tx`Add ${unsynced.length === 1 ? unsynced[0].name : tx`all ${unsynced.length}`} to the sync folder`) : null) : null,
        h('ul', { class: 'mlist' }, ...facts.map(([r, f]) => h('li', { 'data-image': r.id },
          h('div', { class: 'mname' }, r.name),
          h('div', { class: 'mfacts' }, line(tx('Where'), { ok: null, text: f.where }), line(tx('Shown'), f.shown), line(tx('In the sync folder'), f.synced), line(tx('Optimized'), f.optimized), line(tx('Light version'), f.light), line(tx('Double'), f.double)),
          f.acts.length ? h('div', { class: 'row' }, ...f.acts.map(([act, label]) => h('button', { class: 'btn small', 'data-m': act, onclick: () => run(act, r.id) }, label))) : null)))].filter(Boolean));
    }
    async function run(act, id) {
      if (act === 'm-levels') await makeLevels(id);
      else if (act === 'm-stop') stopLevels(id);
      else if (act === 'm-folder') await folder?.add(id);
      else if (act === 'm-allow') await allow(id);
      else if (act === 'm-drop') {
        const r = find(id);
        if (!(await confirmSheet(tx('Remove this entry?'), tx`This entry of "${r.name}" leaves the list; the other one stays. Your file is not touched.`, tx('Remove')))) return;
        await drop([id]);
      }
      else if (act === 'm-file') { sheet.close(); pick(find(id)?.light && !String(id).startsWith('light-') ? id : find(id)?.preview ? null : id); return; }
      else if (act === 'm-zoom') { sheet.close(); mapview.fit(mapview.imageExtent(id)); closeLayerSheet(); return; }
      paint();
    }
    paint();
    let seen = [S().images, S().folderTick];
    const off = store.subscribe?.(() => { const now = [S().images, S().folderTick]; if (sheet && (now[0] !== seen[0] || now[1] !== seen[1])) { seen = now; paint(); } });
    timer = setInterval(() => { if (levelJobs.size) paint(); }, 1000);
    sheet = openSheet({ title: tx('Manage orthomosaics'), body, onClose: () => { clearInterval(timer); off?.(); sheet = null; } });
  }

  /** Bytes kept in this browser for all images. */
  const keptBytes = () => S().images.reduce((a, r) => a + (r.bytes || 0) + (r.kept ? r.size : 0), 0);

  /**
   * A small picture of an image as a data URL, for a backup: drawn from the level that fits about 1600 pixels.
   * null when the image cannot be read now.
   */
  async function makePreview(id) {
    const r = find(id), t = tiles.get(id);
    if (r?.preview) return r.previewData || null;
    if (!r || !t?.tile || t.meta?.pending) return null;     // without small levels the whole file would have to be read
    const n = PV.previewLevel(t.meta.levels), L = t.meta.levels[n], size = PV.previewSize(L), tile = t.meta.tile, k = size.w / L.w;
    const canvas = document.createElement('canvas');
    canvas.width = size.w; canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    for (let row = 0; row < L.rows; row++) for (let col = 0; col < L.cols; col++) {
      const got = await t.tile(n, col, row);
      if (!got) continue;
      const bmp = got instanceof Blob ? await createImageBitmap(got) : got;
      ctx.drawImage(bmp, col * tile * k, row * tile * k, bmp.width * k, bmp.height * k);
    }
    let url = canvas.toDataURL('image/webp', 0.8);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/png');     // a browser that cannot write WebP
    return url;
  }
  /** List pictures a backup holds only as previews. Returns how many were added. */
  async function addPreviews(entries) {
    const here = new Set(S().images.map((r) => `${String(r.name).toLowerCase()}|${r.size}`));
    let n = 0;
    for (const e of entries) {
      if (isDismissed(e)) continue;
      if (!PV.canPreview(e) || here.has(`${String(e.name).toLowerCase()}|${e.size}`)) continue;
      const rec = PV.previewRecord(e);
      await saveImage(rec);
      tiles.set(rec.id, { preview: rec.previewData, close() {} });
      store.set({ images: [...S().images, { ...rec, status: 'ready' }] });
      n++;
    }
    return n;
  }

  /**
   * List pictures by their light levels only (half resolution and less), without opening their files.
   * @param list {{saved: object, files: {name, getFile}[]}[]} a backup's entry and its prepared levels
   * @returns how many were added
   */
  async function addLight(list, { onEach = () => {} } = {}) {
    let n = 0;
    for (const { saved, files: lv, where } of list) {
      onEach(saved.name);
      if (isDismissed(saved)) continue;
      if (!saved.geo?.resX) continue;
      const id = saved.id || `light-${(await fingerprint(new File([], saved.name, { lastModified: saved.lastModified || 0 }), `${saved.name}|${saved.size}`))}`;
      if (find(id)?.status === 'ready') continue;
      const meta = await importLevels(id, lv, (m) => !saved.width || (m.width === saved.width && m.height === saved.height));
      if (!meta) continue;
      const order = Math.min(0, ...S().images.map((r) => r.order ?? 0)) - 1;
      const rec = { id, v: 2, name: saved.name, size: saved.size, lastModified: saved.lastModified, added: new Date().toISOString(), opacity: saved.opacity ?? 100, order,
        width: meta.width, height: meta.height, geo: { ...saved.geo, epsg: saved.geo.epsg || saved.epsg, epsgInFile: saved.geo.epsg || saved.epsg }, bytes: meta.bytes || 0, made: meta.levels.filter((L) => L.from !== 'file').length,
        light: true, kept: false, status: 'ready', visible: saved.visible !== false, old: false, handle: null, where: where || '' };
      try { await show(id, null, true); } catch { continue; }
      for (const p of S().images.filter((x) => (x.preview || x.light) && x.id !== id && x.size === rec.size && x.name.toLowerCase() === rec.name.toLowerCase())) { hide(p.id); await removeImage(p.id); }
      await saveImage(rec);
      store.set({ images: [...S().images.filter((x) => x.id !== id), rec] });
      n++;
    }
    return n;
  }

  /** The file an image is read from now, or null when it must be chosen again first. For a backup. */
  const fileOf = async (id) => files.get(id) || (find(id) ? (await findSource(find(id)))?.file : null) || null;
  /** Give images the opacity, visibility and place in the list a backup holds for them (matched by name and size). */
  async function restoreSettings(saved) {
    const key = (r) => `${String(r.name).toLowerCase()}|${r.size}`, by = new Map(saved.map((r) => [key(r), r]));
    const list = S().images.map((r) => { const b = by.get(key(r)); return b ? { ...r, opacity: b.opacity ?? r.opacity, visible: b.visible !== false, order: b.order ?? r.order, ...(b.season ? { season: String(b.season) } : {}), ...(Array.isArray(b.shift) ? { shift: b.shift.slice(0, 2).map(Number) } : {}) } : { ...r, order: (r.order ?? 0) + saved.length }; });
    list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    await setOrder(list);
  }

  return { allow, setFolder, inFolder, topAt, describe, footprint, groupsNow, whereText, addLight, keptLevels, offerLevels, tiles, lost, panelHtml, action, setOpacity, pick, add, addFiles, fileOf, restoreSettings, patch, manage, drop, tidyDoubles, makePreview, addPreviews, fromInput, load, bind, keptBytes, move, sort: (key) => setOrder(sortedImages(S().images, key)) };
}
