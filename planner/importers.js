// Read layer files into plain features: {coords: [[x, y], ...], label, attrs}.
// Layers are split by shape type. Files are only read, never changed.

import { tx } from '../mgis2x/i18n.js';
import { readDbf, readShp, readZip } from './tractor.js';

export class ImportError extends Error {}

const LABEL_KEYS = ['name', tx('Name'), 'NAME', 'id', 'ID', 'plot_id', 'PLOT', 'label', '_label'];

function crsCode(crs) {
  const name = crs?.properties?.name;
  if (!name) return null;
  if (/CRS84/i.test(name)) return 4326;
  const m = /EPSG:{1,2}(\d+)\s*$/i.exec(name) || /EPSG\/\d+\/(\d+)\s*$/i.exec(name);
  return m ? Number(m[1]) : null;
}

/**
 * @param {string} text GeoJSON
 * @returns {{epsg: number, layers: {name: string, kind: 'plots'|'lines'|'points', columns: string[], features: object[]}[], skipped: number}}
 *          epsg is 4326 unless the file names another system in a crs member
 */
export function parseGeoJSON(text, name = 'layer') {
  let d;
  try { d = JSON.parse(text); } catch { throw new ImportError(tx('This file is not valid GeoJSON.')); }
  let feats;
  if (d?.type === 'FeatureCollection' && Array.isArray(d.features)) feats = d.features;
  else if (d?.type === 'Feature') feats = [d];
  else if (d?.type && d.coordinates) feats = [{ type: 'Feature', geometry: d, properties: {} }];
  else throw new ImportError(tx('This file is not GeoJSON with features.'));
  const epsg = d.crs ? crsCode(d.crs) : 4326;
  if (d.crs && !epsg) throw new ImportError(tx('This GeoJSON names a coordinate system that could not be read.'));
  const by = { plots: [], lines: [], points: [] };
  const columns = new Set();
  let skipped = 0;
  const xy = (c) => [Number(c[0]), Number(c[1])];
  const push = (kind, coords, props) => {
    if (coords.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) { skipped++; return; }
    const attrs = {};
    for (const [k, v] of Object.entries(props || {})) {
      if (v !== null && typeof v === 'object') continue;
      attrs[k] = v; columns.add(k);
    }
    const key = LABEL_KEYS.find((k) => attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== '');
    by[kind].push({ coords, label: key ? String(attrs[key]) : '', attrs });
  };
  const ring = (r) => {
    const c = r.map(xy);
    if (c.length > 1 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1]) c.pop();
    return c;
  };
  for (const f of feats) {
    const g = f?.geometry, p = f?.properties;
    if (!g || !g.coordinates) { skipped++; continue; }
    try {
      if (g.type === 'Polygon') { const c = ring(g.coordinates[0]); c.length >= 3 ? push('plots', c, p) : skipped++; }
      else if (g.type === 'MultiPolygon') for (const poly of g.coordinates) { const c = ring(poly[0]); c.length >= 3 ? push('plots', c, p) : skipped++; }
      else if (g.type === 'LineString') g.coordinates.length >= 2 ? push('lines', g.coordinates.map(xy), p) : skipped++;
      else if (g.type === 'MultiLineString') for (const l of g.coordinates) l.length >= 2 ? push('lines', l.map(xy), p) : skipped++;
      else if (g.type === 'Point') push('points', [xy(g.coordinates)], p);
      else if (g.type === 'MultiPoint') for (const c of g.coordinates) push('points', [xy(c)], p);
      else skipped++;
    } catch { skipped++; }
  }
  const cols = [...columns];
  const suffix = { plots: '', lines: tx(' (lines)'), points: tx(' (points)') };
  const kinds = Object.keys(by).filter((k) => by[k].length);
  const layers = kinds.map((kind) => ({ name: name + (kinds.length > 1 ? suffix[kind] : ''), kind, columns: cols, features: by[kind] }));
  if (!layers.length) throw new ImportError(tx('No shapes found in this file.'));
  return { epsg, layers, skipped };
}

/**
 * KML as written by Google My Maps, Google Earth and this project's exports. Longitude / latitude.
 * @param {Document} doc parsed XML (DOMParser in the browser)
 */
