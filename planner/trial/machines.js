// A placed trial as the files field machines read, laid out the way MiniGIS writes them. Pure.
//
// - WINTERSTEIGER: one zip, WINTERSTEIGER_dd_MM_yyyy.zip, holding one shapefile of all plots in
//   longitude and latitude (WGS 84) with the columns ROW, COL, NAME and the plot data columns.
// - Trimble displays (AgGPS folder): AgGPS/Data/<client>/<farm>/<field>/ with an empty .pos file
//   named after the middle of the field, an empty folder named after the work to be done, and the
//   shapefiles AreaFeature (plots), LineFeature (guidance lines), and when asked Boundary, Swaths
//   and PointFeature, all in longitude and latitude; plus an empty AgGPS/Prescriptions folder.
//
// The layouts follow what MiniGIS V2 writes. They have not been tried on a machine from here.

import { tx } from '../../mgis2x/i18n.js';
import { epsgInfo, utmToLonLat } from '../../mgis2x/utm.js';
import { safeFileName } from '../../mgis2x/exporter.js';
import { TrialError } from './design.js';
import { PRJ_WGS84, dbfNames, writeShapefile } from './export.js';
import { frameOf } from './record.js';

/** The codes MiniGIS gives features for a Trimble display (its default settings). */
export const TRIMBLE_IDS = { lineParcel: 1100, areaParcel: 2100, areaParcelSecondary: 2110, point: 3100 };
const TEXT = (name) => ({ name, type: 'C', width: 100 }), INT = (name) => ({ name, type: 'N', width: 10 }), NUM = (name) => ({ name, type: 'F', width: 100, decimals: 20 });
const pad = (n) => String(n).padStart(2, '0');
const dateOf = (d) => `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`, timeOf = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const noDots = (s) => String(s ?? '').replace(/\./g, '');          // a Trimble display does not take a full stop in a name
const BUILT_IN = ['||', 'ROW', 'COL', 'DATE', 'TIME', 'ID', 'NAME', 'AREA', 'NUMBER', 'BLOCK'];

function lonLatOf(zone) {
  const info = epsgInfo(zone);
  if (info?.kind !== 'utm') throw new TrialError(tx('The trial is not in a UTM zone, so it cannot be written for a machine.'));
  return (coords) => coords.map(([x, y]) => utmToLonLat(x, y, info.zone, info.south));
}
const live = (t) => t.plots.filter((f) => !f.removed);
const closed = (c) => [...c, c[0]];
const nameOf = (f) => (f.label && f.label !== String(f.attrs.NUMBER) ? f.label : `Parcel ${f.attrs.NUMBER}`);

/** Letters a machine's folder names may not hold, written out: ä ae, ø oe, å aa ... */
export function plainName(s, fallback) {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', Ä: 'Ae', Ö: 'Oe', Ü: 'Ue', ß: 'ss', æ: 'ae', ø: 'oe', å: 'aa', Æ: 'Ae', Ø: 'Oe', Å: 'Aa' };
  const out = safeFileName(String(s ?? '').replace(/[äöüÄÖÜßæøåÆØÅ]/g, (ch) => map[ch]).trim()).replace(/\.+$/, '');
  return out && out !== 'unnamed' ? out : fallback;
}

// ---- WINTERSTEIGER ----------------------------------------------------------------------------------------

/**
 * The plots of one or more placed trials as the zip a WINTERSTEIGER plot seeder reads.
 * @param {{t: object, name: string}[]} trials placed trials (record.js trialFromRecord, with their data)
 * @returns {{zipName: string, files: {name: string, bytes: Uint8Array}[], plots: number}} the files go inside the zip
 */
export function wintersteigerFiles(trials, now = new Date()) {
  const stem = `WINTERSTEIGER_${pad(now.getDate())}_${pad(now.getMonth() + 1)}_${now.getFullYear()}`;
  const extra = [...new Set(trials.flatMap(({ t }) => live(t).flatMap((f) => Object.keys(f.attrs).filter((k) => !BUILT_IN.includes(k)))))];
  const names = dbfNames(['ROW', 'COL', 'NAME', ...extra]).slice(3), shapes = [], rows = [];
  for (const { t } of trials) {
    const ll = lonLatOf(t.record.zone);
    for (const f of live(t)) { shapes.push(ll(closed(f.coords))); rows.push([f.attrs.ROW, f.attrs.COL, nameOf(f), ...extra.map((k) => f.attrs[k] ?? '')]); }
  }
  if (!shapes.length) throw new TrialError(tx('There are no plots to write.'));
  const s = writeShapefile('polygon', shapes, [INT('ROW'), INT('COL'), TEXT('NAME'), ...names.map(TEXT)], rows, now), enc = new TextEncoder();
  return { zipName: `${stem}.zip`, plots: shapes.length, files: [{ name: `${stem}.shp`, bytes: s.shp }, { name: `${stem}.shx`, bytes: s.shx }, { name: `${stem}.dbf`, bytes: s.dbf }, { name: `${stem}.prj`, bytes: enc.encode(PRJ_WGS84) }] };
}

