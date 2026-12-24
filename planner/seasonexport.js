// One export for a season: the fields the user ticked, in the kinds of file they chose, with the
// field boundaries of those fields or of the whole season if wanted. Pure; the page (ui/export.js)
// shows `preview`, which holds exactly the shapes that go into the files.

import { counted, tx } from '../mgis2x/i18n.js';
import { safeFileName, timeStamp } from '../mgis2x/exporter.js';
import { fieldOutline, polygonArea } from '../mgis2x/outline.js';
import { TrialError } from './trial/design.js';
import { FORMATS, buildTrialExport, geojson, kml, shapefile } from './trial/export.js';
import { exportPlots, frameOf, trialFromRecord } from './trial/record.js';
import { aggpsFiles, wintersteigerFiles } from './trial/machines.js';

export const BOUNDARY_CHOICES = [
  { key: 'none', label: tx('No boundaries') },
  { key: 'selected', label: tx('Of the ticked fields') },
  { key: 'season', label: tx('Of every field of the season') },
];
export const FILE_KINDS = FORMATS;
const GENERIC = ['geojson_utm', 'geojson_lonlat', 'kml', 'shp'];
const same = (from, to) => (from === to ? (c) => c : null);

function builtTrial(field) {
  return trialFromRecord(field.trial.design, field.trial.record, { data: field.trial.data, overrides: field.trial.overrides });
}

/** The boundary of a field in its own zone: a trial's frame, or the outline of a stored field's plots. Null when it has no plots. */
export function fieldBoundary(field, shapes, built = null) {
  if (field.trial) return frameOf(built || builtTrial(field));
  const feats = field.layers.flatMap((l, n) => (l.kind === 'plots' ? shapes?.[n]?.features || [] : []));
  return fieldOutline(feats, 'corners')?.ring || null;
}

/**
 * @param ws workspace; shapesById {fieldId: [{features}]}; groupId the season
 * @param {{fields: string[], kinds?: string[], inset?: object, lines?: boolean, frame?: boolean,
 *          plots?: boolean (default true), points?: boolean,
 *          boundaries?: 'none'|'selected'|'season', onlyBoundaries?: boolean, machine?: null|object, convert?: Function, now?: Date}} o
 *        machine: {kind: 'wintersteiger'} or {kind: 'trimble', client, farm, practice, tmx, outlines, swaths, firstPoint}
 *        convert(from, to): a function [x, y] -> [x, y] between two EPSG codes, or null when it cannot
 * @returns {{files, notes: string[], summary: string, detail: string (plot sizes, when one trial is exported), zipName: string,
 *            preview: {zone, plots: number[][][], lines: number[][][], boundaries: {name, ring}[]}}}
 */
