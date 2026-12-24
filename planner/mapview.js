// The map: background, the user's images, season layers. Draws what the workspace says;
// holds no state of its own beyond the map objects. Needs the global `ol`.

import { tx } from '../mgis2x/i18n.js';
import { ensureProjection, projCode, transformer } from './crs.js';
import { levelScales } from './pyramid.js';
import { farFrom } from './strays.js';
import { SNAP_NAMES, reachFor, snapGeometry, snapOptions, snapPoint } from './snapping.js';
import { effectiveStyle, labelText, layerVisible, rgba, switchFor } from './model.js';
import { layerColor } from './layers.js';
import { colourScale, valueOf } from './colorby.js';
import { nearestSegment } from './guides.js';
import { GCP_SIDE, fieldAngle, gcpTarget, isGcpLayer } from './trial/gcp.js';

const CLEAR_PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const KIND_ORDER = { plots: 0, lines: 1, ab: 1, points: 2, labels: 3 };
const LABEL_MIN_PX = 40;     // labels show once a plot's longer side is this many pixels
// Where an empty map opens: on the equator over Africa, zoomed out as far as the map goes. No place of anyone's.
const START = { lon: 15, lat: 0, resolution: 4000 };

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
  // One layer or picture that cannot be drawn must not take the rest of the map with it: an error while OpenLayers draws
  // a frame ends the whole frame, and with the next frames the map stays grey. So each layer draws behind a guard.
  const failed = new Set();
  /** Say once per layer or picture what could not be drawn. @param {{fieldId?: string, n?: number, image?: string}} what */
  function drawError(what, err) {
    const key = what.image || `${what.fieldId}:${what.n}`;
    if (failed.has(key)) return;
    failed.add(key);
    console.warn('Not drawn on the map:', key, err);
    cb.onDrawError?.(what, err);
  }
  function guardLayer(layer) {
    if (layer instanceof ol.layer.Group) { layer.getLayers().forEach(guardLayer); return; }
    for (const step of ['render', 'renderDeclutter', 'renderDeferred']) {
      const draw = layer[step];
      if (typeof draw !== 'function') continue;
      layer[step] = function (...args) {
        try { return draw.apply(this, args); } catch (err) { drawError(layer.get('ref') || { image: layer.get('image') || 'map' }, err); return null; }
      };
    }
  }
  map.getLayers().forEach(guardLayer);
  map.getLayers().on('add', (e) => guardLayer(e.element));
  // hold the middle mouse button to pan, also while a tool takes the left button (drawing, measuring, placing):
  // handled before the map's own tools see the press, and the browser's own scrolling with that button is kept off
  {
    const el = map.getViewport();
    let pan = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 1 || e.pointerType !== 'mouse') return;
      e.preventDefault(); e.stopPropagation();
      pan = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try { el.setPointerCapture(e.pointerId); } catch { /* still pans while over the map */ }
      el.style.cursor = 'grabbing';
    }, true);
    el.addEventListener('pointermove', (e) => {
      if (!pan || e.pointerId !== pan.id) return;
      e.preventDefault(); e.stopPropagation();
      const view = map.getView(), res = view.getResolution(), c = view.getCenter();
      if (!res || !c) return;
      const dx = (e.clientX - pan.x) * res, dy = (e.clientY - pan.y) * res, r = view.getRotation();
      pan.x = e.clientX; pan.y = e.clientY;
      view.setCenter([c[0] - dx * Math.cos(r) - dy * Math.sin(r), c[1] - dx * Math.sin(r) + dy * Math.cos(r)]);     // as the map's own drag does
    }, true);
    const end = (e) => {
      if (!pan || e.pointerId !== pan.id) return;
      e.preventDefault(); e.stopPropagation();
      pan = null; el.style.cursor = '';
      try { el.releasePointerCapture(e.pointerId); } catch { /* let go already */ }
    };
    el.addEventListener('pointerup', end, true);
    el.addEventListener('pointercancel', end, true);
    for (const t of ['mousedown', 'auxclick']) el.addEventListener(t, (e) => { if (e.button === 1) e.preventDefault(); });
  }
  const imageLayers = new Map();    // image id -> layer
  const stats = { asked: 0, done: 0, failed: 0, fromFile: 0, ms: 0 };   // image tiles, for checks and timing
  const vectorLayers = new Map();   // `${fieldId}:${n}` -> {layer, fieldId, n, kind, labelRes}
  const styleCache = new Map();

  // a tap picks a point first, then the plot under the finger, and a line only when nothing else is there
  const TAP_RANK = { points: 0, labels: 1, plots: 2, lines: 3, ab: 3 };
  /** The shape under a pixel, the way a tap picks it: points first, then plots, lines last. */
  function hitAt(pixel, all = false) {
    let hit = null, rank = 9;
    map.forEachFeatureAtPixel(pixel, (f, layer) => {
      const ref = layer?.get('ref');
      if (!ref) return false;
      const r = TAP_RANK[vectorLayers.get(`${ref.fieldId}:${ref.n}`)?.kind] ?? 8;
      if (r < rank) { rank = r; hit = { fieldId: ref.fieldId, layer: ref.n, index: f.get('i') }; }
      return false;
    }, { hitTolerance: 6, layerFilter: scope && !all ? (l) => { const ref = l.get('ref'); return !!ref && ref.fieldId === scope.fieldId && ref.n === scope.n; } : undefined });
    return hit;
  }
  // while the table of a layer is open, or a layer is open for changes, only its shapes answer a tap:
  // a shape of another layer lying over it is not in the way, and cannot be picked by mistake
  let scope = null;
  /** @param {{fieldId: string, n: number}|null} ref the one layer whose shapes can be tapped; null: all */
  function setScope(ref) { scope = ref ? { fieldId: ref.fieldId, n: ref.n } : null; }
  // a double click on a shape opens it; on empty map it zooms as usual
  map.on('dblclick', (e) => {
    if (mode?.kind === 'shape' || Date.now() - modeTap < 500) return false;      // the second tap of a drawing
    if (mode || !cb.onOpen) return true;
    if (frame && frameHit(e.pixel, 12)) return true;
    const hit = hitAt(e.pixel);
    if (!hit) return !cb.onOpenImage?.(e.coordinate);      // an ortho there opens its menu; else it zooms
    cb.onOpen(hit);
    return false;
  });
  map.on('singleclick', (e) => {
    if (mode || Date.now() - modeTap < 500) return;      // that tap drew or picked a line
    const kept = cb.onMarkTap ? map.forEachFeatureAtPixel(e.pixel, (f) => (f.get('mark') ?? -1) + 1 || undefined, { hitTolerance: 8, layerFilter: (l) => l.getSource?.() === keptSource }) : undefined;
    if (kept) { cb.onMarkTap(kept - 1); return; }
    const note = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('note'), { hitTolerance: 10, layerFilter: (l) => l === noteLayer });
    if (note) { cb.onNoteTap?.(note); return; }
    const guide = map.forEachFeatureAtPixel(e.pixel, (f) => f.get('guide'), { hitTolerance: 8, layerFilter: (l) => l === guideLayer });
    if (guide && !(frame && frameHit(e.pixel, 12))) { cb.onGuideTap?.(guide); return; }
    const hit = hitAt(e.pixel);
    if (frame && frameHit(e.pixel, 12)) return;     // a tap on the trial being moved is not a question about a plot
    cb.onTap?.(hit, e.originalEvent, !hit && !!scope && !!hitAt(e.pixel, true));      // the last: a shape of another layer was tapped, which does not answer now
  });
  // a right click asks for the menu of what lies under it
  map.getViewport().addEventListener('contextmenu', (e) => {
    // while a shape is being measured or drawn, a right click ends it at the last point tapped
    if (mode?.kind === 'shape') { e.preventDefault(); shapeFinish(); return; }
    if (!cb.onMenu) return;
    e.preventDefault();
    if (mode) return;
    const px = map.getEventPixel(e), hit = hitAt(px);
    cb.onMenu(hit, { x: e.clientX, y: e.clientY }, !hit && !!scope && !!hitAt(px, true));
  });

  // ---- the frame of the trial being moved: drag inside to move, drag a corner to turn around the pivot ----
  let frame = null, drag = null;     // frame: {corners: {bl, br, tr, tl}, pivot}; drag: {mode, corner, start, pixel, moved}
  const FRAME_ORDER = ['bl', 'br', 'tr', 'tl'];
  const frameSource = new ol.source.Vector();
  const cssColor = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  const START_GREEN = '#15803d', TURN = '#db2777';
  const halo = (text, offsetY = -22) => new ol.style.Text({ text, font: '700 12px system-ui, sans-serif', offsetY, fill: new ol.style.Fill({ color: '#111820' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 4 }) });
  const frameLayer = new ol.layer.Vector({ source: frameSource, zIndex: 9000, updateWhileInteracting: true, updateWhileAnimating: true, style: (f) => {
    const accent = cssColor('--accent', '#0f766e'), kind = f.get('kind');
    if (kind === 'start') {     // where the tractor starts: the A end of the trial's first AB line
      return new ol.style.Style({ zIndex: 3, text: halo(tx('Start')), image: new ol.style.Circle({ radius: 11, fill: new ol.style.Fill({ color: START_GREEN }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 2.5 }) }) });
    }
    if (kind === 'startA') return new ol.style.Style({ zIndex: 4, text: new ol.style.Text({ text: 'A', font: '800 12px system-ui, sans-serif', fill: new ol.style.Fill({ color: '#ffffff' }) }) });
    if (kind === 'arrow') {     // which way it runs from A
      const [a, b] = f.getGeometry().getCoordinates();
      return [new ol.style.Style({ zIndex: 2, stroke: new ol.style.Stroke({ color: '#ffffff', width: 6 }) }), new ol.style.Style({ zIndex: 2, stroke: new ol.style.Stroke({ color: START_GREEN, width: 3 }) }),
        new ol.style.Style({ zIndex: 2, geometry: new ol.geom.Point(b), image: new ol.style.RegularShape({ points: 3, radius: 8, rotation: Math.PI / 2 - Math.atan2(b[1] - a[1], b[0] - a[0]), fill: new ol.style.Fill({ color: START_GREEN }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) }) })];
    }
    if (kind === 'turnAt') {    // the point the trial turns around, when it is not a corner
      return new ol.style.Style({ zIndex: 5, text: halo(f.get('text') || tx('Turns here'), -24), image: new ol.style.Circle({ radius: 12, fill: new ol.style.Fill({ color: 'rgba(219,39,119,0.18)' }), stroke: new ol.style.Stroke({ color: TURN, width: 3 }) }) });
    }
    if (f.get('corner') === undefined) return new ol.style.Style({ stroke: new ol.style.Stroke({ color: accent, width: 2.5, lineDash: [8, 6] }), fill: new ol.style.Fill({ color: 'rgba(255,255,255,0.12)' }) });
    const pivot = f.get('pivot');
    return new ol.style.Style({ image: new ol.style.Circle({ radius: pivot ? 10 : 8, fill: new ol.style.Fill({ color: pivot ? TURN : '#ffffff' }), stroke: new ol.style.Stroke({ color: pivot ? '#ffffff' : accent, width: 3 }) }) });
  } });
  map.addLayer(frameLayer);
  function drawFrame(c) {
    frameSource.clear();
    if (!c) return;
    frameSource.addFeature(new ol.Feature(new ol.geom.Polygon([[...FRAME_ORDER.map((k) => c[k]), c.bl]])));
    for (const k of FRAME_ORDER) { const f = new ol.Feature(new ol.geom.Point(c[k])); f.set('corner', k, true); f.set('pivot', k === frame.pivot, true); frameSource.addFeature(f); }
    // the start: given in the trial's own directions, so it goes along while the frame is dragged
    if (frame.start) {
      const unit = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
      const u = unit(c.bl, c.br), v = unit(c.bl, c.tl), at = ([a, b]) => [c.bl[0] + u[0] * a + v[0] * b, c.bl[1] + u[1] * a + v[1] * b];
      const A = at(frame.start.a), B = at(frame.start.b);
      frameSource.addFeature(new ol.Feature({ geometry: new ol.geom.LineString([A, B]), kind: 'arrow' }));
      frameSource.addFeature(new ol.Feature({ geometry: new ol.geom.Point(A), kind: 'start' }));
      frameSource.addFeature(new ol.Feature({ geometry: new ol.geom.Point(A), kind: 'startA' }));
    }
    if (frame.turnAt) frameSource.addFeature(new ol.Feature({ geometry: new ol.geom.Point(frame.turnAt.at), kind: 'turnAt', text: frame.turnAt.text }));
  }
  /** What of the frame is under a pixel: a corner key, 'inside', or null. */
  function frameHit(pixel, reach) {
    if (!frame) return null;
    let best = null, d = reach;
    for (const k of FRAME_ORDER) { const p = map.getPixelFromCoordinate(frame.corners[k]); if (!p) continue; const dist = Math.hypot(p[0] - pixel[0], p[1] - pixel[1]); if (dist <= d) { d = dist; best = k; } }
    if (best) return best;
    const [x, y] = map.getCoordinateFromPixel(pixel), ring = FRAME_ORDER.map((k) => frame.corners[k]);
    let inside = false;
    for (let i = 0, j = 3; i < 4; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; }
    return inside ? 'inside' : null;
  }
  const ENDS_ONLY = { on: true, ends: true };
  /** The change a drag stands for so far: {kind: 'move', dx, dy} in metres of the map, or {kind: 'turn', by} degrees clockwise. */
  function dragChange(coordinate) {
    if (drag.mode === 'move') {
      let dx = coordinate[0] - drag.start[0], dy = coordinate[1] - drag.start[1], snapped = false;
      const reach = reachFor('drag', map.getView().getResolution());
      let best = null;
      for (const k of FRAME_ORDER) {          // the corner that comes nearest to a corner or line end on the map goes onto it
        const c = [frame.corners[k][0] + dx, frame.corners[k][1] + dy], s = snapPoint(c, drag.targets, reach, ENDS_ONLY);
        const off = Math.hypot(s.point[0] - c[0], s.point[1] - c[1]);
        if (s.snapped && (!best || off < best.off)) best = { off, dx: s.point[0] - c[0], dy: s.point[1] - c[1] };
      }
      if (best) { dx += best.dx; dy += best.dy; snapped = true; }
      return { kind: 'move', dx, dy, snapped };
    }
    const o = frame.corners[frame.pivot], a0 = Math.atan2(drag.start[1] - o[1], drag.start[0] - o[0]), a1 = Math.atan2(coordinate[1] - o[1], coordinate[0] - o[0]);
    let by = ((a0 - a1) * 180) / Math.PI;
    by = ((by + 540) % 360) - 180;
    return { kind: 'turn', by };
  }
  function movedCorners(change) {
    const c = {}, o = frame.corners[frame.pivot], a = change.kind === 'turn' ? (-change.by * Math.PI) / 180 : 0, cos = Math.cos(a), sin = Math.sin(a);
    for (const k of FRAME_ORDER) {
      const [x, y] = frame.corners[k];
      c[k] = change.kind === 'move' ? [x + change.dx, y + change.dy] : [o[0] + (x - o[0]) * cos - (y - o[1]) * sin, o[1] + (x - o[0]) * sin + (y - o[1]) * cos];
    }
    return c;
  }
  map.addInteraction(new ol.interaction.Pointer({
    handleDownEvent(e) {
      const touch = e.originalEvent?.pointerType === 'touch', hit = frame && !frame.locked && !mode ? frameHit(e.pixel, touch ? 26 : 14) : null;
      if (!hit) return false;
      drag = { mode: hit === 'inside' || hit === frame.pivot ? 'move' : 'turn', corner: hit === 'inside' ? null : hit, start: e.coordinate, pixel: e.pixel, moved: false, last: null, targets: { vertices: snapTargets(frame.fieldId), segments: [] } };
      return true;
    },
    handleDragEvent(e) {
      if (!drag) return;
      if (!drag.moved && Math.hypot(e.pixel[0] - drag.pixel[0], e.pixel[1] - drag.pixel[1]) < 5) return;
      drag.moved = true;
      drag.last = dragChange(e.coordinate);
      drawFrame(movedCorners(drag.last));
      cb.onFrameDrag?.(drag.last);
    },
    handleUpEvent() {
      const d = drag;
      drag = null;
      if (!d) return false;
      if (d.moved && d.last) cb.onFrameEdit?.(d.last);
      else if (d.corner) cb.onFramePivot?.(d.corner);
      return false;
    },
  }));
  map.on('pointermove', (e) => {
    if (!frame || frame.locked || e.dragging) return;
    const hit = frameHit(e.pixel, 14);
    map.getTargetElement().style.cursor = !hit ? '' : hit === 'inside' || hit === frame.pivot ? 'move' : 'grab';
  });
  // ---- guide lines, drawing one, and picking a line ----
  const GUIDE = '#d97706';
  const guideSource = new ol.source.Vector(), modeSource = new ol.source.Vector();
  const guideStyles = [new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#ffffff', width: 5 }) }), new ol.style.Style({ stroke: new ol.style.Stroke({ color: GUIDE, width: 2.5 }) }),
    new ol.style.Style({ geometry: (f) => new ol.geom.MultiPoint(f.getGeometry().getCoordinates()), image: new ol.style.Circle({ radius: 4, fill: new ol.style.Fill({ color: GUIDE }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) }) })];
  const guideStyleOf = new Map();
  const guideStyle = (f) => {
    const c = f.get('color') || GUIDE;
    if (c === GUIDE) return guideStyles;
    let s = guideStyleOf.get(c);
    if (!s) { s = [guideStyles[0], new ol.style.Style({ stroke: new ol.style.Stroke({ color: c, width: 2.5 }) }), new ol.style.Style({ geometry: guideStyles[2].getGeometry(), image: new ol.style.Circle({ radius: 4, fill: new ol.style.Fill({ color: c }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) }) })]; guideStyleOf.set(c, s); }
    return s;
  };
  const guideLayer = new ol.layer.Vector({ source: guideSource, zIndex: 8000, style: guideStyle });
  const modeLayer = new ol.layer.Vector({ source: modeSource, zIndex: 9500, updateWhileInteracting: true, style: (f) => {
    if (f.getGeometry().getType() === 'LineString') return new ol.style.Style({ stroke: new ol.style.Stroke({ color: GUIDE, width: 2.5, lineDash: f.get('solid') ? undefined : [6, 6] }) });
    const on = f.get('snapped'), what = SNAP_NAMES[f.get('kind')];
    return new ol.style.Style({ text: what ? new ol.style.Text({ text: what, offsetY: -18, font: '600 12px system-ui, sans-serif', fill: new ol.style.Fill({ color: '#111820' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 3 }) }) : undefined, image: new ol.style.Circle({ radius: on ? 9 : 5, fill: new ol.style.Fill({ color: on ? 'rgba(219,39,119,0.25)' : GUIDE }), stroke: new ol.style.Stroke({ color: on ? '#db2777' : '#ffffff', width: on ? 3 : 1.5 }) }) });
  } });
  map.addLayer(guideLayer); map.addLayer(modeLayer);
  let guideList = [];
  /** Draw the workspace's guide lines. */
  // notes: a pin with the first words of the note; those marked done are grey
  const noteSource = new ol.source.Vector();
  const noteLayer = new ol.layer.Vector({ source: noteSource, zIndex: 8500, declutter: false, style: (f, res) => {
    const done = f.get('done'), c = done ? '#6b7280' : '#d97706';
    return new ol.style.Style({
      image: new ol.style.RegularShape({ points: 4, radius: 8, angle: Math.PI / 4, fill: new ol.style.Fill({ color: c }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 2 }) }),
      text: res < 2 ? new ol.style.Text({ text: f.get('title'), offsetY: -16, font: '600 12px system-ui, sans-serif', fill: new ol.style.Fill({ color: '#111820' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 3 }) }) : undefined,
    });
  } });
  map.addLayer(noteLayer);
  let noteList = null;
  /** Draw notes: [{id, at, epsg, title, done}]. */
  function syncNotes(notes) {
    if (notes === noteList && noteSource.get('zone') === zone) return;
    noteList = notes; noteSource.set('zone', zone, true);
    noteSource.clear();
    for (const n of notes || []) {
      const tf = transformer(n.epsg, zone);
      if (!tf) continue;
      const f = new ol.Feature(new ol.geom.Point(tf(n.at.slice())));
      f.set('note', n.id, true); f.set('title', n.title, true); f.set('done', !!n.done, true);
      noteSource.addFeature(f);
    }
  }

  function syncGuides(guides) {
    if (guides === guideList && guideSource.get('zone') === zone) return;
    guideList = guides; guideSource.set('zone', zone, true);
    if (mode) mode.geom = null;
    guideSource.clear();
    for (const g of guides || []) {
      const tf = transformer(g.zone, zone);
      if (!tf) continue;
      const f = new ol.Feature(new ol.geom.LineString([tf(g.a.slice()), tf(g.b.slice())]));
      f.set('guide', g.id, true);
      if (g.color) f.set('color', g.color, true);
      guideSource.addFeature(f);
    }
  }
  /** Every corner and line end on the map, as x, y, x, y, ... in the map's zone; `except` leaves one field out. */
  function snapTargets(except = null) {
    const out = [];
    for (const f of guideSource.getFeatures()) out.push(...f.getGeometry().getFlatCoordinates());
    for (const v of vectorLayers.values()) {
      if (v.fieldId === except || !v.layer.getVisible() || out.length > 400000) continue;
      for (const f of v.layer.getSource().getFeatures()) { const c = f.getGeometry().getFlatCoordinates(); for (let i = 0; i < c.length; i++) out.push(c[i]); }
    }
    return out;
  }
  /** What a point being drawn can catch on: the guide lines and every shape shown. */
  function snapGeo() {
    const shapes = [];
    const take = (f) => {
      const g = f.getGeometry(), t = g.getType();
      if (t === 'Polygon') { const ring = g.getCoordinates()[0]; shapes.push({ coords: ring.slice(0, -1), closed: true }); }
      else if (t === 'LineString') shapes.push({ coords: g.getCoordinates() });
      else if (t === 'Point') shapes.push({ coords: [g.getCoordinates()] });
    };
    for (const f of guideSource.getFeatures()) take(f);
    let n = 0;
    for (const v of vectorLayers.values()) {
      if (!v.layer.getVisible() || v.kind === 'labels' || n > 200000) continue;
      for (const f of v.layer.getSource().getFeatures()) { take(f); n++; }
    }
    return snapGeometry(shapes);
  }
  let snapOpts = snapOptions(null);
  /** Which kinds of catching are on (see snapping.js). */
  function setSnap(o) { snapOpts = snapOptions(o); }
  /** Catch a point of what is being drawn; what can be caught is read again after the layers or guide lines changed. */
  const catchAt = (e, from) => snapPoint(e.coordinate, (mode.geom ||= snapGeo()), reachFor(isTouch(e) ? 'touch' : 'mouse', map.getView().getResolution()), snapOpts, from);
  let modeTap = 0, mode = null;     // {kind: 'draw', a, targets, onStage, onDone} or {kind: 'pick', onPick, onMiss}
  const isTouch = (e) => e.originalEvent?.pointerType === 'touch';
  const reachOf = (e) => reachFor(isTouch(e) ? 'touch' : 'mouse', map.getView().getResolution()).usual;      // a tap on a point already drawn
  const samePlace = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-3;
  function shapeMode(point, snapped, moving) {
    modeSource.clear();
    const pts = mode.pts, area = mode.shape === 'plots';
    if (pts.length > 1) { const f = new ol.Feature(new ol.geom.LineString(pts)); f.set('solid', true, true); modeSource.addFeature(f); }
    if (pts.length && point && moving) modeSource.addFeature(new ol.Feature(new ol.geom.LineString(area && pts.length > 1 ? [pts.at(-1), point, pts[0]] : [pts.at(-1), point])));
    else if (area && pts.length > 2) modeSource.addFeature(new ol.Feature(new ol.geom.LineString([pts.at(-1), pts[0]])));
    pts.forEach((p, i) => { const f = new ol.Feature(new ol.geom.Point(p)); f.set('snapped', area && i === 0 && pts.length > 2, true); modeSource.addFeature(f); });
    if (point) { const f = new ol.Feature(new ol.geom.Point(point)); f.set('snapped', !!snapped, true); f.set('kind', typeof snapped === 'string' ? snapped : '', true); modeSource.addFeature(f); }
  }
  function drawMode(point, snapped, moving) {
    modeSource.clear();
    if (mode.a) { const f = new ol.Feature(new ol.geom.Point(mode.a)); f.set('snapped', mode.aSnapped, true); modeSource.addFeature(f); }
    if (!point) return;
    if (mode.a && moving) modeSource.addFeature(new ol.Feature(new ol.geom.LineString([mode.a, point])));
    const f = new ol.Feature(new ol.geom.Point(point)); f.set('snapped', !!snapped, true); f.set('kind', typeof snapped === 'string' ? snapped : '', true); modeSource.addFeature(f);
  }
  map.on('pointermove', (e) => {
    if (!mode || mode.kind === 'pick' || (mode.kind === 'point' && !mode.snap) || e.dragging || e.originalEvent?.pointerType === 'touch') return;
    const s = catchAt(e, (mode.kind === 'shape' ? mode.pts.at(-1) : mode.a) || null);
    if (mode.kind === 'shape') shapeMode(s.point, s.kind, true); else drawMode(s.point, s.kind, true);
  });
  // the second tap of a double tap ends a shape; it must not zoom the map as well
  map.on('click', (e) => {
    if (!mode) return;
    modeTap = Date.now();
    if (mode.kind === 'shape') {
      const pts = mode.pts, reach = reachOf(e), near = (p) => p && Math.hypot(p[0] - e.coordinate[0], p[1] - e.coordinate[1]) <= reach;
      if (mode.shape === 'lines' && pts.length >= 2 && near(pts.at(-1))) { shapeFinish(); return; }
      if (mode.shape === 'plots' && pts.length >= 3 && (near(pts[0]) || near(pts.at(-1)))) { shapeFinish(); return; }
      if (near(pts.at(-1))) return;                 // the same spot twice is one point
      const s = catchAt(e, pts.at(-1) || null);
      if (mode.shape === 'plots' && pts.length >= 3 && samePlace(s.point, pts[0])) { shapeFinish(); return; }      // caught the first corner from further off
      pts.push(s.point);
      if (mode.shape === 'points') { shapeFinish(); return; }
      shapeMode(null);
      mode.onChange?.(pts.length, s.snapped, s.kind);
      return;
    }
    if (mode.kind === 'point') {
      const m = mode, at = m.snap ? catchAt(e, null).point : e.coordinate;
      stopMode();
      m.onPoint?.(at.slice());
      return;
    }
    if (mode.kind === 'draw') {
      const s = catchAt(e, mode.a);
      if (!mode.a) { mode.a = s.point; mode.aSnapped = s.snapped; drawMode(null); mode.onStage?.(2, s.snapped, s.kind); return; }
      const m = mode;
      stopMode();
      m.onDone?.(m.a, s.point);
      return;
    }
    let best = null;
    // with edges: the side of an area (a field's outline, a plot) counts as a line too
    const edges = !!mode.edges, except = mode.except || null;
    const rings = (g) => (g.getType() === 'LineString' ? [g.getCoordinates()] : !edges ? [] : g.getType() === 'Polygon' ? g.getCoordinates() : g.getType() === 'MultiPolygon' ? g.getCoordinates().flat() : []);
    map.forEachFeatureAtPixel(e.pixel, (f) => {
      for (const ring of rings(f.getGeometry())) {
        const seg = nearestSegment(ring, e.coordinate);
        if (seg && (!best || seg.distance < best.distance)) best = seg;
      }
      return false;
    }, { hitTolerance: e.originalEvent?.pointerType === 'touch' ? 18 : 10, layerFilter: (l) => {
      if (l === guideLayer) return true;
      const ref = l.get('ref'), kind = vectorLayers.get(`${ref?.fieldId}:${ref?.n}`)?.kind;
      if (!kind || (except && ref.fieldId === except)) return false;
      return ['lines', 'ab'].includes(kind) || (edges && kind === 'plots');
    } });
    if (!best) { mode.onMiss?.(); return; }
    const m = mode;
    stopMode();
    m.onPick?.([best.a.slice(), best.b.slice()]);
  });
  /** Draw a line with two taps; points snap to corners and line ends. onStage(2, snapped) after the first tap, onDone(a, b) after the second. */
  function startDraw(o) { stopMode(); cb.onMode?.(); mode = { kind: 'draw', a: null, geom: null, ...o }; map.getTargetElement().style.cursor = 'crosshair'; }
  /** The next tap gives a place on the map: onPoint([x, y]) in the map's zone, as tapped, or with `snap` on what it catches. */
  function startPoint(o) { stopMode(); cb.onMode?.(); mode = { kind: 'point', ...o }; map.getTargetElement().style.cursor = 'crosshair'; }
  /** The next tap picks a line: a guide line, or a line or AB line of a field. onPick([a, b]) gets the piece that was tapped. */
  function startPick(o) { stopMode(); cb.onMode?.(); mode = { kind: 'pick', ...o }; map.getTargetElement().style.cursor = 'crosshair'; }
  /**
   * Draw a shape tap by tap: kind 'plots' (an area), 'lines' or 'points'. Points snap to corners and line ends.
   * A line ends with a second tap on its last point, an area with a tap on its first or last point; shapeFinish() ends either.
   * onChange(points so far), onDone(coords in the map's zone), onCancel() when something else takes the map over.
   */
  function startShape(o) { stopMode(); cb.onMode?.(); mode = { ...o, kind: 'shape', shape: o.kind, pts: [], geom: null }; map.getTargetElement().style.cursor = 'crosshair'; }
  /** End the shape being drawn; false when it has too few points yet. */
  function shapeFinish() {
    if (mode?.kind !== 'shape') return false;
    const need = mode.shape === 'plots' ? 3 : mode.shape === 'lines' ? 2 : 1;
    if (mode.pts.length < need) return false;
    const m = mode;
    mode = null; modeSource.clear(); map.getTargetElement().style.cursor = '';
    m.onDone?.(m.pts);
    return true;
  }
  /** Take the last point of the shape being drawn away again; returns how many are left. */
  function shapeUndo() {
    if (mode?.kind !== 'shape') return 0;
    mode.pts.pop(); shapeMode(null); mode.onChange?.(mode.pts.length, false);
    return mode.pts.length;
  }
  function stopMode() { const m = mode; mode = null; modeSource.clear(); map.getTargetElement().style.cursor = ''; m?.onCancel?.(); }

  // marks a tool leaves on the map: a measured line or area, a place that was looked up, what a check found
  const markSource = new ol.source.Vector(), keptSource = new ol.source.Vector();
  const markStyle = (f) => {
    const c = f.get('color') || '#db2777', t = f.get('text');
    const text = t ? new ol.style.Text({ text: t, font: '600 13px system-ui, sans-serif', overflow: true, offsetY: f.getGeometry().getType() === 'Point' ? -20 : 0, fill: new ol.style.Fill({ color: '#111820' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 4 }) }) : undefined;
    if (f.getGeometry().getType() === 'Point') return new ol.style.Style({ text, image: new ol.style.Circle({ radius: 7, fill: new ol.style.Fill({ color: c }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 2.5 }) }) });
    return new ol.style.Style({ text, stroke: new ol.style.Stroke({ color: c, width: 3, lineDash: f.get('dash') ? [8, 6] : undefined }), fill: new ol.style.Fill({ color: rgba(c, 18) }) });
  };
  map.addLayer(new ol.layer.Vector({ source: markSource, zIndex: 9400, updateWhileInteracting: true, style: markStyle }));
  // measurements that stay on the map while other work goes on, until they are cleared
  map.addLayer(new ol.layer.Vector({ source: keptSource, zIndex: 9390, updateWhileInteracting: true, style: markStyle }));
  /** Show marks: [{kind: 'point'|'line'|'area', coords, text?, color?, dash?}] in the map's zone; an empty list takes them away. */
  function setMarks(list, source = markSource) {
    source.clear();
    for (const [i, m] of (list || []).entries()) {
      const geom = m.kind === 'point' ? new ol.geom.Point(m.coords) : m.kind === 'area' ? new ol.geom.Polygon([[...m.coords, m.coords[0]]]) : new ol.geom.LineString(m.coords);
      const f = new ol.Feature(geom);
      if (m.text) f.set('text', m.text, true);
      if (m.color) f.set('color', m.color, true);
      if (m.dash) f.set('dash', true, true);
      f.set('mark', i, true);
      source.addFeature(f);
    }
  }
  const setKept = (list) => setMarks(list, keptSource);

  // where the GPS says the user stands, and the point being walked to
  const hereSource = new ol.source.Vector();
  map.addLayer(new ol.layer.Vector({ source: hereSource, zIndex: 9600, updateWhileInteracting: true, style: (f) => {
    const what = f.get('what');
    if (what === 'accuracy') return new ol.style.Style({ fill: new ol.style.Fill({ color: 'rgba(37,125,224,0.15)' }), stroke: new ol.style.Stroke({ color: 'rgba(37,125,224,0.6)', width: 1 }) });
    if (what === 'way') return new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#db2777', width: 2.5, lineDash: [6, 5] }) });
    if (what === 'target') return new ol.style.Style({ image: new ol.style.RegularShape({ points: 4, radius: 11, radius2: 0, angle: Math.PI / 4, stroke: new ol.style.Stroke({ color: '#db2777', width: 3 }) }) });
    return new ol.style.Style({ image: new ol.style.Circle({ radius: 7, fill: new ol.style.Fill({ color: '#257de0' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 2.5 }) }) });
  } }));
  /** Show where the user stands: {at, accuracy, target} in the map's zone; null takes it away. */
  function setPosition(p) {
    hereSource.clear();
    if (!p) return;
    const add = (geom, what) => { const f = new ol.Feature(geom); f.set('what', what, true); hereSource.addFeature(f); };
    if (p.at && p.accuracy > 0) add(new ol.geom.Circle(p.at, p.accuracy), 'accuracy');
    if (p.at && p.target) add(new ol.geom.LineString([p.at, p.target]), 'way');
    if (p.target) add(new ol.geom.Point(p.target), 'target');
    if (p.at) add(new ol.geom.Point(p.at), 'here');
  }

  /**
   * Show (or with null, take away) the frame of the trial being moved. Corners are in the map's zone.
   * {fieldId, corners, pivot, locked, start?: {a: [along, across], b: [along, across]} metres from the bl corner in the
   * trial's own directions, turnAt?: {at: [x, y], text}}
   */
  function setFrame(next) {
    frame = next; drag = null;
    drawFrame(frame ? frame.corners : null);
    if (!frame) map.getTargetElement().style.cursor = '';
  }
  /** Give up the drag under way; the frame goes back to where the trial is. Returns true when there was one. */
  function cancelDrag() {
    if (!drag) return false;
    drag = null;
    drawFrame(frame.corners);
    return true;
  }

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

  /** @param {{url: string, maxZoom?: number, attribution?: string, wms?: {layers: string, params?: object}}|null} cfg */
  function setBackground(cfg) {
    if (!cfg) { background.setVisible(false); background.setSource(null); return; }
    background.setSource(cfg.wms
      ? new ol.source.TileWMS({ url: cfg.url, params: { LAYERS: cfg.wms.layers, FORMAT: 'image/jpeg', ...(cfg.wms.params || {}) }, attributions: cfg.attribution || '', crossOrigin: 'anonymous', transition: 0 })
      : new ol.source.XYZ({ url: cfg.url, maxZoom: cfg.maxZoom || 18, attributions: cfg.attribution || '', crossOrigin: 'anonymous', transition: 0 }));
    background.setVisible(true);
  }

  // kept Sentinel-2 pictures (satstore.js): one picture per area, above the background and below the orthomosaics
  const keptPics = new Map();      // key -> layer
  /** @param {{key: string, url: string, extent: number[]}[]} list extents in web mercator */
  function syncKept(list) {
    const want = new Map((list || []).map((x) => [x.key, x]));
    for (const [k, layer] of keptPics) if (!want.has(k)) { map.removeLayer(layer); keptPics.delete(k); }
    for (const [k, x] of want) {
      if (keptPics.has(k)) continue;
      const layer = new ol.layer.Image({ zIndex: 50, source: new ol.source.ImageStatic({ url: x.url, imageExtent: x.extent, projection: 'EPSG:3857', interpolate: false, attributions: tx('Contains modified Copernicus Sentinel data') }) });
      layer.set('keptPicture', k);
      map.addLayer(layer);
      keptPics.set(k, layer);
    }
  }

  let hatch = null;
  /** A see-through hatched square with a dashed edge: where a picture lies that is not drawn at this zoom. */
  function hatchUrl() {
    if (hatch) return hatch;
    const n = 256, cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const c = cv.getContext('2d');
    c.fillStyle = 'rgba(120, 120, 120, 0.18)'; c.fillRect(0, 0, n, n);
    c.strokeStyle = 'rgba(80, 80, 80, 0.55)'; c.lineWidth = 2;
    for (let k = -n; k < n; k += 16) { c.beginPath(); c.moveTo(k, n); c.lineTo(k + n, 0); c.stroke(); }
    c.setLineDash([10, 6]); c.lineWidth = 6; c.strokeStyle = 'rgba(40, 40, 40, 0.8)'; c.strokeRect(0, 0, n, n);
    hatch = cv.toDataURL('image/png');
    return hatch;
  }

  function makeImageLayer(rec0, tiles) {
    // a picture that sits a little off was moved by hand: `shift` is that move, in the units of the picture's own system
    const sh = rec0.shift || [0, 0], rec = { ...rec0, geo: { ...rec0.geo, originX: rec0.geo.originX + sh[0], originY: rec0.geo.originY + sh[1] } };
    if (tiles.preview) {      // a light picture from a backup stands in for the file: one image, stretched over the place of the full one
      const g0 = rec.geo, ex = [g0.originX, g0.originY - rec.height * g0.resY, g0.originX + rec.width * g0.resX, g0.originY];
      const layer0 = new ol.layer.Image({ source: new ol.source.ImageStatic({ url: tiles.preview, imageExtent: ex, projection: ensureProjection(g0.epsg), interpolate: true }) });
      layer0.set('extentNative', ex); layer0.set('epsg', g0.epsg); layer0.set('tiles', tiles); layer0.set('preview', true);
      return layer0;
    }
    const meta = tiles.meta, n = meta.levels.length, g = rec.geo;
    const resolutions = (meta.scales || levelScales(meta)).map((k) => g.resX * k).reverse();     // the map counts levels from the smallest
    const extent = [g.originX, g.originY - meta.height * g.resY, g.originX + meta.width * g.resX, g.originY];
    const source = new ol.source.TileImage({
      projection: ensureProjection(g.epsg), transition: 0,
      zDirection: -1,      // between two levels, draw the more detailed one: never a stretched smaller level while a sharper one exists
      tileGrid: new ol.tilegrid.TileGrid({ origin: [g.originX, g.originY], resolutions, tileSize: meta.tile, extent }),
      tileUrlFunction: (c) => (c ? `${c[0]}/${c[1]}/${c[2]}` : undefined),
      tileLoadFunction: (tile, src) => {
        const [z, x, y] = src.split('/').map(Number), img = tile.getImage();
        stats.asked++;
        const t0 = performance.now();
        tiles.tile(n - 1 - z, x, y).then((got) => {
          stats.done++; stats.ms += performance.now() - t0;
          if (!got) { img.src = CLEAR_PIXEL; return; }
          if (!(got instanceof Blob)) { stats.fromFile++; tile.setImage(got); return; }    // cut from the user's file: drawn as it is
          const url = URL.createObjectURL(got);
          const free = () => URL.revokeObjectURL(url);
          img.addEventListener('load', free, { once: true });
          img.addEventListener('error', free, { once: true });
          img.src = url;
        }, () => { stats.failed++; tile.setState(3); cb.onImageError?.(rec.id); });     // the file can no longer be read
      },
    });
    let layer = new ol.layer.Tile({ source, extent: null, cacheSize: 128 });
    if (meta.pending) {
      // no small levels yet (the file is not cloud optimized and they are not made): the picture is read from the file only
      // when zoomed in, where a screen needs few of its tiles; further out a hatched outline stands in for it
      const far = resolutions[0] * (meta.striped ? 2 : 4);
      layer.setMaxResolution(far);
      const outline = new ol.layer.Image({ minResolution: far, source: new ol.source.ImageStatic({ url: hatchUrl(), imageExtent: extent, projection: ensureProjection(g.epsg), interpolate: true }) });
      layer = new ol.layer.Group({ layers: [outline, layer] });
      layer.set('pending', true);
    }
    layer.set('extentNative', extent);
    layer.set('epsg', g.epsg);
    layer.set('tiles', tiles);
    return layer;
  }

  /**
   * @param {object[]} images catalogue records, drawn in list order (first on top)
   * @param {Map<string, object>} tilesById opened images (see imagestore.openTiles); images without one are not drawn
   */
  // while a set of layers is compared, only they are on the map: no other layer, no image (the workspace is not changed)
  let only = null, lastImages = [], lastTiles = new Map(), lastVersion = 0;
  function setOnly(ids) {
    only = ids ? new Set(ids) : null;
    guideLayer.setVisible(!only); noteLayer.setVisible(!only);
    if (ws && shapesRef) syncVectors(ws, shapesRef, lastVersion);
    syncImages(lastImages, lastTiles);
  }
  function syncImages(images, tilesById) {
    lastImages = images; lastTiles = tilesById;
    const keep = new Set();
    images.forEach((rec, i) => { try {
      const tiles = tilesById.get(rec.id);
      if (!tiles || !rec.geo || !ensureProjection(rec.geo.epsg)) return;
      keep.add(rec.id);
      let layer = imageLayers.get(rec.id);
      const shift = (rec.shift || [0, 0]).join(',');
      if (!layer || layer.get('epsg') !== rec.geo.epsg || layer.get('tiles') !== tiles || layer.get('shift') !== shift) {
        if (layer) map.removeLayer(layer);
        layer = makeImageLayer(rec, tiles);
        layer.set('shift', shift); layer.set('image', rec.id);
        if (layer instanceof ol.layer.Group) layer.getLayers().forEach((x) => x.set('image', rec.id));
        imageLayers.set(rec.id, layer);
        map.addLayer(layer);
      }
      layer.setVisible(!only && rec.visible !== false);
      layer.setOpacity((rec.opacity ?? 100) / 100);
      layer.setZIndex(100 + images.length - i);
    } catch (err) { drawError({ image: rec.id }, err); } });
    for (const [id, layer] of imageLayers) if (!keep.has(id)) { map.removeLayer(layer); imageLayers.delete(id); }
  }

  function styleFor(group, kind, version, color = null) {
    const key = `${group.id}:${kind}:${version}:${color || ''}`;
    let s = styleCache.get(key);
    if (s) return s;
    if (styleCache.size > 400) styleCache.clear();
    const e = effectiveStyle(group, kind, color);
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
        stroke: new ol.style.Stroke({ color: e.stroke, width: e.width, lineDash: e.dash || undefined, lineCap: e.dash ? e.cap : 'round' }),
        fill: e.fill ? new ol.style.Fill({ color: e.fill }) : undefined,
      });
    }
    styleCache.set(key, s);
    return s;
  }

  const textCache = new Map();
  // ---- plots coloured by a value, kinds of plot, and places without a plot ----
  let shapesRef = {}, labelField = null;
  const scaleCache = new Map(), fillCache = new Map(), hatchCache = new Map();
  /**
   * The colour scale of one field: its own values decide the colours, also when the season says what to colour by
   * (a field's numbers are not stretched over the range of every field in the season). `plotsOnly` for the season's setting.
   */
  function scaleOfField(fieldId, by, plotsOnly = false) {
    const key = `f:${fieldId}:${by}:${plotsOnly}`;
    let sc = scaleCache.get(key);
    if (sc) return sc;
    const values = [];
    (shapesRef[fieldId] || []).forEach((layer, n) => { if (plotsOnly && ws.fields[fieldId]?.layers[n]?.kind !== 'plots') return; for (const f of layer.features || []) if (!f.removed) values.push(valueOf(f, by)); });
    sc = colourScale(values, by);
    scaleCache.set(key, sc);
    return sc;
  }
  // the selected shapes, drawn over everything else of the layers
  const pickedSource = new ol.source.Vector();
  const pickedLayer = new ol.layer.Vector({ source: pickedSource, zIndex: 8500, updateWhileInteracting: true, style: (f) => {
    const t = f.getGeometry().getType();
    if (t === 'Point') return new ol.style.Style({ image: new ol.style.Circle({ radius: 10, fill: new ol.style.Fill({ color: 'rgba(250,204,21,0.45)' }), stroke: new ol.style.Stroke({ color: '#ca8a04', width: 3 }) }) });
    // an outline in yellow on a dark casing, and no fill, so what lies under the selection keeps its own colour;
    // a whole layer of many shapes gets a thinner line, so a selected trial still reads as plots
    const many = pickedSource.getFeatures().length > 12;
    return [new ol.style.Style({ stroke: new ol.style.Stroke({ color: 'rgba(17,24,32,0.75)', width: many ? 3.5 : 6 }) }), new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#ffd400', width: many ? 1.6 : 3 }) })];
  } });
  map.addLayer(pickedLayer);

  // ---- moving the selected shapes by dragging one of them (only while their layer is open for changes) ----
  let movable = false, shapeDrag = null;      // shapeDrag: {start, pixel, moved, dx, dy}
  /** Is one of the marked shapes under this pixel? An area counts all over, not only on its edge. */
  function pickedAt(pixel, reach) {
    const c = map.getCoordinateFromPixel(pixel), res = map.getView().getResolution();
    if (!c || !res) return false;
    for (const f of pickedSource.getFeatures()) {
      const g = f.getGeometry();
      if (g.getType() === 'Polygon' && g.intersectsCoordinate(c)) return true;
      const q = g.getClosestPoint(c);
      if (Math.hypot(q[0] - c[0], q[1] - c[1]) <= reach * res) return true;
    }
    return false;
  }
  const dragBy = (dx, dy) => { for (const f of pickedSource.getFeatures()) f.getGeometry().translate(dx, dy); };
  /** The marked shapes can be dragged (true) or not. Dragging tells onShapesMoved(dx, dy) in the map's units when it ends. */
  function setMovable(on) { movable = !!on; if (!movable) cancelShapeDrag(); }
  /** Give a drag up: the marks go back to where the shapes are. */
  function cancelShapeDrag() {
    const d = shapeDrag;
    shapeDrag = null;
    if (d?.moved) dragBy(-d.dx, -d.dy);
  }
  map.addInteraction(new ol.interaction.Pointer({
    handleDownEvent(e) {
      if (!movable || mode || e.originalEvent?.button > 0 || e.originalEvent?.shiftKey || e.originalEvent?.ctrlKey || e.originalEvent?.metaKey) return false;
      if (frame && frameHit(e.pixel, 14)) return false;
      const touch = e.originalEvent?.pointerType === 'touch';
      if (!pickedAt(e.pixel, touch ? 18 : 8)) return false;
      shapeDrag = { start: e.coordinate, pixel: e.pixel, moved: false, dx: 0, dy: 0 };
      return true;
    },
    handleDragEvent(e) {
      const d = shapeDrag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.pixel[0] - d.pixel[0], e.pixel[1] - d.pixel[1]) < 6) return;      // a tap with a shaky hand is not a move
      d.moved = true;
      const dx = e.coordinate[0] - d.start[0], dy = e.coordinate[1] - d.start[1];
      dragBy(dx - d.dx, dy - d.dy);
      d.dx = dx; d.dy = dy;
      map.getTargetElement().style.cursor = 'grabbing';
    },
    handleUpEvent() {
      const d = shapeDrag;
      shapeDrag = null;
      if (!d) return false;
      map.getTargetElement().style.cursor = '';
      if (d.moved) cb.onShapesMoved?.(d.dx, d.dy);      // (the map sends no tap after a drag)
      return false;
    },
  }));
  map.on('pointermove', (e) => {
    if (!movable || mode || e.dragging || frame) return;
    map.getTargetElement().style.cursor = pickedAt(e.pixel, 8) ? 'move' : '';
  });

  // ---- Shift and drag: a box that selects the shapes of one layer (the layer the app names) ----
  {
    let boxRef = null;
    const box = new ol.interaction.DragBox({ className: 'selbox', condition: (e) => {
      if (mode || !ol.events.condition.shiftKeyOnly(e) || !ol.events.condition.mouseActionButton(e)) return false;
      boxRef = cb.onBoxLayer?.() || null;      // no layer to select in: Shift and drag zooms, as before
      return !!boxRef;
    } });
    box.on('boxend', () => {
      const v = boxRef && vectorLayers.get(`${boxRef.fieldId}:${boxRef.n}`), ex = box.getGeometry().getExtent(), rows = [];
      if (v) v.layer.getSource().forEachFeatureIntersectingExtent(ex, (f) => { rows.push(f.get('i')); });
      if (boxRef) cb.onBox?.({ fieldId: boxRef.fieldId, layer: boxRef.n, rows: rows.sort((a, b) => a - b) });
    });
    map.addInteraction(box);
  }
  /**
   * Mark shapes as selected. @param {{kind: string, coords: number[][], epsg: number}[]|null} list
   * @param {boolean} show bring them into view
   */
  function setPicked(list, show = false, cover = [0, 0, 0, 0]) {
    pickedSource.clear();
    for (const s of list || []) {
      const tf = transformer(s.epsg, zone);
      if (!tf) continue;
      const c = s.coords.map((p) => tf(p.slice()));
      pickedSource.addFeature(new ol.Feature(s.kind === 'plots' ? new ol.geom.Polygon([[...c, c[0]]]) : s.kind === 'points' || c.length === 1 ? new ol.geom.Point(c[0]) : new ol.geom.LineString(c)));
    }
    if (show && !pickedSource.isEmpty()) { const ex = ol.extent.buffer(pickedSource.getExtent(), 5); fit(ex, true, cover); }
  }
  // a calm double flash over shapes, to show which ones a click in the list meant; nothing stays marked
  const flashSource = new ol.source.Vector();
  const flashLayer = new ol.layer.Vector({ source: flashSource, zIndex: 8400, opacity: 0, updateWhileAnimating: true, updateWhileInteracting: true,
    style: [new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#ffffff', width: 6 }) }), new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#eab308', width: 3 }), fill: new ol.style.Fill({ color: 'rgba(250,204,21,0.35)' }), image: new ol.style.Circle({ radius: 9, fill: new ol.style.Fill({ color: 'rgba(250,204,21,0.5)' }), stroke: new ol.style.Stroke({ color: '#ca8a04', width: 3 }) }) })] });
  map.addLayer(flashLayer);
  let flashRun = 0, flashCount = 0;
  /** Flash shapes twice, softly, after the view has settled (about 1.8 s), then leave nothing behind. @param list as setPicked */
  function flash(list, delay = 380) {
    const run = ++flashRun;
    flashSource.clear(); flashLayer.setOpacity(0);
    for (const s of list || []) {
      const tf = transformer(s.epsg, zone);
      if (!tf) continue;
      const c = s.coords.map((p) => tf(p.slice()));
      flashSource.addFeature(new ol.Feature(s.kind === 'plots' ? new ol.geom.Polygon([[...c, c[0]]]) : s.kind === 'points' || c.length === 1 ? new ol.geom.Point(c[0]) : new ol.geom.LineString(c)));
    }
    if (flashSource.isEmpty()) return;
    flashCount++;
    const PULSE = 700, PULSES = 2, start = performance.now() + delay;
    const step = (now) => {
      if (run !== flashRun) return;
      const t = (now - start) / PULSE;
      if (t >= PULSES) { flashLayer.setOpacity(0); flashSource.clear(); return; }
      flashLayer.setOpacity(t < 0 ? 0 : 0.9 * Math.sin(Math.PI * (t % 1)) ** 2);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function fillStyle(g, colour) {
    const w = g.style.polygon.width, e = effectiveStyle(g, 'plots'), key = `${colour}:${w}:${e.dash || ''}`;
    let s = fillCache.get(key);
    if (!s) { s = new ol.style.Style({ stroke: new ol.style.Stroke({ color: labelHalo === '#ffffff' ? '#1f2933' : '#eef2f6', width: Math.max(1, w - 1), lineDash: e.dash || undefined, lineCap: e.dash ? e.cap : 'round' }), fill: new ol.style.Fill({ color: rgba(colour, 80) }) }); fillCache.set(key, s); }
    return s;
  }
  /** Diagonal lines over a plot that is not a research plot (a border or filler plot). */
  function hatchStyle(colour) {
    let s = hatchCache.get(colour);
    if (s) return s;
    const c = document.createElement('canvas'); c.width = c.height = 10;
    const x = c.getContext('2d');
    x.strokeStyle = colour; x.lineWidth = 2; x.beginPath(); x.moveTo(-2, 12); x.lineTo(12, -2); x.moveTo(-2, 2); x.lineTo(2, -2); x.moveTo(8, 12); x.lineTo(12, 8); x.stroke();
    s = new ol.style.Style({ fill: new ol.style.Fill({ color: x.createPattern(c, 'repeat') }) });
    hatchCache.set(colour, s);
    return s;
  }
  const removedStyle = new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#6b7280', width: 1.5, lineDash: [3, 5] }), fill: new ol.style.Fill({ color: 'rgba(255,255,255,0.01)' }) });
  /** Places without a plot are drawn (dashed) for this one trial, so they can be tapped; null: for none. */
  function setLabelField(fieldId) {
    if (fieldId === labelField) return;
    labelField = fieldId;
    for (const v of vectorLayers.values()) if (v.kind === 'plots') v.layer.changed();
  }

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
   * The checkered 50 cm squares under the points of a GCP layer, at their true size and turned with the field. They are
   * painted while the layer is drawn and are no features: nothing can tap, snap to, list, count, save or export them.
   */
  const targetStyles = [new ol.style.Style({ fill: new ol.style.Fill({ color: '#ffffff' }), stroke: new ol.style.Stroke({ color: '#111820', width: 1 }) }), new ol.style.Style({ fill: new ol.style.Fill({ color: '#111820' }) })];
  function drawTargets(layer, fieldId, n, fs, tf) {
    const plots = fs[ws.fields[fieldId].layers.findIndex((x) => x.kind === 'plots')]?.features, at = fs[n].features.map((f) => f.coords[0]), angle = fieldAngle(plots, at);
    const ring = (c) => { const r = c.map((p) => tf(p.slice())); return [...r, r[0]]; };
    const targets = at.map((p) => { const t = gcpTarget(p, angle); return { outline: new ol.geom.Polygon([ring(t.outline)]), dark: new ol.geom.MultiPolygon(t.dark.map((d) => [ring(d)])) }; });
    layer.set('targets', targets.map((t) => t.outline.getCoordinates()[0]), true);
    layer.on('prerender', (e) => { try {
      const g = ws.groups.find((x) => x.fields.includes(fieldId)), l = ws.fields[fieldId]?.layers[n];
      if (!g || !l || !g.types[switchFor(l)] || GCP_SIDE / e.frameState.viewState.resolution < 2) return;      // smaller than two pixels: only the point shows
      const v = ol.render.getVectorContext(e);
      for (const t of targets) if (ol.extent.intersects(t.outline.getExtent(), e.frameState.extent)) { v.setStyle(targetStyles[0]); v.drawGeometry(t.outline); v.setStyle(targetStyles[1]); v.drawGeometry(t.dark); }
    } catch (err) { drawError({ fieldId, n }, err); } });
  }

  /**
   * @param workspace current workspace
   * @param {Record<string, {features: object[]}[]>} shapes shapes per field id
   * @param {number} version changes whenever a style changes (clears cached styles)
   */
  function syncVectors(workspace, shapes, version) {
    ws = workspace; shapesRef = shapes; lastVersion = version;
    if (mode) mode.geom = null;        // what a point can catch on may have changed
    scaleCache.clear();
    const keep = new Set();
    const groups = ws.groups;
    groups.forEach((group, gi) => {
      for (const fieldId of group.fields) {
        const field = ws.fields[fieldId], fs = shapes[fieldId];
        if (!field || !fs) continue;
        field.layers.forEach((l, n) => { try {
          const key = `${fieldId}:${n}`;
          keep.add(key);
          let v = vectorLayers.get(key);
          // The same layer can come with other shapes: the master in the place of one's own copy, a workspace file, an undo.
          // What is on the map was made from the old ones, so it is made again.
          if (v && (v.from !== fs[n]?.features || v.epsg !== field.epsg || v.kind !== l.kind)) { map.removeLayer(v.layer); vectorLayers.delete(key); v = null; }
          if (!v) {
            if (!fs[n]) return;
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
            if (isGcpLayer(l)) drawTargets(layer, fieldId, n, fs, tf);
            v = { layer, fieldId, n, from: fs[n].features, epsg: field.epsg, kind: l.kind, labelRes: counted ? (side / counted) / LABEL_MIN_PX : Infinity, version: -1, groupId: '' };
            vectorLayers.set(key, v);
            map.addLayer(layer);
          }
          v.layer.setVisible(only ? only.has(fieldId) : layerVisible(ws, group, field, l) || (l.kind === 'plots' && group.visible && field.visible && group.types.labels && !field.off?.includes(n)));
          // seasons higher in the list lie on top; inside a season points lie over lines over plots, and of two layers of a kind the higher one in the list
          v.layer.setZIndex(1000 + (groups.length - gi) * 10 + KIND_ORDER[l.kind] + Math.max(0, 999 - group.fields.indexOf(fieldId)) / 1000);
          if (group.style.colorBy && l.kind === 'plots') v.layer.changed();      // the scale may have changed with another field's values
          // plots stay drawn for their labels when only the plots go off or on: the style has to be asked again
          const parts = `${group.types[switchFor(l)]}|${group.types.labels}`;
          if (v.parts !== parts) { v.parts = parts; v.layer.changed(); }
          if (v.version !== version || v.groupId !== group.id) {
            v.version = version; v.groupId = group.id;
            const feats = fs[n].features;
            v.layer.setStyle((feature, resolution) => { try {
              const g = ws.groups.find((x) => x.id === group.id);
              if (!g) return null;
              const i = feature.get('i'), out = [];
              const shapeOn = g.types[switchFor(l)];
              if (l.kind === 'labels') {
                if (!shapeOn) return null;
                const t = feats[i].label;
                return t ? textStyle(g, t) : null;
              }
              const feat = feats[i], fld = ws.fields[fieldId], fst = fld.style || {};
              let cc = layerColor(ws, g, fld);   // the layer's own colour, or its category's; null is the colour of its group
              if (fst.colorBy) cc = scaleOfField(fieldId, fst.colorBy).colourOf(valueOf(feat, fst.colorBy)) || cc;
              if (feat.color) cc = feat.color;      // one shape given a colour of its own
              if (l.kind === 'plots' && feat.removed) return labelField === fieldId ? removedStyle : null;
              if (shapeOn && l.kind === 'plots') {
                const by = fst.colorBy ? '' : g.style.colorBy, colour = by ? scaleOfField(fieldId, by, true).colourOf(valueOf(feat, by)) : null;
                out.push(colour ? fillStyle(g, colour) : styleFor(g, l.kind, version, cc));
                if (feat.category && feat.category !== 'research' && by !== 'category') out.push(hatchStyle(effectiveStyle(g, 'plots', cc).stroke));
              } else if (shapeOn) { const s = styleFor(g, l.kind, version, cc); if (s) out.push(s); }
              // text: plots by the season's setting or the layer's own; lines and points only when the layer asks for it
              if (g.types.labels && (l.kind === 'plots' ? resolution <= v.labelRes : !!fst.label)) {
                const t = labelText(fst.label ? { style: { label: { source: fst.label } } } : g, feats[i], i);
                if (t) out.push(textStyle(g, t));
              }
              return out.length ? out : null;
            } catch (err) { drawError({ fieldId, n }, err); return null; } });      // this shape is left out, the others are drawn
          }
        } catch (err) { drawError({ fieldId, n }, err); } });
      }
    });
    for (const [key, v] of vectorLayers) if (!keep.has(key)) { map.removeLayer(v.layer); vectorLayers.delete(key); }
  }

  // Shapes far from the rest (at 0, 0, in degrees, or just lost) would make a zoom show half the world:
  // they are left out, and what was left out is kept for the app to tell the user.
  let leftOut = { count: 0, fields: [], farthest: 0 };
  function soundExtent(list) {
    const centres = [], owner = [], boxes = [];
    for (const v of list) for (const f of v.layer.getSource().getFeatures()) { const b = f.getGeometry().getExtent(); boxes.push(b); centres.push(ol.extent.getCenter(b)); owner.push(v.fieldId); }
    const r = farFrom(centres), far = new Set(r.far), ex = ol.extent.createEmpty();
    boxes.forEach((b, i) => { if (!far.has(i)) ol.extent.extend(ex, b); });
    leftOut = { count: far.size, fields: [...new Set(r.far.map((i) => owner[i]))], farthest: r.far.reduce((a, i) => Math.max(a, r.distance[i]), 0) };
    return ex;
  }
  /** The extent of one field, or of several ([ids]), without shapes that lie far from the rest. */
  function fieldExtent(fieldId) {
    const ids = new Set(Array.isArray(fieldId) ? fieldId : [fieldId]);
    const ex = soundExtent([...vectorLayers.values()].filter((v) => ids.has(v.fieldId)));
    return ol.extent.isEmpty(ex) ? null : ex;
  }
  function imageExtent(id) {
    const layer = imageLayers.get(id);
    if (!layer) return null;
    return ol.proj.transformExtent(layer.get('extentNative'), projCode(layer.get('epsg')), projCode(zone));
  }
  function allExtent() {
    const ex = ol.extent.createEmpty();
    ol.extent.extend(ex, soundExtent([...vectorLayers.values()].filter((v) => v.layer.getVisible())));
    for (const id of imageLayers.keys()) if (imageLayers.get(id).getVisible()) ol.extent.extend(ex, imageExtent(id));
    return ol.extent.isEmpty(ex) ? null : ex;
  }
  /** @param {number[]} cover pixels of the map hidden under a sheet: [top, right, bottom, left] */
  function fit(extent, animate = true, cover = [0, 0, 0, 0]) {
    if (!extent) return;
    const size = map.getSize() || [800, 600], pad = Math.round(Math.min(size[0], size[1]) * 0.08);
    map.getView().cancelAnimations();      // of two zooms in a row the last one counts
    map.getView().fit(extent, { padding: cover.map((c) => c + pad), duration: animate ? 350 : 0, maxZoom: 28 });
  }

  return {
    map, flash, flashes: () => flashCount, syncKept, keptShown: () => [...keptPics.keys()], setOnly, getOnly: () => (only ? [...only] : null), setZone, setBackground, setPosition, setPicked, setScope, setMovable, cancelShapeDrag, syncImages, syncVectors, fit, fieldExtent, imageExtent, allExtent, setFrame, cancelDrag, setLabelField, syncGuides, startDraw, startPick, startPoint, stopMode, startShape, shapeFinish, shapeUndo, setSnap, getSnap: () => ({ ...snapOpts }),
    /** Forget the drawn shapes of one field, so the next syncVectors builds them again (a trial was moved or changed). */
    dropField(fieldId) { for (const [key, v] of vectorLayers) if (v.fieldId === fieldId) { map.removeLayer(v.layer); vectorLayers.delete(key); } },
    viewCenter: () => map.getView().getCenter(),
    /** What the map shows now, in web mercator: [minX, minY, maxX, maxY], or null before the map has a size. */
    fit3857: (ex) => fit(ol.proj.transformExtent(ex, 'EPSG:3857', map.getView().getProjection())),
    viewExtent3857: () => { const size = map.getSize(); return size && size[0] && size[1] ? ol.proj.transformExtent(map.getView().calculateExtent(size), map.getView().getProjection(), 'EPSG:3857') : null; },
    /** Keep a point in the middle of the map; from far out, come close enough to see plots. */
    centerOn(p) { const v = map.getView(); if (!(v.getResolution() <= 2)) v.setResolution(0.25); v.setCenter(p); },
    /** The fields with a shape layer shown on the map now. */
    shownFields() { const out = new Set(); for (const v of vectorLayers.values()) if (v.layer.getVisible()) out.add(v.fieldId); return out; },
    /** Call fn() whenever the view stops moving; returns a function that stops it. */
    onMoveEnd(fn) { const k = map.on('moveend', fn); return () => ol.Observable.unByKey(k); },
    /** The width and height of the map on screen in metres. */
    viewSize: () => { const s = map.getSize() || [0, 0], r = map.getView().getResolution() || 0; return [s[0] * r, s[1] * r]; },
    /**
     * Draw the map of the ground `ground` (w × h metres) around `center` at px screen pixels, for printing.
     * The picture has the screen's pixel ratio (at most 4000 pixels a side). The map on screen is resized for a moment and put back.
     * @returns {Promise<HTMLCanvasElement>}
     */
    renderAt({ center, ground, px }) {
      return new Promise((resolve, reject) => {
        const el = map.getTargetElement(), view = map.getView(), ratio = Math.min(window.devicePixelRatio || 1, 4000 / Math.max(...px));
        const was = { width: el.style.width, height: el.style.height, position: el.style.position, center: view.getCenter(), res: view.getResolution(), marks: markSource.getFeatures() };
        const css = px, size = [Math.round(px[0] * ratio), Math.round(px[1] * ratio)];
        const done = () => {
          clearTimeout(timer);
          try {
            const out = document.createElement('canvas');
            out.width = size[0]; out.height = size[1];
            const ctx = out.getContext('2d');
            ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size[0], size[1]);
            for (const c of map.getViewport().querySelectorAll('.ol-layer canvas, canvas.ol-layer')) {
              if (!(c.width > 0)) continue;
              const op = c.parentNode.style.opacity || c.style.opacity;
              ctx.globalAlpha = op === '' ? 1 : Number(op);
              const t = c.style.transform, m = t && t.match(/^matrix\(([^(]*)\)$/) ? t.match(/^matrix\(([^(]*)\)$/)[1].split(',').map(Number) : [parseFloat(c.style.width) / c.width, 0, 0, parseFloat(c.style.height) / c.height, 0, 0];
              ctx.setTransform(...m.map((v) => v * ratio));      // the matrix takes the layer's pixels to screen pixels
              const bg = c.parentNode.style.backgroundColor;
              if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
              ctx.drawImage(c, 0, 0);
            }
            ctx.globalAlpha = 1; ctx.setTransform(1, 0, 0, 1, 0, 0);
            resolve(out);
          } catch (err) { reject(err); } finally {
            el.style.width = was.width; el.style.height = was.height; el.style.position = was.position;
            map.updateSize(); view.setResolution(was.res); view.setCenter(was.center);
            markSource.clear(); markSource.addFeatures(was.marks);
          }
        };
        const timer = setTimeout(done, 20000);      // tiles that never come must not hold the print back
        markSource.clear();      // the frame shown while choosing is not printed
        // a frame of the old size may still be on its way: wait for one of the new size
        const ready = () => {
          const sz = map.getSize();
          if (!sz || Math.abs(sz[0] - css[0]) > 1 || Math.abs(sz[1] - css[1]) > 1 || Math.abs(view.getResolution() - ground[0] / css[0]) > 1e-9) { map.once('rendercomplete', ready); map.render(); return; }
          done();
        };
        el.style.width = `${css[0]}px`; el.style.height = `${css[1]}px`;
        map.updateSize();
        view.setResolution(ground[0] / css[0]);
        view.setCenter(center);
        map.once('rendercomplete', ready);
        map.renderSync();
      });
    },
    setMarks: (list) => setMarks(list), setKept, kept: () => keptSource.getFeatures().length, marks: () => markSource.getFeatures().length, syncNotes, notes: () => noteSource.getFeatures().length,
    /** The points of the shape being drawn, in the map's zone. */
    shapePoints: () => (mode?.kind === 'shape' ? mode.pts.map((p) => p.slice()) : []),
    /** Move the view so this place is in the middle, close enough to see plots. */
    goTo(coord) { map.getView().cancelAnimations(); map.getView().setCenter(coord); if (map.getView().getResolution() > 0.5) map.getView().setResolution(0.25); },
    /** Where a place (in the zone's metres) is on screen, in pixels from the map's corner. */
    pixelOf: (coord) => map.getPixelFromCoordinate(coord),
    setLabelHalo(color) { if (color !== labelHalo) { labelHalo = color; styleCache.clear(); textCache.clear(); fillCache.clear(); } },
    getZone: () => zone,
    /** What the last fieldExtent or allExtent left out as far away: {count, fields, farthest in metres}. */
    leftOut: () => leftOut,
    /** For checks: what is drawn now. */
    debug: () => ({
      zone, failed: [...failed], background: background.getVisible(), guides: guideSource.getFeatures().length, mode: mode ? mode.kind + (mode.a ? ':2' : '') + (mode.pts ? ':' + mode.pts.length : '') : null, frame: frame ? { pivot: frame.pivot, corners: frame.corners, locked: !!frame.locked, dragging: !!drag, start: frame.start || null, turnAt: frame.turnAt ? frame.turnAt.at : null } : null,
      here: hereSource.getFeatures().map((f) => f.get('what')), picked: pickedSource.getFeatures().length, scope: scope ? `${scope.fieldId}:${scope.n}` : null, movable,
      images: [...imageLayers].map(([id, l]) => ({ id, visible: l.getVisible(), opacity: l.getOpacity(), z: l.getZIndex() })), tiles: { ...stats },
      vectors: [...vectorLayers].map(([key, v]) => ({ key, kind: v.kind, visible: v.layer.getVisible(), z: v.layer.getZIndex(), n: v.layer.getSource().getFeatures().length })),
    }),
  };
}
