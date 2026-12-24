// A placed trial as files: GeoJSON (UTM metres, or longitude and latitude), KML and Shapefile. Pure.
//
// Every plot carries the same properties in every format:
//   id (trial id and plot id), plot_id (r<row>c<column>), plot_number, plot_row, plot_col, block,
//   category, label, trial, method, then the imported attributes.
// Places without a plot are left out. Plots can be trimmed (inset) on export; the stored trial is
// not changed by that.

import { tx } from '../../mgis2x/i18n.js';
import { epsgInfo, utmToLonLat } from '../../mgis2x/utm.js';
import { kmlChunk, kmlPlacemark, kmlStyle } from '../../mgis2x/kml.js';
import { safeFileName, timeStamp } from '../../mgis2x/exporter.js';
import { makeZip } from '../../mgis2x/zip.js';
import { TrialError } from './design.js';
import { METHOD, exportPlots, frameOf } from './record.js';

export const FORMATS = [
  { key: 'geojson_utm', name: tx('GeoJSON, UTM metres'), help: tx('For GIS programs and scripts. Coordinates in the trial\'s UTM zone, which the file names.') },
  { key: 'geojson_lonlat', name: tx('GeoJSON, longitude and latitude'), help: tx('For web maps and drone software.') },
  { key: 'kml', name: 'KML', help: tx('For Google My Maps and Google Earth.') },
  { key: 'shp', name: 'Shapefile', help: tx('For QGIS, ArcGIS and older programs. Four files; column names are cut to 10 characters.') },
  { key: 'mgis2x', name: tx('Trial file for MiniGIS'), help: tx('MGIS2X Manager on the PC puts it into a copy of a MiniGIS project, as a plot layer and a line layer. Always the whole plots and all guidance lines. Not tried yet: opening the new project in MiniGIS.') },
];
export const TRIAL_FILE_SCHEMA = 'pheno-trial-file';
const BUILT_IN = ['||', 'ROW', 'COL', 'DATE', 'TIME', 'ID', 'NAME', 'AREA', 'NUMBER', 'BLOCK'];

/** The properties of one plot, the same in every format. */
export function plotProperties(f, trialId, trialName) {
  const extra = Object.fromEntries(Object.entries(f.attrs || {}).filter(([k]) => !BUILT_IN.includes(k)));
  return { id: `${trialId}:${f.id}`, plot_id: f.id, plot_number: f.attrs.NUMBER, plot_row: f.attrs.ROW, plot_col: f.attrs.COL, block: f.attrs.BLOCK,
    category: f.category || 'research', label: f.label || '', trial: trialName, method: METHOD, area_m2: f.attrs.AREA, ...extra };
}

const closed = (ring) => [...ring, ring[0]];
const round = (v, d) => Number(v.toFixed(d));

function lonLat(zone) {
  const info = epsgInfo(zone);
  if (info?.kind !== 'utm') throw new TrialError(tx('The trial is not in a UTM zone, so it cannot be written as longitude and latitude.'));
  return ([x, y]) => utmToLonLat(x, y, info.zone, info.south);
}

/** GeoJSON text. utm true: metres in the zone, with a `crs` member naming it; false: longitude and latitude (no `crs`, as the standard says). */
export function geojson(name, items, zone, utm) {
  const to = utm ? ([x, y]) => [round(x, 3), round(y, 3)] : ((ll) => (c) => ll(c).map((v) => round(v, 8)))(lonLat(zone));
  const features = items.map((it) => ({ type: 'Feature', properties: it.properties,
    geometry: it.kind === 'point' ? { type: 'Point', coordinates: to(it.coords[0]) } : it.kind === 'line' ? { type: 'LineString', coordinates: it.coords.map(to) } : { type: 'Polygon', coordinates: [closed(it.coords).map(to)] } }));
  const fc = { type: 'FeatureCollection', name, ...(utm ? { crs: { type: 'name', properties: { name: `urn:ogc:def:crs:EPSG::${zone}` } } } : {}), features };
  return JSON.stringify(fc);
}

