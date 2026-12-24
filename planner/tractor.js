// Lines from a tractor display: the AB lines (swaths) and line features of a Trimble AgGPS folder,
// read from its shapefiles and turned into guide lines, so a trial can be laid along the lines the
// machine really drives. Pure, except that a zip is unpacked with the browser's own inflate.
//
// AgGPS/Data/<client>/<farm>/<field>/Swaths.shp (+ .dbf) holds the guidance lines, LineFeature.shp
// other lines; coordinates are longitude and latitude (WGS 84), with no .prj file.

import { tx } from '../mgis2x/i18n.js';
import { epsgInfo, lonLatToUtm } from '../mgis2x/utm.js';
import { addGuide } from './guides.js';

export class TractorError extends Error {}
export const CURVE_LIMIT_M = 0.5;

/** Shapes of a .shp file: {type: 'point'|'line'|'polygon', shapes: number[][][][]} (each shape a list of parts). */
export function readShp(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 100 || d.getInt32(0, false) !== 9994) throw new TractorError(tx('This is not a shapefile (.shp).'));
  const code = d.getInt32(32, true) % 10, type = { 1: 'point', 3: 'line', 5: 'polygon' }[code];
  if (!type) throw new TractorError(tx('The shapefile holds a kind of shape this app does not read.'));
  const shapes = [];
  let pos = 100;
  while (pos + 8 <= bytes.length) {
    const len = d.getInt32(pos + 4, false) * 2, at = pos + 8;
    pos = at + len;
    if (pos > bytes.length || len < 4) break;
    const t = d.getInt32(at, true) % 10;
    if (t === 0) { shapes.push([]); continue; }
    if (t === 1) { shapes.push([[[d.getFloat64(at + 4, true), d.getFloat64(at + 12, true)]]]); continue; }
    const nParts = d.getInt32(at + 36, true), nPoints = d.getInt32(at + 40, true), p0 = at + 44, xy = p0 + nParts * 4;
    if (nParts < 0 || nPoints < 0 || xy + nPoints * 16 > at + len) throw new TractorError(tx('The shapefile is cut off or damaged.'));
    const starts = Array.from({ length: nParts }, (_, i) => d.getInt32(p0 + i * 4, true)), parts = [];
    for (let i = 0; i < nParts; i++) {
      const end = i + 1 < nParts ? starts[i + 1] : nPoints, part = [];
      for (let k = starts[i]; k < end; k++) part.push([d.getFloat64(xy + k * 16, true), d.getFloat64(xy + k * 16 + 8, true)]);
      parts.push(part);
    }
    shapes.push(parts);
  }
  return { type, shapes };
}

/** Rows of a .dbf file as text: {fields: string[], rows: object[]} */
export function readDbf(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33) throw new TractorError(tx('This is not a table file (.dbf).'));
  const n = d.getUint32(4, true), head = d.getUint16(8, true), size = d.getUint16(10, true), fields = [];
  let utf = new TextDecoder('utf-8', { fatal: true }), latin = new TextDecoder('latin1');
  const str = (b) => { try { return utf.decode(b); } catch { return latin.decode(b); } };
  for (let p = 32; p + 32 <= head && bytes[p] !== 0x0d; p += 32) {
    let e = p; while (e < p + 11 && bytes[e] !== 0) e++;
    fields.push({ name: str(bytes.subarray(p, e)), len: bytes[p + 16] });
  }
  const rows = [];
  for (let i = 0; i < n; i++) {
    let p = head + i * size + 1;
    if (p + size - 1 > bytes.length) break;
    const row = {};
    for (const f of fields) { row[f.name] = str(bytes.subarray(p, p + f.len)).trim(); p += f.len; }
    rows.push(row);
  }
  return { fields: fields.map((f) => f.name), rows };
}

