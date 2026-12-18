// Write MiniGIS projects (.mgis2x) from the planner's seasons. A project is one Protocol Buffers message;
// the field numbers are those the MiniGIS serialiser reports for its own format, and each new layer carries
// the values MGIS2X Manager gives a layer it adds (formats/mgis2x_write.py). Pure: no DOM, no storage.
// The files read back here and in MGIS2X Manager; they have not been opened in MiniGIS itself.

import { concat, encBytes, encDouble, encFixed64, encInt, encStr } from '../mgis2x/pbwire.js';
import { safeFileName } from '../mgis2x/exporter.js';

const NET = 'mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089';
const TYPE = { int: `System.Int32, ${NET}`, float: `System.Double, ${NET}`, str: `System.String, ${NET}` };
const argb = (r, g, b, a = 255) => ((a << 24) | (r << 16) | (g << 8) | b) | 0;     // as .NET's Color.ToArgb()
const BLACK = argb(0, 0, 0), PLOT_GREEN = argb(179, 221, 188), LINE_BLUE = argb(0, 0, 255);
export const ROW_NUMBER = '||';     // the first column of every MiniGIS table: the number of the shape, from 1

const point = (x, y) => concat(encDouble(1, x), encDouble(2, y), encDouble(3, 0));
const labelMsg = (num, s) => (s ? encBytes(num, encStr(7, String(s))) : []);

function extent(coords) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of coords) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return concat(encDouble(1, x0), encDouble(2, y1), encDouble(3, x1), encDouble(4, y0));     // upper left, lower right
}

function polygon(coords, label) {
  const ring = coords.map((c) => [c[0], c[1]]);
  const a = ring[0], z = ring[ring.length - 1];
  if (a[0] !== z[0] || a[1] !== z[1]) ring.push([a[0], a[1]]);     // MiniGIS stores the first corner again at the end
  return concat(ring.map(([x, y]) => encBytes(2, point(x, y))), encBytes(6, extent(ring)), encInt(7, PLOT_GREEN), encInt(8, 1),
    labelMsg(9, label), encInt(10, BLACK), encInt(11, 1), encInt(12, 0));
}
const line = (coords, label) => concat(encInt(2, LINE_BLUE), coords.map(([x, y]) => encBytes(3, point(x, y))), encBytes(7, extent(coords)), labelMsg(8, label), encInt(10, 3));
const geopoint = (c) => concat(encInt(2, BLACK), encBytes(3, point(c[0], c[1])), encInt(5, 2));

/** The kind of a column from its values: whole numbers, numbers, or text. Empty cells do not count. */
export function columnKind(values) {
  let kind = null;
  for (const v of values) {
    if (v === null || v === undefined || v === '') continue;
    if (typeof v !== 'number' || !Number.isFinite(v)) return 'str';
    if (!Number.isInteger(v) || Math.abs(v) > 2147483647) kind = 'float';
    else if (!kind) kind = 'int';
  }
  return kind || 'str';
}

