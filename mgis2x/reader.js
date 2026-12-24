// Read .mgis2x projects in the browser. No server, no MiniGIS program files.
// Field numbers are those the MiniGIS serialiser reports for its own format.

import { tx } from './i18n.js';
import { BYTES, FIXED64, VARINT, WireError, doubleAt, fields, hex8, text } from './pbwire.js';

export class ProjectError extends Error {}

/** kind of stored object -> layer type shown in the app */
const KIND_TYPE = { polygon: 'polygon', polyline: 'polyline', point: 'point', label: 'label', measure: 'measure' };

const INT_TYPES = ['Int16', 'Int32', 'Int64', 'UInt16', 'UInt32', 'UInt64', 'Byte', 'SByte'];
const FLOAT_TYPES = ['Double', 'Single', 'Decimal'];

/** 'System.Int32, mscorlib, Version=...' -> 'Int32' */
export function cleanType(t) {
  const first = (t || '').split(',')[0].trim() || 'String';
  return first.replace(/^System\./, '');
}

/**
 * An attribute cell (stored as text) as a typed value. An empty cell is null in
 * every column. Decimals are stored with a point; a decimal comma is accepted.
 */
export function convertValue(s, type) {
  if (s === '') return null;
  if (INT_TYPES.includes(type) || FLOAT_TYPES.includes(type)) {
    const v = s.trim();
    if (!v) return null;
    const n = Number(v.replace(',', '.'));
    if (Number.isNaN(n)) return s;
    return INT_TYPES.includes(type) ? Math.trunc(n) : n;
  }
  if (type === 'Boolean') {
    const v = s.trim().toLowerCase();
    return v === 'true' ? true : v === 'false' ? false : s;
  }
  return s;
}

function point(buf, view, a, b) {
  let x = 0, y = 0;
  for (const [num, wt, p] of fields(buf, a, b)) {
    if (wt !== FIXED64) continue;
    if (num === 1) x = doubleAt(view, p);
    else if (num === 2) y = doubleAt(view, p);
  }
  return [x, y];
}

function labelText(buf, a, b) {
  for (const [num, wt, p, q] of fields(buf, a, b)) if (num === 7 && wt === BYTES) return text(buf, p, q);
  return '';
}

function ring(buf, view, a, b, coordField, labelField) {
  const coords = [];
  let label = '';
  for (const [num, wt, p, q] of fields(buf, a, b)) {
    if (wt !== BYTES) continue;
    if (num === coordField) coords.push(point(buf, view, p, q));
    else if (num === labelField) label = labelText(buf, p, q);
  }
  return { coords, label };
}

function geopoint(buf, view, a, b) {
  for (const [num, wt, p, q] of fields(buf, a, b)) if (num === 3 && wt === BYTES) return [point(buf, view, p, q)];
  return [];
}

function decodeObject(buf, view, kind, a, b) {
  if (kind === 'polygon') return ring(buf, view, a, b, 2, 9);
  if (kind === 'polyline') return ring(buf, view, a, b, 3, 8);
  if (kind === 'point') return { coords: geopoint(buf, view, a, b), label: '' };
  if (kind === 'label') {
    let coords = [], label = '';
    for (const [num, wt, p, q] of fields(buf, a, b)) {
      if (wt !== BYTES) continue;
      if (num === 5) coords = geopoint(buf, view, p, q);
      else if (num === 7) label = text(buf, p, q);
    }
    return { coords, label };
  }
  if (kind === 'measure') {
    for (const [num, wt, p, q] of fields(buf, a, b)) if (num === 1 && wt === BYTES) return { coords: [], label: labelText(buf, p, q) };
  }
  return { coords: [], label: '' };
}

function readTable(buf, a, b) {
  const names = [], types = [], rows = [];
  for (const [num, wt, p, q] of fields(buf, a, b)) {
    if (wt !== BYTES) continue;
    if (num === 2) names.push(text(buf, p, q));
    else if (num === 4) types.push(text(buf, p, q));
    else if (num === 3) rows.push([p, q]);
  }
  const columns = names.map((name, i) => ({ name, type: cleanType(types[i]) }));
  return { columns, rows };
}

function rowValues(buf, table, i) {
  const [p, q] = table.rows[i];
  const cells = [];
  for (const [num, wt, x, y] of fields(buf, p, q)) if (num === 1 && wt === BYTES) cells.push(text(buf, x, y));
  const out = {};
  table.columns.forEach((c, k) => { out[c.name] = k < cells.length ? convertValue(cells[k], c.type) : null; });
  return out;
}

