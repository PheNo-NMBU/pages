// Kept Sentinel-2 pictures: for an area the user chose, one picture per date, cut to the area at the
// satellite's own 10 m, kept in this browser so the slider of Through time shows them without a network.
// Older seasons are fetched once; newer dates are fetched whenever the planner opens. A size limit per
// area drops the cloudiest pictures first. The list of areas is small and kept with the settings; the
// pictures are files in the browser's private storage (planner-satellite/<area id>/<date> <layer>.jpg).

import { tx } from '../mgis2x/i18n.js';

const DIR = 'planner-satellite';
export const PIXEL_M = 10;             // Sentinel-2's sharpest bands
export const MAX_SIDE = 2500;          // the most pixels Sentinel Hub gives along one side
export const DEFAULT_CAP_MB = 200;
export const DEFAULT_MONTHS = [4, 10]; // the growing season, April to October

const pad = (n) => String(n).padStart(2, '0');
const R = 6378137;

/** The latitude (degrees) of a web mercator northing. */
export const latOf = (y) => (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * 180 / Math.PI;

/**
 * The size in pixels of a picture of `bbox` (web mercator) at 10 m on the ground, and the ground size in metres.
 * Web mercator metres are longer than ground metres away from the equator, by 1 / cos(latitude).
 */
export function areaPixels(bbox) {
  const k = Math.cos(latOf((bbox[1] + bbox[3]) / 2) * Math.PI / 180);
  const wm = (bbox[2] - bbox[0]) * k, hm = (bbox[3] - bbox[1]) * k;
  return { width: Math.max(1, Math.round(wm / PIXEL_M)), height: Math.max(1, Math.round(hm / PIXEL_M)), wm, hm };
}

/** What is wrong with an area for keeping pictures, in words; '' when it can be kept. */
export function areaProblem(bbox) {
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every(Number.isFinite) || bbox[2] <= bbox[0] || bbox[3] <= bbox[1]) return tx('The area is not known. Move the map and try again.');
  const { width, height, wm, hm } = areaPixels(bbox);
  if (width > MAX_SIDE || height > MAX_SIDE) return tx`The area is ${(wm / 1000).toFixed(0)} × ${(hm / 1000).toFixed(0)} km. Zoom in to at most 25 km across.`;
  if (width < 3 || height < 3) return tx('The area is smaller than a few Sentinel-2 pixels. Zoom out a little.');
  return '';
}

/**
 * The spans to look for pictures in: each season from `fromYear` to this year, months `months` [first, last],
 * never later than today. Oldest first: [{from: 'YYYY-MM-DD', to: 'YYYY-MM-DD'}].
 */
export function seasonSpans(fromYear, months = DEFAULT_MONTHS, today = new Date()) {
  const iso = (t) => t.toISOString().slice(0, 10), now = iso(today), out = [];
  const [m0, m1] = months;
  for (let y = Number(fromYear); y <= today.getUTCFullYear(); y++) {
    const from = `${y}-${pad(m0)}-01`, last = new Date(Date.UTC(y, m1, 0)).getUTCDate(), to = `${y}-${pad(m1)}-${pad(last)}`;
    if (from > now) break;
    out.push({ from, to: to > now ? now : to });
  }
  return out;
}

/** True when a date (YYYY-MM-DD) is inside the area's seasons. */
export function inSeasons(area, date) {
  const m = Number(date.slice(5, 7)), y = Number(date.slice(0, 4)), [m0, m1] = area.months || DEFAULT_MONTHS;
  return y >= Number(area.fromYear) && m >= m0 && m <= m1;
}