/** A value as MiniGIS stores it: text; decimals with a point; an empty cell for no value. */
export function cellText(v, kind) {
  if (v === null || v === undefined || v === '') return '';
  if (kind === 'int') return String(Math.round(v));
  if (kind === 'float') return String(Math.round(v * 1e6) / 1e6);
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function table(columns, features) {
  const names = columns.filter((c) => c !== ROW_NUMBER);
  const kinds = names.map((c) => columnKind(features.map((f) => f.attrs?.[c])));
  return encBytes(11, encBytes(1, concat(encStr(1, 'Table'), encStr(2, ROW_NUMBER), names.map((c) => encStr(2, c)),
    features.map((f, i) => encBytes(3, concat(encStr(1, String(i + 1)), names.map((c, k) => encStr(1, cellText(f.attrs?.[c], kinds[k])))))),
    encStr(4, TYPE.int), kinds.map((k) => encStr(4, TYPE[k])))));
}

const MIN = { plots: 3, ab: 2, lines: 2, points: 1, labels: 1 };

/**
 * One layer as bytes, or null when it holds no shape that can be written.
 * @param {{name: string, kind: 'plots'|'ab'|'lines'|'points'|'labels', columns?: string[], features: {coords: number[][], label?: string, attrs?: object}[]}} l
 * @param {(c: number[]) => number[]} conv into the project's coordinate system
 */
function layer(l, name, epsg, conv, ident, folder) {
  const feats = l.features.filter((f) => !f.removed && Array.isArray(f.coords) && f.coords.length >= MIN[l.kind])
    .map((f) => ({ ...f, coords: f.coords.map((c) => conv([c[0], c[1]])) }))
    .filter((f) => f.coords.every((c) => Number.isFinite(c[0]) && Number.isFinite(c[1])));
  if (!feats.length) return null;
  const all = feats.flatMap((f) => f.coords);
  const head = concat(encInt(2, 0), encInt(3, epsg), encStr(5, name), encStr(6, ''));
  let body;
  if (l.kind === 'labels') body = concat(feats.map((f) => encBytes(8, concat(encBytes(5, geopoint(f.coords[0])), encStr(7, String(f.label ?? ''))))));
  else {
    const num = l.kind === 'plots' ? 6 : l.kind === 'points' ? 5 : 4;
    const one = l.kind === 'plots' ? (f) => polygon(f.coords, f.label) : l.kind === 'points' ? (f) => geopoint(f.coords[0]) : (f) => line(f.coords, f.label);
    const columns = l.columns?.length ? l.columns : [...new Set(feats.flatMap((f) => Object.keys(f.attrs || {})))];
    body = concat(encBytes(7, concat(encBytes(1, extent(all)), feats.map((f) => encBytes(num, one(f))))), table(columns, feats));
  }
  return { count: feats.length, bytes: concat(head, body, encInt(12, 255), encInt(13, 1), encInt(14, 0), encInt(15, 0), encInt(17, ident), encInt(19, 0), encInt(24, 0),
    folder ? encBytes(26, folder) : [], encDouble(31, 0), encInt(39, 0), encInt(40, 1), encInt(41, 0)) };
}

function guidBytes(random) {
  const r = random();
  return { ref: concat(encFixed64(1, r[0] >>> 0, r[1] >>> 0), encFixed64(2, r[2] >>> 0, r[3] >>> 0)) };
}
const defaultRandom = () => crypto.getRandomValues(new Uint32Array(4));

/**
 * A project as bytes.
 * @param {{name: string, epsg: number, folders: {name: string|null, layers: object[]}[]}} project a folder without a name puts its layers at the top
 * @param {{random?: () => ArrayLike<number>}} [o] random: four 32-bit numbers for a folder's id
 * @returns {{bytes: Uint8Array, layers: number, shapes: number}}
 */
export function writeProject(project, o = {}) {
  const random = o.random || defaultRandom, used = new Set(), layers = [], folders = [];
  let shapes = 0;
  const free = (name) => {
    const shp = (n) => (/\.shp$/i.test(n) || /^Prj_/.test(n) ? n : `${n}.shp`);
    let n = shp(name), k = 1;
    while (used.has(n.toLowerCase())) n = shp(`${name} (${++k})`);
    used.add(n.toLowerCase());
    return n;
  };
  for (const f of project.folders) {
    const guid = f.name ? guidBytes(random) : null, before = layers.length;
    for (const l of f.layers) {
      const made = layer(l, free(l.name || 'Layer'), project.epsg, l.conv || ((c) => c), layers.length, guid?.ref);
      if (made) { layers.push(encBytes(3, made.bytes)); shapes += made.count; }
    }
    if (guid && layers.length > before) folders.push(encBytes(20, concat(encBytes(1, guid.ref), encStr(2, f.name))));
  }
  return { bytes: concat(encBytes(1, concat(encInt(2, project.epsg), layers)), encStr(2, project.name), folders), layers: layers.length, shapes };
}

/** The layers of a group (a season, or a group outside seasons) for writeProject, in the order of the list. */
function groupLayers(ws, shapesById, g, convert, notes, only = null) {
  const out = [];
  for (const id of g.fields) {
    if (only && !only.has(id)) continue;
    const field = ws.fields[id], shapes = shapesById[id];
    if (!field || !shapes) continue;
    const conv = convert(field.epsg, ws.zone);
    if (!conv) { notes.add(`${field.name}: its coordinate system (EPSG ${field.epsg}) cannot be converted, so it is left out.`); continue; }
    field.layers.forEach((l, n) => { if (shapes[n]?.features?.length && MIN[l.kind]) out.push({ name: l.name || field.name, kind: l.kind, columns: l.columns, features: shapes[n].features, conv }); });
  }
  return out;
}

export const MGIS_CHOICES = [
  { key: 'season', label: 'One season as a MiniGIS file…', sub: 'One .mgis2x file with the layers of that season.' },
  { key: 'seasons', label: 'Every season as its own MiniGIS file', sub: 'One .mgis2x file per season, together in one zip.' },
  { key: 'permanent', label: 'What is not tied to a season, as one MiniGIS file', sub: 'The groups outside seasons in one .mgis2x file, one folder per group.' },
  { key: 'all', label: 'Everything in one MiniGIS file', sub: 'All seasons and groups in one .mgis2x file, one folder per season or group.' },
];

/**
 * The files of one choice.
 * @param mode 'season' (with o.groupId) | 'seasons' | 'permanent' | 'all' | 'fields' (with o.fieldIds: one file with just
 *   those layers, at the top of the project when they are in one season or group, else one folder per season or group)
 * @param {{groupId?: string, fieldIds?: string[], name?: string, convert: (from: number, to: number) => (Function|null), random?: Function}} o
 * @returns {{files: {name: string, bytes: Uint8Array}[], notes: string[], layers: number, shapes: number}}
 */
export function buildMgisExport(ws, shapesById, mode, o = {}) {
  const convert = o.convert || ((a, b) => (a === b ? (c) => c : null)), notes = new Set(), files = [];
  let layers = 0, shapes = 0;
  const names = new Set();
  const fileName = (s) => { const base = safeFileName(s); let n = `${base}.mgis2x`, k = 1; while (names.has(n.toLowerCase())) n = `${base} (${++k}).mgis2x`; names.add(n.toLowerCase()); return n; };
  const add = (name, folders) => {
    const r = writeProject({ name, epsg: ws.zone, folders }, { random: o.random });
    if (!r.layers) { notes.add(`${name}: nothing to write.`); return; }
    files.push({ name: fileName(name), bytes: r.bytes }); layers += r.layers; shapes += r.shapes;
  };
  const of = (g, only) => groupLayers(ws, shapesById, g, convert, notes, only);
  const seasons = ws.groups.filter((g) => !g.permanent), permanent = ws.groups.filter((g) => g.permanent);
  if (mode === 'season') {
    const g = ws.groups.find((x) => x.id === o.groupId);
    if (g) add(g.name, [{ name: null, layers: of(g) }]);
  } else if (mode === 'seasons') for (const g of seasons) add(g.name, [{ name: null, layers: of(g) }]);
  else if (mode === 'fields') {
    const only = new Set(o.fieldIds || []), from = ws.groups.filter((g) => g.fields.some((id) => only.has(id)));
    const ids = from.flatMap((g) => g.fields.filter((id) => only.has(id)));
    const name = o.name || (ids.length === 1 ? ws.fields[ids[0]].name : from.length === 1 ? from[0].name : 'Chosen layers');
    if (from.length) add(name, from.length === 1 ? [{ name: null, layers: of(from[0], only) }] : from.map((g) => ({ name: g.name, layers: of(g, only) })));
  } else if (mode === 'permanent') add('Not tied to a season', permanent.map((g) => ({ name: g.name, layers: of(g) })));
  else add('All seasons', ws.groups.map((g) => ({ name: g.name, layers: of(g) })));
  return { files, notes: [...notes], layers, shapes };
}