/** The files of a zip: [{name, bytes}]. Folders are left out. */
export async function readZip(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let e = bytes.length - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new TractorError(tx('This is not a zip file.'));
  const count = d.getUint16(e + 10, true), out = [];
  let p = d.getUint32(e + 16, true);
  for (let i = 0; i < count && p + 46 <= bytes.length && d.getUint32(p, true) === 0x02014b50; i++) {
    const method = d.getUint16(p + 10, true), csize = d.getUint32(p + 20, true), nlen = d.getUint16(p + 28, true), xlen = d.getUint16(p + 30, true), clen = d.getUint16(p + 32, true), local = d.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;
    const start = local + 30 + d.getUint16(local + 26, true) + d.getUint16(local + 28, true), raw = bytes.subarray(start, start + csize);
    if (method === 0) out.push({ name, bytes: raw });
    else if (method === 8) out.push({ name, bytes: new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) });
    else throw new TractorError(tx`${name}: packed in a way this app does not read.`);
  }
  return out;
}

const WANTED = { swaths: tx('AB line'), linefeature: tx('Line') };

/**
 * The lines in a set of files (the files of an AgGPS folder, or loose Swaths.shp / .dbf files).
 * @param {{name: string, bytes: Uint8Array}[]} files names may carry folders
 * @returns {{group: string, lines: {name: string, coords: number[][], kind: string}[]}[]} coords are longitude, latitude
 */
export function tractorLines(files) {
  const by = new Map();
  for (const f of files) {
    const path = f.name.replace(/\\/g, '/'), m = /^(.*?)([^/]+)\.(shp|dbf)$/i.exec(path);
    if (!m || !WANTED[m[2].toLowerCase()]) continue;
    const key = `${m[1]}|${m[2].toLowerCase()}`;
    by.set(key, { ...(by.get(key) || {}), dir: m[1], base: m[2].toLowerCase(), [m[3].toLowerCase()]: f.bytes });
  }
  const groups = new Map();
  for (const x of by.values()) {
    if (!x.shp) continue;
    const shp = readShp(x.shp);
    if (shp.type !== 'line') continue;
    const rows = x.dbf ? readDbf(x.dbf).rows : [], field = x.dir.split('/').filter(Boolean).at(-1) || '';
    if (!groups.has(x.dir)) groups.set(x.dir, { group: field, lines: [] });
    const list = groups.get(x.dir).lines;
    shp.shapes.forEach((parts, i) => parts.forEach((coords, k) => {
      if (coords.length < 2) return;
      const base = rows[i]?.NAME || `${WANTED[x.base]} ${list.length + 1}`;
      list.push({ name: parts.length > 1 ? `${base} (${k + 1})` : base, coords, kind: x.base });
    }));
  }
  return [...groups.values()].filter((g) => g.lines.length);
}

/** The UTM zone (EPSG, ETRS89 in Europe's zones 28 to 38, else WGS 84) a longitude and latitude lie in. */
export function zoneOf(lon, lat) {
  const z = Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1));
  return lat < 0 ? 32700 + z : (z >= 28 && z <= 38 ? 25800 + z : 32600 + z);
}

/**
 * Add tractor lines to the workspace as guide lines, one group per field folder ("Tractor: <field>").
 * A guide is straight: a line with more than two points becomes the line from its first to its last
 * point, and is counted in `curved` when it strays more than CURVE_LIMIT_M from that.
 * @returns {{ws, added: number, curved: number, groups: string[], zone: number}}
 */
export function addTractorLines(ws, groups, fallbackName = tx('Tractor lines')) {
  const first = groups[0]?.lines[0]?.coords[0];
  if (!first) throw new TractorError(tx('No lines were found. Choose the Swaths or LineFeature files of an AgGPS field folder, or a zip of the folder.'));
  const zone = ws.zone || zoneOf(first[0], first[1]), info = epsgInfo(zone);
  if (info?.kind !== 'utm') throw new TractorError(tx('The map is not in a UTM zone, so tractor lines cannot be placed on it.'));
  const utm = ([lon, lat]) => lonLatToUtm(lon, lat, info.zone, info.south);
  let out = { ...ws, zone }, added = 0, curved = 0;
  const names = [];
  for (const g of groups) {
    const group = tx`Tractor: ${g.group || fallbackName}`;
    names.push(group);
    for (const l of g.lines) {
      const pts = l.coords.map(utm), a = pts[0], b = pts.at(-1), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      if (pts.some((p) => Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len > CURVE_LIMIT_M)) curved++;
      out = addGuide(out, { a, b }, zone, l.name, undefined, group);
      added++;
    }
  }
  if (!added) throw new TractorError(tx('The files hold no line with a length.'));
  return { ws: out, added, curved, groups: names, zone };
}
