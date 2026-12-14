// Read layer files into plain features: {coords: [[x, y], ...], label, attrs}.
// Layers are split by shape type. Files are only read, never changed.

export class ImportError extends Error {}

const LABEL_KEYS = ['name', 'Name', 'NAME', 'id', 'ID', 'plot_id', 'PLOT', 'label', '_label'];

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
  try { d = JSON.parse(text); } catch { throw new ImportError('This file is not valid GeoJSON.'); }
  let feats;
  if (d?.type === 'FeatureCollection' && Array.isArray(d.features)) feats = d.features;
  else if (d?.type === 'Feature') feats = [d];
  else if (d?.type && d.coordinates) feats = [{ type: 'Feature', geometry: d, properties: {} }];
  else throw new ImportError('This file is not GeoJSON with features.');
  const epsg = d.crs ? crsCode(d.crs) : 4326;
  if (d.crs && !epsg) throw new ImportError('This GeoJSON names a coordinate system that could not be read.');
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
  const suffix = { plots: '', lines: ' (lines)', points: ' (points)' };
  const kinds = Object.keys(by).filter((k) => by[k].length);
  const layers = kinds.map((kind) => ({ name: name + (kinds.length > 1 ? suffix[kind] : ''), kind, columns: cols, features: by[kind] }));
  if (!layers.length) throw new ImportError('No shapes found in this file.');
  return { epsg, layers, skipped };
}

/**
 * KML as written by Google My Maps, Google Earth and this project's exports. Longitude / latitude.
 * @param {Document} doc parsed XML (DOMParser in the browser)
 */
export function parseKML(doc, name = 'layer') {
  if (!doc || doc.getElementsByTagName('parsererror').length || !doc.getElementsByTagName('kml').length) throw new ImportError('This file is not valid KML.');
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
  const suffix = { plots: '', lines: ' (lines)', points: ' (points)' };
  const kinds = Object.keys(by).filter((k) => by[k].length);
  const layers = kinds.map((kind) => ({ name: name + (kinds.length > 1 ? suffix[kind] : ''), kind, columns: cols, features: by[kind] }));
  if (!layers.length) throw new ImportError('No shapes found in this file.');
  return { epsg: 4326, layers, skipped: 0 };
}