export function parseKML(doc, name = 'layer') {
  if (!doc || doc.getElementsByTagName('parsererror').length || !doc.getElementsByTagName('kml').length) throw new ImportError(tx('This file is not valid KML.'));
  const by = { plots: [], lines: [], points: [] };
  const columns = new Set();
  const coordsOf = (el) => (el.textContent || '').trim().split(/\s+/).filter(Boolean).map((t) => t.split(',').slice(0, 2).map(Number)).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const first = (el, tag) => el.getElementsByTagName(tag)[0] || null;
  for (const pm of doc.getElementsByTagName('Placemark')) {
    const attrs = {};
    for (const d of pm.getElementsByTagName('Data')) {
      const k = d.getAttribute('name'), v = first(d, 'value')?.textContent ?? '';
      if (k) { attrs[k] = v; columns.add(k); }
    }
    const label = (first(pm, 'name')?.textContent || '').trim();
    for (const poly of pm.getElementsByTagName('Polygon')) {
      const outer = first(poly, 'outerBoundaryIs') || poly;
      const c = coordsOf(first(outer, 'coordinates') || outer);
      if (c.length > 1 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1]) c.pop();
      if (c.length >= 3) by.plots.push({ coords: c, label, attrs });
    }
    for (const ln of pm.getElementsByTagName('LineString')) {
      const c = coordsOf(first(ln, 'coordinates') || ln);
      if (c.length >= 2) by.lines.push({ coords: c, label, attrs });
    }
    for (const pt of pm.getElementsByTagName('Point')) {
      const c = coordsOf(first(pt, 'coordinates') || pt);
      if (c.length) by.points.push({ coords: [c[0]], label, attrs });
    }
  }
  const cols = [...columns];
  const suffix = { plots: '', lines: tx(' (lines)'), points: tx(' (points)') };
  const kinds = Object.keys(by).filter((k) => by[k].length);
  const layers = kinds.map((kind) => ({ name: name + (kinds.length > 1 ? suffix[kind] : ''), kind, columns: cols, features: by[kind] }));
  if (!layers.length) throw new ImportError(tx('No shapes found in this file.'));
  return { epsg: 4326, layers, skipped: 0 };
}

const SUFFIX = { plots: '', lines: tx(' (lines)'), points: tx(' (points)') };
function asLayers(by, columns, name) {
  const kinds = Object.keys(by).filter((k) => by[k].length);
  if (!kinds.length) throw new ImportError(tx('No shapes found in this file.'));
  return kinds.map((kind) => ({ name: name + (kinds.length > 1 ? SUFFIX[kind] : ''), kind, columns, features: by[kind] }));
}

/**
 * The coordinate system a .prj file names, as an EPSG code: the code itself when the text carries one,
 * otherwise UTM zones on ETRS89 or WGS 84 by name, and plain longitude / latitude.
 * @returns {number|null} null when it cannot be told
 */
export function epsgOfPrj(text) {
  const t = String(text || '');
  if (!t.trim()) return null;
  const all = [...t.matchAll(/AUTHORITY\s*\[\s*"EPSG"\s*,\s*"?(\d+)"?\s*\]/gi)];
  if (all.length && /\]\s*\]\s*$/.test(t.trim())) return Number(all.at(-1)[1]);
  const utm = /UTM[_ ]zone[_ ](\d{1,2})\s*([NS])?/i.exec(t);
  if (utm) {
    const zone = Number(utm[1]), south = (utm[2] || 'N').toUpperCase() === 'S';
    if (/ETRS/i.test(t) && !south) return 25800 + zone;
    if (/WGS[_ ]?(19)?84/i.test(t)) return (south ? 32700 : 32600) + zone;
    return null;
  }
  if (/^\s*GEOGCS/i.test(t)) return 4326;
  return null;
}

const ringArea = (r) => { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };

/**
 * A shapefile. The table (.dbf) and the coordinate system (.prj) are optional; without a .prj,
 * coordinates that fit longitude and latitude are taken as such, anything else has to be asked.
 * Holes in polygons are left out; each outer ring becomes one shape.
 * @param {{shp: Uint8Array, dbf?: Uint8Array, prj?: string}} set
 */
export function parseShapefile(set, name = 'layer') {
  let shp, dbf = { fields: [], rows: [] };
  try { shp = readShp(set.shp); if (set.dbf) dbf = readDbf(set.dbf); } catch (e) { throw new ImportError(e.message); }
  const by = { plots: [], lines: [], points: [] };
  let skipped = 0, lonlat = true;
  const key = LABEL_KEYS.find((k) => dbf.fields.includes(k));
  shp.shapes.forEach((parts, i) => {
    const attrs = dbf.rows[i] || {}, label = key ? String(attrs[key] ?? '') : '';
    let n = 0;
    const add = (kind, coords) => {
      if (coords.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return;
      if (coords.some(([x, y]) => Math.abs(x) > 180 || Math.abs(y) > 90)) lonlat = false;
      by[kind].push({ coords, label, attrs }); n++;
    };
    if (shp.type === 'point') { if (parts[0]) add('points', [parts[0][0]]); }
    else if (shp.type === 'line') { for (const part of parts) if (part.length >= 2) add('lines', part); }
    else {
      const rings = parts.map((r) => (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1] ? r.slice(0, -1) : r)).filter((r) => r.length >= 3);
      const outer = rings.filter((r) => ringArea(r) < 0);          // outer rings run clockwise in a shapefile
      for (const r of outer.length ? outer : rings.slice(0, 1)) add('plots', r);
    }
    if (!n) skipped++;
  });
  const layers = asLayers(by, dbf.fields, name);
  const epsg = set.prj ? epsgOfPrj(set.prj) : (lonlat ? 4326 : null);
  return { epsg, layers, skipped };
}