function guid(buf, a, b) {
  let lo = '', hi = '';
  for (const [num, wt, p] of fields(buf, a, b)) {
    if (wt !== FIXED64) continue;
    if (num === 1) lo = hex8(buf, p);
    else if (num === 2) hi = hex8(buf, p);
  }
  return lo + hi;
}

/** Layer name without illegal file-name characters and without a trailing .shp */
export function baseName(raw) {
  const safe = String(raw).replace(/[<>:"/\\|?*]/g, '_').trim();
  return safe.toLowerCase().endsWith('.shp') ? safe.slice(0, -4) : safe;
}

function readLayer(buf, a, b, index, folders) {
  let sourceName = '', table = null, folder = '';
  const objs = { polygon: [], polyline: [], point: [], label: [], measure: [], helpline: [] };
  for (const [num, wt, p, q] of fields(buf, a, b)) {
    if (wt !== BYTES) continue;
    if (num === 5) sourceName = text(buf, p, q);
    else if (num === 7) {
      for (const [n2, w2, p2, q2] of fields(buf, p, q)) {
        if (w2 !== BYTES) continue;
        if (n2 === 6) objs.polygon.push([p2, q2]);
        else if (n2 === 4) objs.polyline.push([p2, q2]);
        else if (n2 === 5) objs.point.push([p2, q2]);
      }
    } else if (num === 8) objs.label.push([p, q]);
    else if (num === 9) objs.measure.push([p, q]);
    else if (num === 10) objs.helpline.push([p, q]);
    else if (num === 11) {
      for (const [n2, w2, p2, q2] of fields(buf, p, q)) if (n2 === 1 && w2 === BYTES) table = readTable(buf, p2, q2);
    } else if (num === 26) folder = folders.get(guid(buf, p, q)) || '';
  }
  const stored = [];
  for (const kind of ['polygon', 'polyline', 'point', 'label', 'measure']) for (const [p, q] of objs[kind]) stored.push([kind, p, q]);
  for (const [p, q] of objs.helpline) stored.push(['polyline', p, q]);
  const type = stored.length ? KIND_TYPE[stored[0][0]] : 'empty';
  return {
    layer: {
      index, sourceName, name: baseName(sourceName), type, count: stored.length,
      columns: table ? table.columns : [], rows: table ? table.rows.length : 0, folder, group: '',
    },
    stored, table,
  };
}

/**
 * Parse the bytes of a .mgis2x file.
 * @param {Uint8Array} bytes
 * @param {string} fileName used as the project name when the file holds none
 * @returns {{name: string, epsg: number|null, layers: object[], features: (index: number) => object[]}}
 */
export function readProject(bytes, fileName = '') {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  try {
    let name = '', mapRange = null;
    const folders = new Map();
    for (const [num, wt, p, q] of fields(buf)) {
      if (wt !== BYTES) continue;
      if (num === 1) mapRange = [p, q];
      else if (num === 2) name = text(buf, p, q);
      else if (num === 20) {
        let key = null, val = '';
        for (const [n2, w2, p2, q2] of fields(buf, p, q)) {
          if (w2 !== BYTES) continue;
          if (n2 === 1) key = guid(buf, p2, q2);
          else if (n2 === 2) val = text(buf, p2, q2);
        }
        if (key !== null) folders.set(key, val);
      }
    }
    if (!mapRange) throw new ProjectError(tx('This is not a MiniGIS project file (.mgis2x).'));
    let epsg = null;
    const ranges = [];
    for (const [num, wt, p, q] of fields(buf, mapRange[0], mapRange[1])) {
      if (num === 2 && wt === VARINT) epsg = p || null;
      else if (num === 3 && wt === BYTES) ranges.push([p, q]);
    }
    const layers = [], stored = [];
    ranges.forEach(([p, q], i) => {
      const r = readLayer(buf, p, q, i, folders);
      layers.push(r.layer);
      stored.push(r);
    });
    const cache = new Map();
    const features = (index) => {
      if (!cache.has(index)) {
        const { stored: objs, table } = stored[index];
        const nrows = table ? table.rows.length : 0;
        cache.set(index, objs.map(([kind, p, q], k) => {
          const o = decodeObject(buf, view, kind, p, q);
          return { coords: o.coords, label: o.label, attrs: k < nrows ? rowValues(buf, table, k) : {} };
        }));
      }
      return cache.get(index);
    };
    return { name: name || fileName.replace(/\.mgis2x$/i, ''), epsg, layers, features };
  } catch (ex) {
    if (ex instanceof WireError) throw new ProjectError(tx('This file is damaged or is not a MiniGIS project (.mgis2x).'));
    throw ex;
  }
}