/** The passes still to fetch: in the seasons, not kept yet, not known to have failed. Newest first, so a fresh area shows this year first. */
export function missingPasses(area, passes) {
  const kept = area.dates || {}, failed = new Set(area.failed || []);
  const by = new Map();
  for (const p of passes || []) if (inSeasons(area, p.date) && !kept[p.date] && !failed.has(p.date) && (!by.has(p.date) || (p.cloud ?? 101) < (by.get(p.date).cloud ?? 101))) by.set(p.date, p);
  return [...by.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** The dates to drop so the area fits under its limit: the cloudiest first, then the oldest. */
export function overCap(area) {
  const cap = (Number(area.capMB) || DEFAULT_CAP_MB) * 1024 * 1024, list = Object.entries(area.dates || {}).map(([date, d]) => ({ date, ...d }));
  let total = list.reduce((s, d) => s + (d.bytes || 0), 0);
  const drop = [];
  list.sort((a, b) => (b.cloud ?? 101) - (a.cloud ?? 101) || a.date.localeCompare(b.date));
  for (const d of list) { if (total <= cap) break; drop.push(d.date); total -= d.bytes || 0; }
  return drop;
}

/** Bytes kept for an area. */
export const areaBytes = (area) => Object.values(area.dates || {}).reduce((s, d) => s + (d.bytes || 0), 0);

/** The WMS GetMap address of one picture of the area on one date. */
export function pictureUrl(wmsUrl, area, date, layer) {
  const { width, height } = areaPixels(area.bbox);
  const q = new URLSearchParams({ SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: layer, CRS: 'EPSG:3857',
    BBOX: area.bbox.map((v) => Math.round(v)).join(','), WIDTH: String(width), HEIGHT: String(height), FORMAT: 'image/png', TRANSPARENT: 'TRUE',
    TIME: `${date}T00:00:00Z/${date}T23:59:59Z`, MAXCC: '100', SHOWLOGO: 'false', WARNINGS: 'NO' });
  return `${wmsUrl}?${q}`;
}

/**
 * Where a picture has no data (outside the satellite's pass that day): pixels that are black in all three colours.
 * Pictures kept by version 0.95 and before were JPEG, with black there; they are shown with those parts see-through.
 * Changes `data` (RGBA, as in ImageData) in place and returns how many pixels were made see-through.
 */
export function clearNoData(data, limit = 8) {
  let n = 0;
  for (let i = 0; i < data.length; i += 4) if (data[i] <= limit && data[i + 1] <= limit && data[i + 2] <= limit) { data[i + 3] = 0; n++; }
  return n;
}

/** The newest kept date of an area, or ''. */
export const newestKept = (area) => Object.keys(area.dates || {}).sort().pop() || '';

/** A new area: bbox in web mercator, seasons from `fromYear`, the layers to keep (the first is the one shown). */
export function newArea({ name, bbox, fromYear, months = DEFAULT_MONTHS, layers, capMB = DEFAULT_CAP_MB, cloud = 30, id = '' }) {
  return { id: id || `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: String(name || 'Area').trim() || 'Area',
    bbox: bbox.map((v) => Math.round(v)), fromYear: Number(fromYear), months: [...months], layers: [...new Set(layers.filter(Boolean))], capMB: Number(capMB) || DEFAULT_CAP_MB,
    cloud: Number(cloud), dates: {}, failed: [], checked: '' };
}

/** The kept pictures over a date, newest first at or before it: [{area, date, cloud}] (one per area). */
export function keptAt(areas, date) {
  const out = [];
  for (const a of areas || []) {
    const d = Object.keys(a.dates || {}).filter((x) => x <= date).sort().pop();
    if (d) out.push({ area: a, date: d, cloud: a.dates[d].cloud ?? null });
  }
  return out;
}

/** All kept dates of all areas, as passes for the slider: [{date, cloud, kept: true}]. */
export function keptPasses(areas) {
  const by = new Map();
  for (const a of areas || []) for (const [date, d] of Object.entries(a.dates || {})) {
    const was = by.get(date);
    if (!was || (d.cloud ?? 101) < (was.cloud ?? 101)) by.set(date, { date, cloud: d.cloud ?? null, kept: true });
  }
  return [...by.values()];
}

// ---- the files ------------------------------------------------------------------------------------------------------

const fileName = (date, layer) => `${date} ${String(layer).replace(/[^\w.-]/g, '_')}.jpg`;

async function areaDir(id, create = false) {
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle(DIR, { create })).getDirectoryHandle(id, { create });
}

/** Keep one picture. */
export async function putPicture(id, date, layer, blob) {
  const fh = await (await areaDir(id, true)).getFileHandle(fileName(date, layer), { create: true });
  const w = await fh.createWritable();
  await w.write(blob);
  await w.close();
}

/** A kept picture, or null. */
export async function getPicture(id, date, layer) {
  try { return await (await (await areaDir(id)).getFileHandle(fileName(date, layer))).getFile(); } catch { return null; }
}

/** Drop the pictures of one date. */
export async function dropDate(id, date, layers) {
  const dir = await areaDir(id).catch(() => null);
  if (!dir) return;
  for (const l of layers) await dir.removeEntry(fileName(date, l)).catch(() => {});
}

/** Drop everything kept for an area. */
export async function dropArea(id) {
  const root = await navigator.storage.getDirectory();
  const top = await root.getDirectoryHandle(DIR).catch(() => null);
  if (top) await top.removeEntry(id, { recursive: true }).catch(() => {});
}