/**
 * GPX from a handheld GPS or a phone: waypoints become points, tracks and routes become lines.
 * @param {Document} doc parsed XML
 */
export function parseGPX(doc, name = 'layer') {
  if (!doc || doc.getElementsByTagName('parsererror').length || !doc.getElementsByTagName('gpx').length) throw new ImportError(tx('This file is not valid GPX.'));
  const by = { plots: [], lines: [], points: [] };
  const at = (el) => [Number(el.getAttribute('lon')), Number(el.getAttribute('lat'))];
  const ok = ([x, y]) => Number.isFinite(x) && Number.isFinite(y);
  const text = (el, tag) => { for (const c of el.childNodes) if (c.nodeName === tag) return (c.textContent || '').trim(); return ''; };
  const columns = ['name', 'ele', 'time', 'desc'];
  for (const w of doc.getElementsByTagName('wpt')) {
    const c = at(w);
    if (!ok(c)) continue;
    const attrs = {};
    for (const k of columns) { const v = text(w, k); if (v) attrs[k] = v; }
    by.points.push({ coords: [c], label: attrs.name || '', attrs });
  }
  const line = (owner, pts) => { const c = [...pts].map(at).filter(ok); if (c.length >= 2) { const n = text(owner, 'name'); by.lines.push({ coords: c, label: n, attrs: n ? { name: n } : {} }); } };
  for (const trk of doc.getElementsByTagName('trk')) for (const seg of trk.getElementsByTagName('trkseg')) line(trk, seg.getElementsByTagName('trkpt'));
  for (const rte of doc.getElementsByTagName('rte')) line(rte, rte.getElementsByTagName('rtept'));
  return { epsg: 4326, layers: asLayers(by, columns, name), skipped: 0 };
}

const baseOf = (n) => n.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
const extOf = (n) => (/\.([^./\\]+)$/.exec(n)?.[1] || '').toLowerCase();

/**
 * Sort a pile of picked files into things to read: zips and KMZ are opened, the parts of a
 * shapefile are put together by name. Each entry is one layer file.
 * @param {{name: string, bytes: Uint8Array}[]} files
 * @returns {Promise<{name: string, ext: string, bytes?: Uint8Array, set?: object}[]>}
 */
export async function gatherLayerFiles(files) {
  const flat = [];
  for (const f of files) {
    const ext = extOf(f.name);
    if (ext === 'zip' || ext === 'kmz') {
      let inner;
      try { inner = await readZip(f.bytes); } catch (e) { throw new ImportError(`${f.name}: ${e.message}`); }
      const known = inner.filter((x) => ['shp', 'dbf', 'prj', 'kml', 'geojson', 'json', 'gpx', 'mgis2x'].includes(extOf(x.name)));
      if (!known.length) throw new ImportError(tx`${f.name}: nothing in it that this app reads.`);
      for (const x of known) flat.push({ name: ext === 'kmz' && extOf(x.name) === 'kml' ? `${baseOf(f.name)}.kml` : x.name.replace(/^.*[\\/]/, ''), bytes: x.bytes, dir: f.name + '/' + x.name.replace(/[^\\/]*$/, '') });
    } else flat.push({ name: f.name, bytes: f.bytes, dir: '' });
  }
  const out = [], sets = new Map();
  for (const f of flat) {
    const ext = extOf(f.name);
    if (['shp', 'dbf', 'prj'].includes(ext)) {
      const k = f.dir + baseOf(f.name).toLowerCase();
      if (!sets.has(k)) sets.set(k, { name: baseOf(f.name) });
      sets.get(k)[ext] = ext === 'prj' ? new TextDecoder().decode(f.bytes) : f.bytes;
    } else if (!['shx', 'cpg', 'qpj', 'sbn', 'sbx'].includes(ext)) out.push({ name: f.name, ext, bytes: f.bytes });
  }
  for (const set of sets.values()) {
    if (set.shp) out.push({ name: `${set.name}.shp`, ext: 'shp', set });
    else throw new ImportError(tx`${set.name}: the .shp file is missing. Pick the .shp together with its .dbf and .prj.`);
  }
  return out;
}
