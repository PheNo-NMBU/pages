// Build export files from selected layers. Pure: returns file contents, writes nothing.

import { tx } from './i18n.js';
import { kmlChunk, kmlPlacemark, kmlStyle } from './kml.js';
import { fieldOutline } from './outline.js';
import { toLonLat } from './utm.js';

export const EXPORT_MODES = [
  { key: 'plots', label: tx('Plots'), help: tx('One KML per field with every plot. Each file becomes one My Maps layer.') },
  { key: 'outlines', label: tx('Field outlines'), help: tx('One KML with one polygon per field, named after its layer.') },
  { key: 'geojson', label: 'GeoJSON', help: tx('One GeoJSON file per layer (WGS 84), any layer type.') },
];
export const MY_MAPS_LAYER_LIMIT = 10;
const PLOT_COLOUR = '#1565C0', OUTLINE_COLOUR = '#E65100';

const pad2 = (n) => String(n).padStart(2, '0');
/** '20261214_0931' */
export function timeStamp(d) {
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_${pad2(d.getHours())}${pad2(d.getMinutes())}`;
}

/** Safe for file names on Windows; spaces kept. */
export const safeFileName = (s) => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'unnamed';

function uniqueName(stem, ext, used) {
  let name = stem + ext, n = 2;
  while (used.has(name.toLowerCase())) name = `${stem}_${n++}${ext}`;
  used.add(name.toLowerCase());
  return name;
}

/** Columns found in the selected polygon layers, most common first (for "name plots by"). */
export function nameColumns(layers) {
  const counts = new Map();
  for (const l of layers) if (l.type === 'polygon') for (const c of l.columns) counts.set(c.name, (counts.get(c.name) || 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([name]) => name);
}

function plotName(f, i, layer, nameFrom) {
  if (nameFrom === 'label' && f.label) return f.label;
  if (nameFrom.startsWith('attr:')) {
    const v = f.attrs[nameFrom.slice(5)];
    if (v !== null && v !== undefined && v !== '') return String(v);
  }
  return `${layer.name} ${i}`;
}

/** What will happen, in one or two sentences, before anything is written. */
export function exportPlan(layers, mode) {
  if (mode === 'geojson') {
    const n = layers.filter((l) => l.count && ['polygon', 'polyline', 'point'].includes(l.type)).length;
    const rest = layers.length - n;
    return tx`${n} GeoJSON file${n === 1 ? '' : 's'}, one per layer.` + (rest ? tx` ${rest} label or empty layer${rest === 1 ? '' : 's'} left out.` : '');
  }
  const polys = layers.filter((l) => l.type === 'polygon').length;
  const lines = layers.filter((l) => l.type === 'polyline').length;
  const other = layers.length - polys - lines;
  let s = mode === 'plots'
    ? tx`${polys} KML file${polys === 1 ? '' : 's'}, one per field, with every plot.`
    : tx`1 KML file with ${polys} field outline${polys === 1 ? '' : 's'}.`;
  if (lines) s += tx` ${lines} line layer${lines === 1 ? '' : 's'} left out: AB lines never go to KML.`;
  if (other) s += tx` ${other} point or other layer${other === 1 ? '' : 's'} left out.`;
  if (mode === 'plots' && polys > MY_MAPS_LAYER_LIMIT) s += tx` My Maps allows about ${MY_MAPS_LAYER_LIMIT} layers per map.`;
  return s;
}

/**
 * @param project result of readProject
 * @param layers selected layers, in export order
 * @param opts {mode, epsg, method, nameFrom, attrs, stamp, now}
 * @returns {{files: {name: string, text: string, features: number}[], done: string[], skipped: string[], warnings: string[]}}
 */
export function buildExport(project, layers, opts) {
  const { mode, epsg, method = 'corners', nameFrom = 'label', attrs = true, stamp = true, now = new Date() } = opts;
  const conv = toLonLat(epsg);
  if (!conv) throw new Error(tx('Choose the coordinate system of this project first.'));
  const tail = stamp ? `_${timeStamp(now)}` : '';
  const projectName = safeFileName(project.name || 'project');
  const used = new Set();
  const out = { files: [], done: [], skipped: [], warnings: [] };
  const ll = (ring) => ring.map(([x, y]) => conv(x, y));

  if (mode === 'geojson') {
    for (const l of layers) {
      if (!['polygon', 'polyline', 'point'].includes(l.type)) { out.skipped.push(tx`${l.name}: ${l.type} layer`); continue; }
      const feats = [];
      for (const f of project.features(l.index)) {
        const c = ll(f.coords);
        let geometry = null;
        if (l.type === 'polygon' && c.length >= 3) {
          if (c[0][0] !== c.at(-1)[0] || c[0][1] !== c.at(-1)[1]) c.push(c[0]);
          geometry = { type: 'Polygon', coordinates: [c] };
        } else if (l.type === 'polyline' && c.length >= 2) geometry = { type: 'LineString', coordinates: c };
        else if (l.type === 'point' && c.length) geometry = { type: 'Point', coordinates: c[0] };
        if (geometry) feats.push({ type: 'Feature', geometry, properties: { ...f.attrs, _label: f.label } });
      }
      if (!feats.length) { out.skipped.push(tx`${l.name}: nothing to draw`); continue; }
      const text = JSON.stringify({ type: 'FeatureCollection', name: l.name, features: feats });
      out.files.push({ name: uniqueName(`${projectName}_${safeFileName(l.name)}${tail}`, '.geojson', used), text, features: feats.length });
      out.done.push(tx`${l.name}: ${feats.length} objects`);
    }
    return out;
  }

  const polys = [];
  for (const l of layers) {
    if (l.type === 'polygon') polys.push(l);
    else out.skipped.push(`${l.name}: ${l.type === 'polyline' ? tx('line layer, AB lines never go to KML') : tx`${l.type} layer, only polygons go to My Maps`}`);
  }

  if (mode === 'plots') {
    const styles = [kmlStyle('plot', PLOT_COLOUR, 1.5, 0x40)];
    for (const l of polys) {
      const pms = [];
      let i = 0;
      for (const f of project.features(l.index)) {
        if (f.coords.length < 3) continue;
        i++;
        const data = attrs ? { ...f.attrs, layer: l.name, ...(l.group ? { field: l.group } : {}) } : null;
        pms.push(kmlPlacemark(plotName(f, i, l, nameFrom), ll(f.coords), 'plot', { description: f.label, data }));
      }
      if (!pms.length) { out.skipped.push(tx`${l.name}: no plots to draw`); continue; }
      const docs = kmlChunk(pms, l.name, styles);
      const stem = `${projectName}_${safeFileName(l.name)}${tail}`;
      docs.forEach((d, k) => out.files.push({
        name: uniqueName(stem + (docs.length > 1 ? `_part${k + 1}` : ''), '.kml', used), text: d.text, features: d.count,
      }));
      out.done.push(tx`${l.name}: ${pms.length} plots`);
      if (docs.length > 1) out.warnings.push(tx`${l.name}: split into ${docs.length} files to stay under the My Maps limits`);
    }
    if (out.files.length > MY_MAPS_LAYER_LIMIT) out.warnings.push(tx`${out.files.length} files: My Maps allows about ${MY_MAPS_LAYER_LIMIT} layers per map`);
    return out;
  }

  // outlines: computed in project coordinates, then converted
  const styles = [kmlStyle('outline', OUTLINE_COLOUR, 3, 0x30, 0.9)];
  const pms = [];
  for (const l of polys) {
    const o = fieldOutline(project.features(l.index), method);
    if (!o) { out.skipped.push(tx`${l.name}: no plots to draw`); continue; }
    const data = { plots: o.plots, area_ha: Math.round(o.area / 10000 * 10000) / 10000, method: o.method, project: project.name,
      ...(l.group ? { field: l.group } : {}), ...(o.ratio !== null ? { outline_to_plot_area: Math.round(o.ratio * 100) / 100 } : {}) };
    pms.push(kmlPlacemark(l.name, ll(o.ring), 'outline', { data }));
    out.done.push(tx`${l.name}: ${o.plots} plots, ${(o.area / 10000).toFixed(2)} ha`);
    if (o.warning) out.warnings.push(`${l.name}: ${o.warning}`);
  }
  if (pms.length) {
    const docs = kmlChunk(pms, `${project.name} field outlines`, styles);
    const stem = `${projectName}_field_outlines${tail}`;
    docs.forEach((d, k) => out.files.push({
      name: uniqueName(stem + (docs.length > 1 ? `_part${k + 1}` : ''), '.kml', used), text: d.text, features: d.count,
    }));
  }
  return out;
}