/** KML documents (split to the My Maps limits): [{text, count}]. Items of kind 'line' are left out unless `all` is set; then lines and points are written too. */
export function kml(name, items, zone, colour = '#0f766e', all = false) {
  const ll = lonLat(zone), text = (c) => c.map(([x, y]) => `${x.toFixed(7)},${y.toFixed(7)}`).join(' ');
  const pms = items.filter((it) => all || (it.kind !== 'line' && it.kind !== 'point')).map((it) => {
    const c = it.coords.map(ll), pm = kmlPlacemark(String(it.properties.label || it.properties.plot_number || name), c, 'plot', { data: it.properties });
    if (it.kind === 'line') return pm.replace(/<Polygon>.*<\/Polygon>/s, `<LineString><coordinates>${text(c)}</coordinates></LineString>`);
    if (it.kind === 'point') return pm.replace(/<Polygon>.*<\/Polygon>/s, `<Point><coordinates>${text(c.slice(0, 1))}</coordinates></Point>`);
    return pm;
  });
  return kmlChunk(pms, name, [kmlStyle('plot', colour, 1.5, 0x40)]);
}

// ---- Shapefile ------------------------------------------------------------------------------------------

/** The .prj text (ESRI WKT) of a UTM zone on ETRS89 or WGS 84. */
export function prjText(zone) {
  const info = epsgInfo(zone);
  if (info?.kind !== 'utm') throw new TrialError(tx('The trial is not in a UTM zone, so a shapefile cannot name its coordinates.'));
  const etrs = zone >= 25828 && zone <= 25838;
  const geo = etrs ? 'GEOGCS["GCS_ETRS_1989",DATUM["D_ETRS_1989",SPHEROID["GRS_1980",6378137.0,298.257222101]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]'
    : 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';
  return `PROJCS["${etrs ? 'ETRS_1989' : 'WGS_1984'}_UTM_Zone_${info.zone}${info.south ? 'S' : 'N'}",${geo},PROJECTION["Transverse_Mercator"],PARAMETER["False_Easting",500000.0],PARAMETER["False_Northing",${info.south ? '10000000.0' : '0.0'}],`
    + `PARAMETER["Central_Meridian",${(info.zone * 6 - 183).toFixed(1)}],PARAMETER["Scale_Factor",0.9996],PARAMETER["Latitude_Of_Origin",0.0],UNIT["Meter",1.0]]`;
}

/** Shapefile column names: at most 10 characters of A-Z, 0-9 and _, and no two alike. */
export function dbfNames(keys) {
  const used = new Set();
  return keys.map((k) => {
    let base = k.normalize('NFKD').replace(/[^\x20-\x7e]/g, '').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 10) || 'col', name = base, n = 1;
    while (used.has(name.toLowerCase())) { const tail = String(++n); name = base.slice(0, 10 - tail.length) + tail; }
    used.add(name.toLowerCase());
    return name;
  });
}

function signedArea(ring) { let a = 0; for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1]; return a / 2; }

/** The .prj text of plain longitude and latitude on WGS 84. */
export const PRJ_WGS84 = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

/**
 * Write a shapefile: .shp, .shx and .dbf as bytes.
 * @param {'polygon'|'line'|'point'} kind
 * @param {number[][][]} shapes one list of [x, y] per record (a polygon's ring, closed or not; a line; one point)
 * @param {{name: string, type: 'C'|'N'|'F', width: number, decimals?: number}[]} fields C text, N whole number, F number with decimals
 * @param {Array[]} rows one list of values per record, in the order of `fields`
 */
