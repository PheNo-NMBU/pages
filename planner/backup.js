// A backup of everything in this app, to carry to another computer: seasons, layers, styles, guide lines,
// the list of orthomosaics with how they are shown, and the settings. The picture files themselves are copied
// next to it as they are; they are too large to pack into one file. Pure: no DOM, no storage.
import { tx } from '../mgis2x/i18n.js';
import { parseWorkspace, serializeWorkspace } from './model.js';

export const BACKUP_SCHEMA = 'planner-backup';
export const BACKUP_FILE = 'planner-backup.json';
export const IMAGE_DIR = 'images';
export const LEVELS_DIR = 'prepared';     // inside IMAGE_DIR: one folder per picture, named like it, with the small levels made for it

/** A file name that is free in the folder: 'field.tif', 'field (2).tif'. */
export function freeFileName(used, name) {
  const clean = String(name || 'image.tif').replace(/[\\/:*?"<>|]/g, '_');
  if (!used.has(clean.toLowerCase())) { used.add(clean.toLowerCase()); return clean; }
  const dot = clean.lastIndexOf('.'), stem = dot > 0 ? clean.slice(0, dot) : clean, ext = dot > 0 ? clean.slice(dot) : '';
  for (let i = 2; ; i++) { const n = `${stem} (${i})${ext}`; if (!used.has(n.toLowerCase())) { used.add(n.toLowerCase()); return n; } }
}

/**
 * The backup as text.
 * @param images the catalogue entries ({name, size, opacity, visible, order, geo, ...}); only what another computer needs is kept
 * @param prefs settings to carry over; keys of map services must not be in here
 * @param previews image id -> a small picture of it as a data URL (see preview.js); it lets a device without the file show the image
 */
export function serializeBackup(ws, shapesById, images = [], prefs = {}, app = '', when = new Date(), previews = {}) {
  const used = new Set();
  const list = [...images].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((r, i) => ({
    name: r.name, size: r.size, ...(r.lastModified ? { lastModified: r.lastModified } : {}), file: `${IMAGE_DIR}/${freeFileName(used, r.name)}`, opacity: r.opacity ?? 100, visible: r.visible !== false, order: i,
    ...(r.season ? { season: String(r.season) } : {}), ...(r.shift ? { shift: r.shift } : {}),
    ...(r.id && !r.preview ? { id: r.id } : {}),       // the same picture on the other computer: its light levels need not open the file
    ...(previews[r.id] ? { preview: previews[r.id] } : {}), ...(r.geo?.resX ? { geo: { epsg: r.geo.epsg, originX: r.geo.originX, originY: r.geo.originY, resX: r.geo.resX, resY: r.geo.resY } } : {}), ...(r.geo?.epsg ? { epsg: r.geo.epsg } : {}), ...(r.width ? { width: r.width, height: r.height } : {}) }));
  return JSON.stringify({ schema: BACKUP_SCHEMA, version: 1, saved: when.toISOString(), app, workspace: JSON.parse(serializeWorkspace(ws, shapesById, when)), images: list, prefs });
}

/**
 * Read a backup, or a plain workspace file (which has no images and no settings).
 * @returns {{workspace, shapes, images: object[], prefs: object, saved: string, plain: boolean}} or throws Error with a plain message
 */
export function parseBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch { throw new Error(tx('This is not a backup of the planner.')); }
  if (d?.schema !== BACKUP_SCHEMA) {
    const w = parseWorkspace(text);       // throws its own plain message
    return { ...w, images: [], prefs: {}, saved: d.saved || '', plain: true };
  }
  if (d.version !== 1) throw new Error(tx`This backup is from a newer version (${d.version}).`);
  const w = parseWorkspace(JSON.stringify(d.workspace));
  const images = (Array.isArray(d.images) ? d.images : []).filter((r) => r && typeof r.name === 'string' && Number.isFinite(r.size));
  return { ...w, images, prefs: d.prefs && typeof d.prefs === 'object' ? d.prefs : {}, saved: d.saved || '', plain: false, ...(typeof d.basedOn === 'string' && d.basedOn ? { basedOn: d.basedOn } : {}) };
}

/**
 * Pair the pictures a backup lists with the files at hand, by name and size.
 * @param saved the backup's image list @param files {{name: string, size: number}[]}
 * @returns {{found: {saved: object, file: object}[], missing: object[]}}
 */
export function matchImages(saved, files) {
  const left = [...files], found = [], missing = [];
  const base = (p) => String(p || '').split('/').pop().toLowerCase();
  for (const s of saved) {
    let i = left.findIndex((f) => f.size === s.size && f.name.toLowerCase() === base(s.file));
    if (i < 0) i = left.findIndex((f) => f.size === s.size && f.name.toLowerCase() === s.name.toLowerCase());
    if (i < 0) { missing.push(s); continue; }
    found.push({ saved: s, file: left[i] }); left.splice(i, 1);
  }
  return { found, missing };
}

/** True when a backup saved at `there` is newer than the one saved at `here` (ISO times; an unknown time is never newer). */
export function newerThan(there, here) {
  const a = Date.parse(there || ''), b = Date.parse(here || '');
  return Number.isFinite(a) && (!Number.isFinite(b) || a > b);
}

/**
 * Which dated copies (names "planner-backup_YYYYMMDD_HHMMSS....json") to delete: the `keep` newest stay, and on top of
 * them the newest of each day of the last `days` days.
 */
export function snapshotsToDrop(names, keep = 100, days = 90, now = new Date()) {
  const dated = names.filter((n) => /^planner-backup_\d{8}_\d{6}/.test(n)).sort().reverse();
  const stay = new Set(dated.slice(0, keep));
  const since = new Date(now.getTime() - days * 86400e3).toISOString().slice(0, 10).replace(/-/g, '');
  const dayDone = new Set();
  for (const n of dated) { const day = n.slice(15, 23); if (day >= since && !dayDone.has(day)) { dayDone.add(day); stay.add(n); } }
  return dated.filter((n) => !stay.has(n));
}