// ---- Trimble AgGPS ----------------------------------------------------------------------------------------

/**
 * For a TMX-2050 display, as MiniGIS does: the plots of one machine pass become one area as wide as
 * the machine, and every section of the pass is drawn as a line around it.
 * @returns {{areas: {coords, plot}[], sections: number[][][]}|null} null when the design has no machine
 */
export function machinePasses(t) {
  const m = t.pattern.use_machine_pattern ? t.pattern.machine_pattern : null;
  if (!m || !(m.working_width > 0) || !(m.section_count > 0)) return null;
  const n = m.section_count, w = (m.working_width / n) * (t.scale || 1), plots = live(t), areas = [], sections = [];
  const move = ([x, y], [ux, uy], d) => [x + ux * d, y + uy * d];
  for (let i = 0; i < plots.length;) {
    const f = plots[i], pass = Math.floor((f.attrs.COL - 1) / n), group = [f];
    while (i + group.length < plots.length && plots[i + group.length].attrs.ROW === f.attrs.ROW && Math.floor((plots[i + group.length].attrs.COL - 1) / n) === pass) group.push(plots[i + group.length]);
    const [tl, tr, br, bl] = f.coords, len = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]), u = [(tr[0] - tl[0]) / len, (tr[1] - tl[1]) / len];
    const before = (f.attrs.COL - 1) % n, after = n - 1 - before;
    const c = [move(tl, u, -w * before), move(tr, u, w * after), move(br, u, w * after), move(bl, u, -w * before)];
    areas.push({ coords: c, plot: f });
    for (let k = 0; k < n; k++) {
      const p0 = move(c[0], u, w * k), p1 = move(c[0], u, w * (k + 1)), p2 = move(c[3], u, w * (k + 1)), p3 = move(c[3], u, w * k), ring = [p0, p1, p2, p3, p0];
      const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.01;
      if (group.every((g) => far(g.coords[0], p0) && far(g.coords[1], p1) && far(g.coords[2], p2) && far(g.coords[3], p3))) ring.push(p2);       // a section without a plot gets a stroke across
      sections.push(ring);
    }
    i += group.length;
  }
  return { areas, sections };
}