export function writeShapefile(kind, shapes, fields, rows, when = new Date()) {
  const type = { point: 1, line: 3, polygon: 5 }[kind], enc = new TextEncoder();
  const parts = shapes.map((c) => {
    if (kind !== 'polygon') return c;
    const ring = c.length > 1 && c[0][0] === c.at(-1)[0] && c[0][1] === c.at(-1)[1] ? c.slice() : closed(c);
    return signedArea(ring) > 0 ? ring.reverse() : ring;        // outer rings run clockwise in a shapefile
  });
  const recLen = (pts) => (kind === 'point' ? 4 + 16 : 4 + 32 + 4 + 4 + 4 + pts.length * 16);        // type, [box, parts, points, part index,] points
  const shpLen = 100 + parts.reduce((a, p) => a + 8 + recLen(p), 0);
  const shp = new DataView(new ArrayBuffer(shpLen)), shx = new DataView(new ArrayBuffer(100 + parts.length * 8));
  let box = [Infinity, Infinity, -Infinity, -Infinity];
  const boxOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  let at = 100;
  parts.forEach((pts, i) => {
    const b = boxOf(pts), len = recLen(pts);
    box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
    shx.setInt32(100 + i * 8, at / 2); shx.setInt32(104 + i * 8, len / 2);
    shp.setInt32(at, i + 1); shp.setInt32(at + 4, len / 2);
    let o = at + 8;
    shp.setInt32(o, type, true); o += 4;
    if (kind !== 'point') {
      for (const v of b) { shp.setFloat64(o, v, true); o += 8; }
      shp.setInt32(o, 1, true); shp.setInt32(o + 4, pts.length, true); shp.setInt32(o + 8, 0, true); o += 12;
    }
    for (const [x, y] of pts) { shp.setFloat64(o, x, true); shp.setFloat64(o + 8, y, true); o += 16; }
    at += 8 + len;
  });
  if (!parts.length) box = [0, 0, 0, 0];
  for (const [view, length] of [[shp, shpLen], [shx, 100 + parts.length * 8]]) {
    view.setInt32(0, 9994); view.setInt32(24, length / 2); view.setInt32(28, 1000, true); view.setInt32(32, type, true);
    box.forEach((v, i) => view.setFloat64(36 + i * 8, v, true));
  }

  const headLen = 32 + 32 * fields.length + 1, rowLen = 1 + fields.reduce((a, f) => a + f.width, 0);
  const dbf = new Uint8Array(headLen + rowLen * rows.length + 1), dv = new DataView(dbf.buffer);
  dbf[0] = 3; dbf[1] = when.getFullYear() - 1900; dbf[2] = when.getMonth() + 1; dbf[3] = when.getDate();
  dv.setUint32(4, rows.length, true); dv.setUint16(8, headLen, true); dv.setUint16(10, rowLen, true);
  fields.forEach((f, c) => { const o = 32 + c * 32; dbf.set(enc.encode(f.name).slice(0, 10), o); dbf[o + 11] = f.type === 'C' ? 0x43 : 0x4e; dbf[o + 16] = f.width; dbf[o + 17] = f.type === 'F' ? f.decimals || 0 : 0; });
  dbf[headLen - 1] = 0x0d;
  rows.forEach((row, r) => {
    let o = headLen + r * rowLen;
    dbf[o++] = 0x20;
    fields.forEach((f, c) => {
      const v = row[c];
      dbf.fill(0x20, o, o + f.width);
      if (f.type === 'C') dbf.set(enc.encode(v === null || v === undefined ? '' : String(v)).slice(0, f.width), o);
      else { const t = enc.encode(f.type === 'N' ? String(Math.trunc(Number(v) || 0)) : (Number(v) || 0).toFixed(f.decimals || 0)).slice(0, f.width); dbf.set(t, o + f.width - t.length); }     // numbers sit to the right
      o += f.width;
    });
  });
  dbf[dbf.length - 1] = 0x1a;
  return { shp: new Uint8Array(shp.buffer), shx: new Uint8Array(shx.buffer), dbf };
}

/**
 * A shapefile of plots (or of lines) with all their properties as text columns, in the trial's zone.
 * @returns {{shp: Uint8Array, shx: Uint8Array, dbf: Uint8Array, prj: Uint8Array, cpg: Uint8Array}}
 */
export function shapefile(items, zone, when = new Date()) {
  const enc = new TextEncoder(), line = items.length > 0 && items[0].kind === 'line', point = items.length > 0 && items[0].kind === 'point';
  // text columns, UTF-8 (the .cpg says so), each as wide as its longest value
  const keys = [...new Set(items.flatMap((it) => Object.keys(it.properties)))], names = dbfNames(keys);
  const rows = items.map((it) => keys.map((k) => { const v = it.properties[k]; return v === null || v === undefined ? '' : String(v); }));
  const fields = keys.map((_, c) => ({ name: names[c], type: 'C', width: Math.min(254, Math.max(1, ...rows.map((row) => enc.encode(row[c]).length))) }));
  return { ...writeShapefile(point ? 'point' : line ? 'line' : 'polygon', items.map((it) => it.coords), fields, rows, when), prj: enc.encode(prjText(zone)), cpg: enc.encode('UTF-8') };
}

// ---- the trial file -------------------------------------------------------------------------------------

/**
 * A trial as one JSON file for MGIS2X Manager, which writes it into a MiniGIS project: every plot that is
 * not taken out, with the columns MiniGIS gives a plot, and every guidance line with its code. The design
 * and the placement record come along so the trial can be worked out again from its numbers.
 */
