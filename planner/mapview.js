// The map: background, the user's images, season layers. Draws what the workspace says;
// holds no state of its own beyond the map objects. Needs the global `ol`.

import { ensureProjection, projCode, transformer } from './crs.js';
import { effectiveStyle, labelText, layerVisible, switchFor } from './model.js';

const CLEAR_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const KIND_ORDER = { plots: 0, lines: 1, ab: 1, points: 2, labels: 3 };
const LABEL_MIN_PX = 40;     // labels show once a plot's longer side is this many pixels
const START = { lon: 10.77, lat: 59.66, resolution: 150 };

/**
 * @param {HTMLElement} target
 * @param {{onTap: (hit: {fieldId: string, layer: number, index: number}|null) => void}} cb
 */
export function createMapView(target, cb = {}) {
  let zone = null, ws = null, labelHalo = '#ffffff';
  const background = new ol.layer.Tile({ zIndex: 0, visible: false });
  const map = new ol.Map({
    target, layers: [background],
    controls: [new ol.control.Attribution({ collapsible: false }), new ol.control.ScaleLine(), new ol.control.Zoom()],
    view: new ol.View({ center: [0, 0], zoom: 2 }),
  });
  const imageLayers = new Map();    // image id -> layer
  const vectorLayers = new Map();   // `${fieldId}:${n}` -> {layer, fieldId, n, kind, labelRes}
  const styleCache = new Map();

  // a tap picks a point first, then the plot under the finger, and a line only when nothing else is there
  const TAP_RANK = { points: 0, labels: 1, plots: 2, lines: 3, ab: 3 };
  map.on('singleclick', (e) => {
    let hit = null, rank = 9;
    map.forEachFeatureAtPixel(e.pixel, (f, layer) => {
      const ref = layer?.get('ref');
      if (!ref) return false;
      const r = TAP_RANK[vectorLayers.get(`${ref.fieldId}:${ref.n}`)?.kind] ?? 8;
      if (r < rank) { rank = r; hit = { fieldId: ref.fieldId, layer: ref.n, index: f.get('i') }; }
      return false;
    }, { hitTolerance: 6 });
    cb.onTap?.(hit);
  });

  function setZone(epsg) {
    if (epsg === zone || !ensureProjection(epsg)) return;
    const old = map.getView(), oldZone = zone;
    zone = epsg;
    let center, resolution = START.resolution;
    if (oldZone) {
      center = ol.proj.transform(old.getCenter(), projCode(oldZone), projCode(epsg));
      resolution = old.getResolution();
    } else center = ol.proj.transform([START.lon, START.lat], 'EPSG:4326', projCode(epsg));
    map.setView(new ol.View({ projection: projCode(epsg), center, resolution, minResolution: 0.002, maxResolution: 4000, constrainResolution: false }));
    for (const v of vectorLayers.values()) map.removeLayer(v.layer);   // shapes are rebuilt in the new zone
    vectorLayers.clear();
  }

  /** @param {{url: string, maxZoom?: number, attribution?: string}|null} cfg */
  function setBackground(cfg) {
    if (!cfg) { background.setVisible(false); background.setSource(null); return; }
    background.setSource(new ol.source.XYZ({ url: cfg.url, maxZoom: cfg.maxZoom || 18, attributions: cfg.attribution || '', crossOrigin: 'anonymous', transition: 0 }));
    background.setVisible(true);
  }

  function makeImageLayer(rec, tiles) {
    const meta = tiles.meta, n = meta.levels.length, g = rec.geo;
    const resolutions = meta.levels.map((_, z) => g.resX * 2 ** (n - 1 - z));
    const extent = [g.originX, g.originY - meta.height * g.resY, g.originX + meta.width * g.resX, g.originY];
    const source = new ol.source.TileImage({
      projection: ensureProjection(g.epsg), transition: 0,
      tileGrid: new ol.tilegrid.TileGrid({ origin: [g.originX, g.originY], resolutions, tileSize: meta.tile, extent }),
      tileUrlFunction: (c) => (c ? `${c[0]}/${c[1]}/${c[2]}` : undefined),
      tileLoadFunction: (tile, src) => {
        const [z, x, y] = src.split('/').map(Number);
        const blob = tiles.tile(n - 1 - z, x, y), img = tile.getImage();
        if (!blob) { img.src = CLEAR_PIXEL; return; }
        const url = URL.createObjectURL(blob);
        const free = () => URL.revokeObjectURL(url);
        img.addEventListener('load', free, { once: true });
        img.addEventListener('error', free, { once: true });
        img.src = url;
      },
    });
    const layer = new ol.layer.Tile({ source, extent: null });
    layer.set('extentNative', extent);
    layer.set('epsg', g.epsg);
    return layer;
  }

  /**
   * @param {object[]} images catalogue records, drawn in list order (first on top)
   * @param {Map<string, object>} tilesById opened converted copies (images without one are not drawn)
   */
  function syncImages(images, tilesById) {
    const keep = new Set();
    images.forEach((rec, i) => {
      const tiles = tilesById.get(rec.id);
      if (!tiles || !rec.geo || !ensureProjection(rec.geo.epsg)) return;
      keep.add(rec.id);
      let layer = imageLayers.get(rec.id);
      if (!layer || layer.get('epsg') !== rec.geo.epsg) {
        if (layer) map.removeLayer(layer);
        layer = makeImageLayer(rec, tiles);
        imageLayers.set(rec.id, layer);
        map.addLayer(layer);
      }
      layer.setVisible(rec.visible !== false);
      layer.setOpacity((rec.opacity ?? 100) / 100);
      layer.setZIndex(100 + images.length - i);
    });
    for (const [id, layer] of imageLayers) if (!keep.has(id)) { map.removeLayer(layer); imageLayers.delete(id); }
  }

  function styleFor(group, kind, version) {
    const key = `${group.id}:${kind}:${version}`;
    let s = styleCache.get(key);
    if (s) return s;
    if (styleCache.size > 400) styleCache.clear();
    const e = effectiveStyle(group, kind);
    if (kind === 'points') {
      const fill = new ol.style.Fill({ color: e.fill }), stroke = new ol.style.Stroke({ color: labelHalo, width: 1.5 });
      const r = e.size / 2;
      const image = e.shape === 'square' ? new ol.style.RegularShape({ points: 4, radius: r * 1.3, angle: Math.PI / 4, fill, stroke })
        : e.shape === 'triangle' ? new ol.style.RegularShape({ points: 3, radius: r * 1.4, fill, stroke })
          : new ol.style.Circle({ radius: r, fill, stroke });
      s = new ol.style.Style({ image });
    } else if (kind === 'labels') s = null;
    else {
      s = new ol.style.Style({
        stroke: new ol.style.Stroke({ color: e.stroke, width: e.width, lineDash: e.dash || undefined }),
        fill: e.fill ? new ol.style.Fill({ color: e.fill }) : undefined,
      });
    }
    styleCache.set(key, s);
    return s;
  }

  const textCache = new Map();
  function textStyle(group, text) {
    const key = `${group.style.label.size}:${labelHalo}:${text}`;
    let s = textCache.get(key);
    if (s) return s;
    if (textCache.size > 20000) textCache.clear();
    s = new ol.style.Style({ zIndex: 1, text: new ol.style.Text({
      text, font: `600 ${group.style.label.size}px system-ui, sans-serif`, overflow: true,
      fill: new ol.style.Fill({ color: labelHalo === '#ffffff' ? '#111820' : '#eef2f6' }),
      stroke: new ol.style.Stroke({ color: labelHalo, width: 3 }),
    }) });
    textCache.set(key, s);
    return s;
  }

  /**
   * @param workspace current workspace
   * @param {Record<string, {features: object[]}[]>} shapes shapes per field id
   * @param {number} version changes whenever a style changes (clears cached styles)
   */
  function syncVectors(workspace, shapes, version) {
    ws = workspace;
    const keep = new Set();
    const groups = ws.groups;
    groups.forEach((group, gi) => {
      for (const fieldId of group.fields) {
        const field = ws.fields[fieldId], fs = shapes[fieldId];
        if (!field || !fs) continue;
        field.layers.forEach((l, n) => {
          const key = `${fieldId}:${n}`;
          keep.add(key);
          let v = vectorLayers.get(key);
          if (!v) {
            const tf = transformer(field.epsg, zone);
            if (!tf) return;
            const feats = [];
            let side = 0, counted = 0;
            fs[n].features.forEach((f, i) => {
              const c = f.coords.map((p) => tf(p.slice()));
              let geom;
              if (l.kind === 'plots') {
                geom = new ol.geom.Polygon([[...c, c[0]]]);
                if (counted < 50) { const ex = geom.getExtent(); side += Math.max(ex[2] - ex[0], ex[3] - ex[1]); counted++; }
              } else if (l.kind === 'lines' || l.kind === 'ab') geom = new ol.geom.LineString(c);
              else geom = new ol.geom.Point(c[0]);
              const feat = new ol.Feature(geom);
              feat.set('i', i, true);
              feats.push(feat);
            });
            const layer = new ol.layer.Vector({ source: new ol.source.Vector({ features: feats }), declutter: true, updateWhileInteracting: false, updateWhileAnimating: false });
            layer.set('ref', { fieldId, n });
            v = { layer, fieldId, n, kind: l.kind, labelRes: counted ? (side / counted) / LABEL_MIN_PX : Infinity, version: -1, groupId: '' };
            vectorLayers.set(key, v);
            map.addLayer(layer);
          }
          v.layer.setVisible(layerVisible(ws, group, field, l) || (l.kind === 'plots' && group.visible && field.visible && group.types.labels));
          v.layer.setZIndex(1000 + (groups.length - gi) * 10 + KIND_ORDER[l.kind]);
          if (v.version !== version || v.groupId !== group.id) {
            v.version = version; v.groupId = group.id;
            const feats = fs[n].features;
            v.layer.setStyle((feature, resolution) => {
              const g = ws.groups.find((x) => x.id === group.id);
              if (!g) return null;
              const i = feature.get('i'), out = [];
              const shapeOn = g.types[switchFor(l)];
              if (l.kind === 'labels') {
                if (!g.types.labels) return null;
                const t = feats[i].label;
                return t ? textStyle(g, t) : null;
              }
              if (shapeOn) { const s = styleFor(g, l.kind, version); if (s) out.push(s); }
              if (l.kind === 'plots' && g.types.labels && resolution <= v.labelRes) {
                const t = labelText(g, feats[i], i);
                if (t) out.push(textStyle(g, t));
              }
              return out.length ? out : null;
            });
          }
        });
      }
    });
    for (const [key, v] of vectorLayers) if (!keep.has(key)) { map.removeLayer(v.layer); vectorLayers.delete(key); }
  }

  function fieldExtent(fieldId) {
    const ex = ol.extent.createEmpty();
    for (const v of vectorLayers.values()) if (v.fieldId === fieldId) ol.extent.extend(ex, v.layer.getSource().getExtent());
    return ol.extent.isEmpty(ex) ? null : ex;
  }
  function imageExtent(id) {
    const layer = imageLayers.get(id);
    if (!layer) return null;
    return ol.proj.transformExtent(layer.get('extentNative'), projCode(layer.get('epsg')), projCode(zone));
  }
  function allExtent() {
    const ex = ol.extent.createEmpty();
    for (const v of vectorLayers.values()) if (v.layer.getVisible()) ol.extent.extend(ex, v.layer.getSource().getExtent());
    for (const id of imageLayers.keys()) if (imageLayers.get(id).getVisible()) ol.extent.extend(ex, imageExtent(id));
    return ol.extent.isEmpty(ex) ? null : ex;
  }
  function fit(extent, animate = true) {
    if (!extent) return;
    const size = map.getSize() || [800, 600], pad = Math.round(Math.min(size[0], size[1]) * 0.08);
    map.getView().fit(extent, { padding: [pad, pad, pad, pad], duration: animate ? 350 : 0, maxZoom: 28 });
  }

  return {
    map, setZone, setBackground, syncImages, syncVectors, fit, fieldExtent, imageExtent, allExtent,
    /** Forget the drawn shapes of one field, so the next syncVectors builds them again (a trial was moved or changed). */
    dropField(fieldId) { for (const [key, v] of vectorLayers) if (v.fieldId === fieldId) { map.removeLayer(v.layer); vectorLayers.delete(key); } },
    viewCenter: () => map.getView().getCenter(),
    setLabelHalo(color) { if (color !== labelHalo) { labelHalo = color; styleCache.clear(); textCache.clear(); } },
    getZone: () => zone,
    /** For checks: what is drawn now. */
    debug: () => ({
      zone, background: background.getVisible(),
      images: [...imageLayers].map(([id, l]) => ({ id, visible: l.getVisible(), opacity: l.getOpacity(), z: l.getZIndex() })),
      vectors: [...vectorLayers].map(([key, v]) => ({ key, kind: v.kind, visible: v.layer.getVisible(), z: v.layer.getZIndex(), n: v.layer.getSource().getFeatures().length })),
    }),
  };
}