export function buildSeasonExport(ws, shapesById, groupId, o) {
  const g = ws.groups.find((x) => x.id === groupId);
  if (!g) throw new TrialError(tx('The season is not there any more.'));
  const now = o.now || new Date(), convert = o.convert || same, zone = ws.zone, notes = [], files = [];
  const kinds = (o.kinds || []).filter((k) => FORMATS.some((f) => f.key === k)), machine = o.machine || null;
  const picked = g.fields.filter((id) => (o.fields || []).includes(id) && ws.fields[id]);
  if (!picked.length) throw new TrialError(tx('Tick at least one field.'));
  if (!kinds.length && !machine) throw new TrialError(tx('Choose at least one kind of file.'));
  const many = picked.length > 1, enc = new TextEncoder();
  const preview = { zone, plots: [], lines: [], points: [], boundaries: [] };
  const wantPlots = o.plots !== false;
  const toView = (epsg) => { const f = convert(epsg, zone); if (!f) notes.push(tx`A field in EPSG ${epsg} cannot be shown in the preview.`); return f; };
  const built = {};
  let plotCount = 0, lineCount = 0, pointCount = 0, detail = '';

  const only = !!o.onlyBoundaries && !machine && o.boundaries && o.boundaries !== 'none';
  for (const id of only ? [] : picked) {
    const f = ws.fields[id], dir = many ? `${safeFileName(f.name)}/` : '', view = toView(f.epsg);
    if (f.trial) {
      const t = built[id] = builtTrial(f);
      const { plots, summary: sizes } = exportPlots(t, machine ? {} : (o.inset || {}));
      if (!many && !machine) detail = sizes;
      const showPlots = machine || wantPlots;
      if (showPlots) plotCount += plots.length;
      if (view && showPlots) preview.plots.push(...plots.map((p) => p.coords.map(view)));
      const withLines = machine ? machine.kind === 'trimble' : (o.lines || kinds.includes('mgis2x'));
      if (withLines) { lineCount += t.lines.length; if (view) preview.lines.push(...t.lines.map((l) => l.coords.map(view))); }
      if (!machine && o.frame && view) preview.boundaries.push({ name: `${f.name} (frame)`, ring: frameOf(t).map(view) });
      if (!machine) {
        const out = buildTrialExport(t, { id, name: f.name }, { formats: kinds, design: f.trial.design, inset: o.inset, frame: o.frame, lines: o.lines, colour: g.style?.color, now });
        // without plots, only what else was asked for is kept (KML holds plots only)
        files.push(...out.files.filter((x) => wantPlots || !(/_plots[_.]/.test(x.name) || x.name.endsWith('.kml'))).map((x) => ({ name: dir + x.name, bytes: x.bytes })));
        notes.push(...out.notes.map((n) => (many ? `${f.name}: ${n}` : n)));
      }
    } else {
      const layers = f.layers.map((l, n) => ({ l, feats: shapesById[id]?.[n]?.features || [] }));
      const item = (kind) => (x, i) => ({ kind, coords: x.coords, properties: { ...(x.attrs || {}), label: x.label || '', field: f.name, number: i + 1 } });
      const of = (kinds, min, kind) => layers.filter((x) => kinds.includes(x.l.kind)).flatMap((x) => x.feats.filter((p) => p.coords.length >= min).map(item(kind)));
      if (machine) {
        // a field that came from a file: its plots and lines go to the machine as they are
        const plots = of(['plots'], 3, 'plot'), lines = of(['lines', 'ab'], 2, 'line');
        if (!plots.length) { notes.push(tx`${f.name}: no plots, so nothing for a machine.`); continue; }
        const whole = (v) => (Number.isInteger(Number(v)) && String(v).trim() !== '' ? Number(v) : 0);
        built[id] = { stored: true, record: { zone: f.epsg }, spray: false, frame: fieldBoundary(f, shapesById[id]) || plots[0].coords, lineTypes: [],
          plots: plots.map((p, i) => ({ coords: p.coords, label: p.properties.label || String(i + 1), removed: false,
            attrs: { ...p.properties, ROW: whole(p.properties.ROW ?? p.properties.row), COL: whole(p.properties.COL ?? p.properties.col ?? p.properties.column), NUMBER: i + 1, NAME: p.properties.label || '', AREA: Math.round(polygonArea(p.coords) * 100) / 100, ID: p.properties.ID ?? 2100 } })),
          lines: lines.map((l, i) => ({ coords: l.coords, attrs: { ID: whole(l.properties.ID) || 1100, NAME: l.properties.label || l.properties.NAME || `Line ${i + 1}` } })) };
        if (machine.kind === 'wintersteiger' && !plots.some((p) => whole(p.properties.ROW ?? p.properties.row))) notes.push(tx`${f.name}: its table has no ROW and COL, so they are written as 0.`);
        plotCount += plots.length;
        if (machine.kind === 'trimble') lineCount += lines.length;
        if (view) { preview.plots.push(...plots.map((p) => p.coords.map(view))); if (machine.kind === 'trimble') preview.lines.push(...lines.map((p) => p.coords.map(view))); }
        continue;
      }
      const plots = wantPlots ? of(['plots'], 3, 'plot') : [], lines = o.lines ? of(['lines', 'ab'], 2, 'line') : [], points = o.points ? of(['points'], 1, 'point') : [];
      if (!plots.length && !lines.length && !points.length) { notes.push(tx`${f.name}: nothing to export with these choices.`); continue; }
      plotCount += plots.length; lineCount += lines.length; pointCount += points.length;
      if (view) { preview.plots.push(...plots.map((p) => p.coords.map(view))); preview.lines.push(...lines.map((p) => p.coords.map(view))); preview.points.push(...points.map((p) => view(p.coords[0]))); }
      const stem = `${safeFileName(f.name)}_${timeStamp(now)}`;
      for (const key of kinds) {
        if (key === 'mgis2x') { notes.push(tx`${f.name}: the trial file is only for trials made here.`); continue; }
        if (key === 'kml') { kml(f.name, [...plots, ...lines, ...points], f.epsg, g.style?.color, true).forEach((d, i, all) => files.push({ name: `${dir}${stem}${all.length > 1 ? `_part${i + 1}` : ''}.kml`, bytes: enc.encode(d.text) })); continue; }
        for (const [what, list] of [['plots', plots], ['lines', lines], ['points', points]]) {
          if (!list.length) continue;
          if (key === 'shp') { const s = shapefile(list, f.epsg, now); for (const ext of ['shp', 'shx', 'dbf', 'prj', 'cpg']) files.push({ name: `${dir}${stem}_${what}.${ext}`, bytes: s[ext] }); }
          else files.push({ name: `${dir}${stem}_${what}_${key === 'geojson_utm' ? 'utm' : 'lonlat'}.geojson`, bytes: enc.encode(geojson(f.name, list, f.epsg, key === 'geojson_utm')) });
        }
      }
    }
  }

  if (only) for (const id of picked) if (ws.fields[id].trial) built[id] = builtTrial(ws.fields[id]);
  // boundaries: one polygon per field, in the workspace's zone
  const want = o.boundaries === 'season' ? g.fields : o.boundaries === 'selected' ? picked : [];
  const bounds = [];
  for (const id of want) {
    const f = ws.fields[id];
    if (!f) continue;
    let ring = null;
    try { ring = fieldBoundary(f, shapesById[id], built[id]); } catch { ring = null; }
    const tf = ring && convert(f.epsg, zone);
    if (!ring || !tf) { notes.push(tx`${f.name}: no boundary (it has no plots${ring ? tx(' in a zone that can be converted') : ''}).`); continue; }
    bounds.push({ name: f.name, ring: ring.map(tf) });
  }
  preview.boundaries.push(...bounds);
  const boundaryItems = bounds.map((b) => ({ kind: 'plot', coords: b.ring, properties: { name: b.name, label: b.name, season: g.name, category: 'boundary', area_m2: Math.round(polygonArea(b.ring)) } }));

  if (machine) {
    const trials = picked.filter((id) => built[id]).map((id) => ({ id, t: built[id], name: ws.fields[id].name }));
    if (!trials.length) throw new TrialError(tx('Files for a machine need at least one field with plots.'));
    if (machine.tmx && trials.some((x) => x.t.stored)) throw new TrialError(tx('The TMX-2050 layout is only for trials made here: it needs the design and its machine.'));
    if (machine.kind === 'wintersteiger') {
      const out = wintersteigerFiles(trials, now);
      files.push(...out.files);
      if (bounds.length) notes.push(tx('The WINTERSTEIGER file has no place for boundaries; they are left out.'));
      preview.boundaries = [];
      return done(out.zipName);
    }
    for (const x of trials) {
      const tf = convert(zone, x.t.record.zone);
      const out = aggpsFiles(x.t, { name: x.name }, { ...machine, field: trials.length > 1 ? x.name : (machine.field || x.name), boundary: false,
        boundaries: tf ? bounds.map((b) => ({ name: b.name, coords: b.ring.map(tf) })) : [] }, now);
      files.push(...out.files);
      notes.push(...out.notes.map((n) => (trials.length > 1 ? `${x.name}: ${n}` : n)));
    }
    return done(`AgGPS_${safeFileName(many ? g.name : ws.fields[picked[0]].name)}_${timeStamp(now)}.zip`);
  }
  if (boundaryItems.length) {
    const stem = `${safeFileName(g.name)}_boundaries_${timeStamp(now)}`;
    for (const key of kinds.filter((k) => GENERIC.includes(k))) {
      if (key === 'kml') kml(`${g.name} boundaries`, boundaryItems, zone, g.style?.color).forEach((d, i, all) => files.push({ name: `${stem}${all.length > 1 ? `_part${i + 1}` : ''}.kml`, bytes: enc.encode(d.text) }));
      else if (key === 'shp') { const s = shapefile(boundaryItems, zone, now); for (const ext of ['shp', 'shx', 'dbf', 'prj', 'cpg']) files.push({ name: `${stem}.${ext}`, bytes: s[ext] }); }
      else files.push({ name: `${stem}_${key === 'geojson_utm' ? 'utm' : 'lonlat'}.geojson`, bytes: enc.encode(geojson(`${g.name} boundaries`, boundaryItems, zone, key === 'geojson_utm')) });
    }
    if (!kinds.some((k) => GENERIC.includes(k))) notes.push(tx('Boundaries are written as GeoJSON, KML or Shapefile; choose one of those to get them.'));
  }
  if (!files.length) throw new TrialError(tx('There is nothing to export with these choices.'));
  return done(`${safeFileName(many ? g.name : ws.fields[picked[0]].name)}_${timeStamp(now)}.zip`);

  function done(zipName) {
    const n = (k, one) => (one === 'boundary' ? tx`${k} boundar${k === 1 ? 'y' : 'ies'}` : counted(k, one));
    const summary = [n(picked.length, 'field'), n(plotCount, 'plot'), ...(lineCount ? [n(lineCount, 'line')] : []), ...(pointCount ? [n(pointCount, 'point')] : []), ...(preview.boundaries.length ? [n(preview.boundaries.length, 'boundary')] : [])].join(', ');
    return { files, notes, summary, detail, zipName, preview };
  }
}