export function trialFile(t, trial, design, now = new Date()) {
  const r3 = ([x, y]) => [round(x, 3), round(y, 3)];
  const plots = t.plots.filter((f) => !f.removed);
  return JSON.stringify({
    schema: TRIAL_FILE_SCHEMA, version: 1, name: trial.name, id: trial.id, method: METHOD, epsg: t.record.zone, saved: now.toISOString(),
    design: design || null, record: t.record,
    plot_columns: t.plotColumns, line_columns: t.lineColumns,
    plots: plots.map((f) => ({ id: f.id, label: f.label || '', category: f.category || 'research', attrs: f.attrs, coords: f.coords.map(r3) })),
    lines: t.lines.map((f, i) => ({ type: t.lineTypes[i], attrs: f.attrs, coords: f.coords.map(r3) })),
    points: (t.points || []).map((f) => ({ coords: f.coords.map(r3) })),
  });
}

// ---- the whole export -----------------------------------------------------------------------------------

/**
 * @param t a placed trial (record.js trialFromRecord, with its data)
 * @param {{id: string, name: string}} trial
 * @param {{formats: string[], design?: object, inset?: {left?, right?, top?, bottom?}, frame?: boolean, lines?: boolean, colour?: string, now?: Date}} o
 *        frame: also the trial's outer frame as one polygon; lines: also the guidance lines (not in KML)
 * @returns {{files: {name: string, bytes: Uint8Array}[], summary: string, notes: string[]}}
 */
export function buildTrialExport(t, trial, o) {
  const formats = (o.formats || []).filter((k) => FORMATS.some((f) => f.key === k));
  if (!formats.length) throw new TrialError(tx('Choose at least one kind of file.'));
  const now = o.now || new Date(), zone = t.record.zone, enc = new TextEncoder(), notes = [];
  const { plots, summary, collapsed } = exportPlots(t, o.inset || {});
  if (!plots.length) throw new TrialError(tx('The trial has no plots to export.'));
  if (collapsed) notes.push(tx`${collapsed} plot${collapsed === 1 ? '' : 's'} left out: the inset leaves nothing of ${collapsed === 1 ? 'it' : 'them'}.`);
  const items = plots.map((f) => ({ kind: 'plot', coords: f.coords, properties: plotProperties(f, trial.id, trial.name) }));
  const frame = o.frame ? [{ kind: 'plot', coords: frameOf(t), properties: { id: `${trial.id}:frame`, trial: trial.name, method: METHOD, category: 'frame', label: trial.name } }] : [];
  const lines = o.lines ? t.lines.map((f, i) => ({ kind: 'line', coords: f.coords, properties: { id: `${trial.id}:line${i + 1}`, trial: trial.name, line_type: t.lineTypes[i], line_number: i + 1 } })) : [];
  const stem = `${safeFileName(trial.name)}_${timeStamp(now)}`, files = [];
  const add = (name, data) => files.push({ name, bytes: typeof data === 'string' ? enc.encode(data) : data });
  for (const key of formats) {
    if (key === 'geojson_utm' || key === 'geojson_lonlat') {
      const utm = key === 'geojson_utm', tail = utm ? `utm${epsgInfo(zone)?.zone || ''}` : 'lonlat';
      add(`${stem}_plots_${tail}.geojson`, geojson(trial.name, items, zone, utm));
      if (frame.length) add(`${stem}_frame_${tail}.geojson`, geojson(`${trial.name} frame`, frame, zone, utm));
      if (lines.length) add(`${stem}_lines_${tail}.geojson`, geojson(`${trial.name} lines`, lines, zone, utm));
    } else if (key === 'mgis2x') {
      add(`${stem}.trial.json`, trialFile(t, trial, o.design, now));
    } else if (key === 'kml') {
      const docs = kml(trial.name, [...frame, ...items], zone, o.colour);
      docs.forEach((d, i) => add(`${stem}${docs.length > 1 ? `_part${i + 1}` : ''}.kml`, d.text));
      if (docs.length > 1) notes.push(tx`The KML is in ${docs.length} files to stay under the My Maps limits.`);
      if (lines.length) notes.push(tx('Guidance lines are not written to KML.'));
    } else {
      for (const [what, list] of [['plots', items], ['frame', frame], ['lines', lines]]) {
        if (!list.length) continue;
        const s = shapefile(list, zone, now);
        for (const ext of ['shp', 'shx', 'dbf', 'prj', 'cpg']) add(`${stem}_${what}.${ext}`, s[ext]);
      }
    }
  }
  return { files, summary, notes };
}

/** One download: the file itself when there is one, a zip when there are several. {name, bytes, type} */
export function packExport(files, trialName, now = new Date()) {
  if (files.length === 1) return { name: files[0].name, bytes: files[0].bytes, type: 'application/octet-stream' };
  return { name: `${safeFileName(trialName)}_${timeStamp(now)}.zip`, bytes: makeZip(files, now), type: 'application/zip' };
}