const polygonArea = (c) => Math.abs(c.reduce((a, p, i) => { const q = c[(i + 1) % c.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
const perimeter = (c) => c.reduce((a, p, i) => { const q = c[(i + 1) % c.length]; return a + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);

/**
 * The AgGPS folder of one placed trial, as files with their paths (a path ending in "/" is an empty folder).
 * @param {{name: string}} trial
 * @param {{client?: string, farm?: string, field?: string, practice?: string, tmx?: boolean, outlines?: boolean,
 *          swaths?: boolean, firstPoint?: boolean, boundary?: boolean, boundaries?: {name: string, coords: number[][]}[]}} o
 *        tmx: for a TMX-2050 (machine passes; needs a machine in the design); outlines: plot outlines as
 *        line features; swaths: also Swaths.shp; firstPoint: a point in the first plot; boundary: the
 *        trial's frame as Boundary.shp
 * @returns {{files: {name: string, bytes: Uint8Array}[], folder: string, notes: string[]}}
 */
export function aggpsFiles(t, trial, o = {}, now = new Date()) {
  const ll = lonLatOf(t.record.zone), date = dateOf(now), time = timeOf(now), notes = [];
  const folder = `AgGPS/Data/${plainName(o.client, 'Client')}/${plainName(o.farm, 'Farm')}/${plainName(o.field || trial.name, 'Field')}`;
  const files = [], add = (name, s) => { for (const ext of ['shp', 'shx', 'dbf']) files.push({ name: `${folder}/${name}.${ext}`, bytes: s[ext] }); };
  let plots = live(t).map((f) => ({ coords: f.coords, plot: f })), extraLines = [], extraName = '';
  if (!plots.length) throw new TrialError(tx('There are no plots to write.'));
  if (o.tmx) {
    const passes = machinePasses(t);
    if (!passes) throw new TrialError(tx('The TMX-2050 layout needs a machine in the design: its working width and sections.'));
    plots = passes.areas; extraLines = passes.sections; extraName = 'Parcel_TMX';
  } else if (o.outlines) { extraLines = plots.map((p) => closed(p.coords)); extraName = 'Parcel'; }

  const frame = t.frame || frameOf(t), box = ll(o.boundary ? frame : plots.flatMap((p) => p.coords));
  const lons = box.map((c) => c[0]), lats = box.map((c) => c[1]);
  files.push({ name: `${folder}/${((Math.min(...lons) + Math.max(...lons)) / 2).toFixed(5)}E${((Math.min(...lats) + Math.max(...lats)) / 2).toFixed(5)}N.pos`, bytes: new Uint8Array(0) });
  files.push({ name: `${folder}/${plainName(o.practice, 'Sowing')}/`, bytes: new Uint8Array(0) });

  const areaFields = (first) => [TEXT('DATE'), TEXT('TIME'), ...(first ? [TEXT('VERSION')] : []), INT('ID'), TEXT('NAME'), NUM('AREA'), ...(first ? [] : [TEXT('VERSION')]), NUM('PERIMETER'), INT('SWATHSIN'), NUM('DIST1'), NUM('DIST2')];
  if (o.boundaries?.length) {
    // the boundaries of whole fields (any number), given in the trial's zone
    add('Boundary', writeShapefile('polygon', o.boundaries.map((b) => ll(closed(b.coords))), areaFields(true), o.boundaries.map((b) => [date, time, '', 0, noDots(b.name), Math.round(polygonArea(b.coords) / 100) / 100, perimeter(b.coords), 0, 0, 0]), now));
  } else if (o.boundary) {
    add('Boundary', writeShapefile('polygon', [ll(closed(frame))], areaFields(true), [[date, time, '', 0, noDots(trial.name), Math.round(polygonArea(frame) / 100) / 100, perimeter(frame), 0, 0, 0]], now));
  }
  // plots: in a spray trial every plot has the same code; otherwise every second column has the second code, so neighbours differ
  add('AreaFeature', writeShapefile('polygon', plots.map((p) => ll(closed(p.coords))), areaFields(false), plots.map(({ plot: f }) =>
    [o.tmx ? f.attrs.DATE : date, o.tmx ? f.attrs.TIME : time, o.tmx || t.spray ? f.attrs.ID : (f.attrs.COL % 2 ? TRIMBLE_IDS.areaParcel : TRIMBLE_IDS.areaParcelSecondary), noDots(f.label && f.label !== String(f.attrs.NUMBER) ? f.label : ''), f.attrs.AREA, '', 0, 0, 0, 0]), now));

  const lineFields = [TEXT('DATE'), TEXT('TIME'), INT('ID'), TEXT('NAME'), NUM('LENGTH'), TEXT('VERSION'), NUM('DIST1'), NUM('DIST2')];
  const lineRows = t.lines.map((f, i) => [date, time, f.attrs.ID, noDots(f.attrs.NAME || `Line ${i + 1}`), Math.round(perimeterOpen(f.coords) * 100) / 100, '', 0, 0]);
  if (t.lines.length || extraLines.length) {
    add('LineFeature', writeShapefile('line', [...t.lines.map((f) => ll(f.coords)), ...extraLines.map(ll)], lineFields,
      [...lineRows, ...extraLines.map(() => [date, time, TRIMBLE_IDS.lineParcel, extraName, 0, '', 0, 0])], now));
  } else notes.push(tx('The design has no guidance lines, so no LineFeature file was written.'));
  if (o.swaths && t.lines.length) add('Swaths', writeShapefile('line', t.lines.map((f) => ll(f.coords)), lineFields, lineRows.map((r, i) => [r[0], r[1], t.lines[i].coords.length > 2 ? 1 : 0, ...r.slice(3)]), now));
  if (o.firstPoint) {
    const c = plots[0].plot.coords, mid = ll([[(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2]])[0];
    add('PointFeature', writeShapefile('point', [[mid]], [TEXT('DATE'), TEXT('TIME'), TEXT('VERSION'), INT('ID'), TEXT('NAME'), NUM('LATITUDE'), NUM('LONGITUDE'), NUM('HEIGHT'), INT('VISIBLE')],
      [[date, time, '', TRIMBLE_IDS.point, 'First parcel', mid[1], mid[0], 0, 1]], now));
  }
  files.push({ name: 'AgGPS/Prescriptions/', bytes: new Uint8Array(0) });
  return { files, folder, notes };
}

function perimeterOpen(c) { let s = 0; for (let i = 0; i + 1 < c.length; i++) s += Math.hypot(c[i + 1][0] - c[i][0], c[i + 1][1] - c[i][1]); return s; }
