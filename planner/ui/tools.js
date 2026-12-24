// Tools on the map: measuring, coordinates, and moving a picture that sits a little off.
// The numbers and their text are in ../measure.js; the taps are taken by ../mapview.js.

import { tx } from '../../mgis2x/i18n.js';
import { dock } from './dock.js';
import { $, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { transformer, zoneName } from '../crs.js';
import { SNAP_NAMES } from '../snapping.js';
import * as U from '../measure.js';
import * as G from '../geometry.js';
import * as B from '../budget.js';
import { ringArea } from '../drawing.js';
import { latestSeason } from '../model.js';

/** @param app {{S, store, mapview, toast, ask, closeLayerSheet, snapSheet, saveImage}} */
export function setupTools(app) {
  const { S, mapview, toast, ask } = app;
  const bar = h('div', { class: 'modebar drawbar', id: 'toolbar', hidden: true, role: 'status' });
  document.body.append(bar);
  let running = '';      // the tool that has the map now

  function show(text, buttons = []) {
    bar.replaceChildren(...[h('span', { id: 'toolbar-text' }, text), ...buttons,
      h('button', { class: 'btn small', id: 'tool-done', onclick: () => stop() }, tx('Done'))].filter(Boolean));
    bar.hidden = false;
    $('#empty')?.setAttribute('hidden', '');
  }
  const snapButton = () => h('button', { class: 'btn small', id: 'tool-snap', title: tx('What the point catches on'), onclick: () => app.snapSheet() }, tx('Snap…'));
  /** The measure buttons on the map show which of them is on. */
  function pressed(which = '') {
    for (const [id, key] of [['btn-distance', 'distance'], ['btn-area', 'area'], ['btn-coords', 'coordinates']]) $(`#${id}`)?.setAttribute('aria-pressed', String(key === which));
  }
  function stop() {
    running = '';
    pressed();
    mapview.stopMode();
    mapview.setMarks([]);
    bar.hidden = true;
    if (typeof keep === 'function') keep(measured);       // the measurements stay, with a way to clear them
  }
  const begin = (name) => { app.closeLayerSheet(); stop(); running = name; };
  const gaveUp = () => { if (running) { running = ''; pressed(); bar.hidden = true; mapview.setMarks([]); keep(measured); } };      // another tool or mode took the map
  // looked at before a sheet takes the key: Escape with a sheet open closes only the sheet
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !bar.hidden && !document.querySelector('.sheet')) stop(); }, true);

  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast(tx('Copied.')); } catch { toast(tx('This browser did not allow copying. Select the text and copy it by hand.'), 'warn'); } };

  // finished measurements: they stay on the map, also after Done and while other work goes on, until cleared
  let measured = [];
  const chip = h('div', { class: 'measurechip', id: 'measure-chip', hidden: true });
  document.body.append(chip);
  function keep(list) {
    measured = list;
    mapview.setKept(measured);
    chip.hidden = !measured.length || running === 'measure' || running === 'coordinates';
    chip.replaceChildren(h('span', {}, tx`${measured.length} measurement${measured.length === 1 ? '' : 's'} on the map`),
      h('button', { class: 'btn small', id: 'measure-more', title: tx('Measure more'), onclick: () => measure(measured.at(-1)?.kind === 'area') }, tx('More')),
      h('button', { class: 'btn small', id: 'measure-clear', title: tx('Take the measurements off the map'), onclick: () => keep([]) }, tx('Clear')));
  }
  const clearMeasured = () => keep([]);

  /**
   * Measure along tapped points; with `area` the ground they enclose as well. A right click (or Finish) ends one measurement
   * at the last point; the tool stays on for the next, and every finished one stays on the map until cleared.
   */
  function measure(area = false) {
    begin('measure');
    chip.hidden = true;
    let last = '';
    const kindButtons = () => [
      h('button', { class: `btn small${area ? '' : ' primary'}`, id: 'tool-line', 'aria-pressed': String(!area), onclick: () => { area = false; start(); } }, tx('Distance')),
      h('button', { class: `btn small${area ? ' primary' : ''}`, id: 'tool-area', 'aria-pressed': String(area), onclick: () => { area = true; start(); } }, tx('Area'))];
    const start = () => {
      mapview.setMarks([]);
      pressed(area ? 'area' : 'distance');
      const tell = (n, kind) => {
        const pts = mapview.shapePoints(), caught = n && SNAP_NAMES[kind] ? tx`Caught: ${SNAP_NAMES[kind]}. ` : '';
        show(n === 0 ? tx`${last ? tx`Measured: ${last}. ` : ''}Measure ${area ? tx('an area: tap its corners') : tx('a distance: tap its points')}; a right click ends it.` : `${caught}${U.measureLine(pts, area)}${n === 1 ? tx(' Tap the next point.') : tx(' Right click or Finish ends it.')}`, [
          ...(n ? [] : kindButtons()),
          snapButton(),
          n ? h('button', { class: 'btn small', id: 'tool-undo', onclick: () => mapview.shapeUndo() }, tx('Undo')) : null,
          n >= (area ? 3 : 2) ? h('button', { class: 'btn small primary', id: 'tool-finish', onclick: () => mapview.shapeFinish() }, tx('Finish')) : null,
          !n && last ? h('button', { class: 'btn small', id: 'tool-copy', onclick: () => copy(last) }, tx('Copy')) : null,
          !n && measured.length ? h('button', { class: 'btn small', id: 'tool-clear', title: tx('Take the measurements off the map'), onclick: () => { keep([]); last = ''; tell(0, ''); } }, tx`Clear ${measured.length}`) : null]);
      };
      tell(0, '');
      mapview.startShape({ kind: area ? 'plots' : 'lines', onChange: (n, _s, kind) => tell(n, kind), onCancel: gaveUp,
        onDone: (pts) => {
          const m = U.measure(pts, area), text = area ? tx`${U.areaText(m.area)}, ${U.lengthText(m.around)} around` : U.lengthText(m.length);
          last = `${text}${!area && pts.length === 2 ? tx`, direction ${Math.round(m.last.bearing)}° (${U.compass(m.last.bearing)})` : ''}`;
          keep([...measured, { kind: area ? 'area' : 'line', coords: pts, text: area ? U.areaText(m.area).split(' (')[0] : text }]);
          running = 'measure';
          start();          // the tool stays on: the next tap starts the next measurement
        } });
    };
    start();
  }

  /** Both ways of writing a place: metres in the map's zone, and degrees. */
  function placeTexts(p) {
    const zone = S().ws.zone, toLL = zone ? transformer(zone, 4326) : null, ll = toLL ? toLL(p.slice()) : null;
    return { metres: U.metresText(p[0], p[1]), degrees: ll ? U.degreesText(ll[1], ll[0]) : '', zone: zone ? `${zoneName(zone)} (EPSG ${zone})` : '' };
  }
  function placeSheet(p, title = tx('Coordinates'), extra = []) {
    const t = placeTexts(p);
    const row = (label, text, id) => h('div', { class: 'field' }, h('div', { class: 'lab' }, label), h('div', { class: 'row' }, h('code', { id, class: 'grow', style: 'user-select: all' }, text), h('button', { class: 'btn small', id: `${id}-copy`, onclick: () => copy(text) }, tx('Copy'))));
    return openSheet({ title, body: [
      t.degrees ? row(tx('Latitude, longitude (degrees, WGS 84)'), t.degrees, 'co-degrees') : null,
      row(tx`East, north in metres${t.zone ? `, ${t.zone}` : ''}`, t.metres, 'co-metres'),
      h('p', { class: 'muted' }, tx('The place stays marked on the map until the measurements are cleared.')),
      ...extra,
    ].filter(Boolean) });
  }

  /** A measurement left on the map was tapped: what it says, to copy, or to take away. */
  function markSheet(i) {
    const m = measured[i];
    if (!m) return;
    let sheet = null;
    const removeBtn = h('button', { class: 'btn small', id: 'mark-remove', onclick: () => { sheet?.close(); keep(measured.filter((_, k) => k !== i)); } }, tx('Take this one away'));
    if (m.kind === 'point') { sheet = placeSheet(m.coords, tx('Marked point'), [h('div', { class: 'row' }, removeBtn)]); return; }
    const r = U.measure(m.coords, m.kind === 'area');
    const lines = m.kind === 'area' ? [[tx('Area'), U.areaText(r.area)], [tx('Around'), U.lengthText(r.around)], [tx('Corners'), String(m.coords.length)]]
      : [[tx('Length'), U.lengthText(r.length)], [tx('Points'), String(m.coords.length)], ...(r.last ? [[tx('Last piece'), tx`${U.lengthText(r.last.length)}, direction ${Math.round(r.last.bearing)}° (${U.compass(r.last.bearing)})`]] : [])];
    const text = lines.map(([k, v]) => `${k}: ${v}`).join('\n');
    sheet = openSheet({ title: m.kind === 'area' ? tx('Measured area') : tx('Measured distance'), body: [
      h('table', { class: 'kv', id: 'mark-facts' }, lines.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)))),
      h('div', { class: 'row' }, h('button', { class: 'btn small primary', id: 'mark-copy', onclick: () => copy(text) }, tx('Copy')),
        h('button', { class: 'btn small', id: 'mark-points', onclick: () => copy(m.coords.map((p) => U.metresText(p[0], p[1])).join('\n')) }, tx('Copy the points')),
        removeBtn)] });
  }

  /** Tap a point and read where it is. */
  function coordinates() {
    begin('coordinates');
    pressed('coordinates');
    // every tapped point stays marked; the tool stays on for the next until Done, and Done keeps the marks
    let lastP = null;
    const start = () => {
      const t = lastP ? placeTexts(lastP) : null;
      show(t ? tx`${t.degrees ? `${t.degrees}. ` : ''}${t.metres}. Tap the next point.` : tx('Coordinates: tap points. Each stays marked; it catches on corners, ends and lines.'), [snapButton(),
        lastP ? h('button', { class: 'btn small', id: 'tool-details', onclick: () => placeSheet(lastP) }, tx('Copy…')) : null,
        measured.length ? h('button', { class: 'btn small', id: 'tool-clear', title: tx('Take the measurements off the map'), onclick: () => { keep([]); lastP = null; start(); } }, tx`Clear ${measured.length}`) : null].filter(Boolean));
      mapview.startShape({ kind: 'points', onCancel: gaveUp, onDone: (pts) => {
        const p = pts[0], tt = placeTexts(p);
        lastP = p;
        keep([...measured, { kind: 'point', coords: p, text: tt.degrees || tt.metres }]);
        running = 'coordinates';
        start();
      } });
    };
    start();
  }

  /** Type coordinates and see where they are. */
  function goTo() {
    const zone = S().ws.zone;
    if (!zone) { toast(tx('Add a layer or a picture first: the map takes its coordinate system from it.'), 'warn'); return; }
    const input = h('input', { class: 'textfield', type: 'text', id: 'goto-input', inputmode: 'text', placeholder: '59.6615, 10.7790', 'aria-label': tx('Coordinates') });
    const note = h('p', { class: 'muted', id: 'goto-note' }, tx`Latitude and longitude in degrees, or east and north in metres in ${zoneName(zone)}. A copied pair from a map or a GPS works as it is.`);
    const go = () => {
      const c = U.parseCoordinates(input.value);
      if (!c) { note.textContent = tx('These are not two coordinates. Write for example 59.6615, 10.7790 or 600123 6612345.'); note.classList.add('warnline'); return; }
      const tf = c.kind === 'degrees' ? transformer(4326, zone) : null, p = c.kind === 'degrees' ? tf([c.lon, c.lat]) : [c.x, c.y];
      if (!p || !p.every(Number.isFinite)) { note.textContent = tx('This place cannot be shown in the map\'s coordinate system.'); return; }
      sheet.close();
      begin('goto');
      const t = placeTexts(p);
      mapview.goTo(p);
      mapview.setMarks([{ kind: 'point', coords: p, text: t.degrees || t.metres }]);
      show(tx`Here: ${t.degrees ? `${t.degrees}. ` : ''}${t.metres}.`, [h('button', { class: 'btn small', id: 'tool-details', onclick: () => placeSheet(p) }, tx('Copy…'))]);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });      // without this the key would also press the button the focus goes back to
    const sheet = openSheet({ title: tx('Go to coordinates'), body: [input, note], foot: h('button', { class: 'btn primary', id: 'goto-go', onclick: go }, tx('Show on the map')) });
    setTimeout(() => input.focus(), 50);
  }

  /**
   * Move a picture that sits a little off: tap a spot on the picture, then where that spot really is.
   * The file is not changed; the move is kept with the picture in this browser and in a backup.
   */
  function shiftImage(id) {
    const rec = S().images.find((r) => r.id === id);
    if (!rec?.geo) return;
    const zone = S().ws.zone, tf = transformer(zone, rec.geo.epsg);
    if (!zone || !tf) { toast(tx('This picture cannot be moved here: its coordinate system is not known to the map.'), 'warn'); return; }
    begin('shift');
    show(tx`Move "${rec.name}": tap a spot you recognise on the picture, for example a plot corner as the picture shows it.`, [snapButton()]);
    mapview.startDraw({ onCancel: gaveUp,
      onStage: () => show(tx('Now tap where that spot really is, for example the same corner of the plot layer. It catches on corners.'), [snapButton()]),
      onDone: async (a, b) => {
        running = ''; bar.hidden = true;
        const pa = tf(a.slice()), pb = tf(b.slice()), was = rec.shift || [0, 0], shift = [was[0] + pb[0] - pa[0], was[1] + pb[1] - pa[1]];
        const metres = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (metres < 0.005) { toast(tx('The two taps are on the same spot: the picture stays where it is.')); return; }
        await app.patchImage(id, { shift });
        toast(tx`Moved "${rec.name}" by ${U.lengthText(metres)} towards ${U.compass(U.bearing(a, b))}. Its menu has "Put it back where the file says".`);
      } });
  }
  async function unshiftImage(id) {
    await app.patchImage(id, { shift: null });
    toast(tx('The picture is back where its file says.'));
  }

  const numberField = (label, id, value, hint = '') => h('div', { class: 'field' }, h('label', { class: 'lab', for: id }, label),
    h('input', { class: 'textfield', type: 'text', inputmode: 'decimal', id, value: String(value), 'aria-label': label }), hint ? h('div', { class: 'muted' }, hint) : null);
  const num = (id) => { const t = String($(`#${id}`)?.value ?? '').trim().replace(',', '.'); return t === '' ? 0 : Number(t); };
  const plural = (n, one) => tx`${n} ${one}${n === 1 ? '' : 's'}`;

  /** Which other shapes come into a zone. */
  function inZone(zone, skipField) {
    return app.zoneShapes({ visibleOnly: true, skipField }).filter((x) => (x.kind === 'points' ? G.pointInRing(x.coords[0], zone)
      : G.against(x.coords, zone, x.kind === 'plots') !== 'outside' || (x.kind === 'plots' && x.coords.length >= 3 && G.pointInRing(zone[0], x.coords))));
  }

  /**
   * A zone of a chosen width around shapes, and what comes into it.
   * @param {{kind, coords}[]} list shapes in the map's zone @param {string} what its name in words @param skipField a layer not to count
   */
  function buffer(list, what, skipField = null) {
    const go = () => {
      const d = num('buf-width');
      if (!(d > 0)) { $('#buf-note').textContent = tx('Give the width in metres, more than 0.'); return; }
      const zone = G.bufferOf(list, d);
      if (!zone) { $('#buf-note').textContent = tx('No zone can be made around this.'); return; }
      sheet.close();
      begin('buffer');
      const found = inZone(zone, skipField), byLayer = new Map();
      for (const x of found) byLayer.set(x.fieldId, (byLayer.get(x.fieldId) || { name: x.fieldName, season: x.season, n: 0 })), byLayer.get(x.fieldId).n++;
      mapview.setMarks([{ kind: 'area', coords: zone, text: `${U.lengthText(d).replace(/\.0+ m$/, ' m')} zone`, dash: true },
        ...found.slice(0, 400).map((x) => ({ kind: x.kind === 'plots' ? 'area' : x.kind === 'points' ? 'point' : 'line', coords: x.kind === 'points' ? x.coords[0] : x.coords, color: '#dc2626' }))]);
      show(tx`${U.lengthText(d)} around ${what}: ${found.length ? tx`${plural(found.length, 'shape')} of ${plural(byLayer.size, tx('other layer'))} come${found.length === 1 ? 's' : ''} into it (red).` : tx('nothing else comes into it.')}`, [
        found.length ? h('button', { class: 'btn small', id: 'buf-list', onclick: () => openSheet({ title: tx('In the zone'), body: h('div', {}, [...byLayer.values()].map((x) => h('div', { class: 'choice' }, h('span', {}, h('div', {}, x.name), h('div', { class: 'sub' }, `${x.season} · ${plural(x.n, 'shape')}`))))) }) }, tx('List…')) : null,
        h('button', { class: 'btn small', id: 'buf-keep', onclick: () => app.keepArea(zone, tx`Zone ${d} m`) }, tx('Keep as an area…'))]);
    };
    const sheet = openSheet({ title: tx`Zone around ${what}`, body: [numberField(tx('Width of the zone, metres'), 'buf-width', 5), h('p', { class: 'muted', id: 'buf-note' }, tx('The zone is drawn on the map, and the shapes of other layers that come into it are marked. Use it to check the distance to a neighbour, a ditch or a road.'))],
      foot: h('button', { class: 'btn primary', id: 'buf-go', onclick: go }, tx('Show the zone')) });
    $('#buf-width').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  }

  /** Plots of a season that overlap each other, or lie over the field outline. */
  async function overlaps(groupId = null) {
    const ws = S().ws, seasons = ws.groups.filter((g) => g.fields.length);
    if (!seasons.length) { toast(tx('There are no plots to check yet.')); return; }
    let gid = groupId;
    if (!gid) {
      const latest = latestSeason(ws);
      gid = await ask(tx('Check which season?'), seasons.map((g) => ({ key: g.id, label: g.name, sub: g.id === latest?.id ? tx('The latest season') : '' })), latest?.id || '');
      if (!gid) return;
    }
    const g = ws.groups.find((x) => x.id === gid), plots = app.zoneShapes({ groupIds: [gid], kinds: ['plots'] }).filter((x) => x.coords.length >= 3);
    const items = plots.map((x, k) => ({ key: k, ring: x.coords }));
    const found = G.findOverlaps(items, 0.01);
    const outline = app.outlineRing(), off = outline ? plots.map((x, k) => ({ k, where: G.against(x.coords, outline) })).filter((x) => x.where !== 'inside') : [];
    const name = (x) => `${x.label || 'plot'} (${x.fieldName})`;
    begin('overlaps');
    const marks = [
      ...found.slice(0, 300).map((o) => { const a = plots[o.a].coords, b = plots[o.b].coords, part = G.isConvex(b) ? G.clipConvex(a, b) : b; return { kind: 'area', coords: part, color: '#dc2626' }; }),
      ...off.slice(0, 300).map((x) => ({ kind: 'area', coords: plots[x.k].coords, color: x.where === 'outside' ? '#7c3aed' : '#ea580c' })),
    ];
    mapview.setMarks(marks);
    const crossing = off.filter((x) => x.where === 'crossing').length, outside = off.length - crossing;
    const text = tx`${g.name}: ${plural(plots.length, 'plot')} checked. ${found.length ? tx`${plural(found.length, 'overlap')} (red).` : tx('No plots overlap.')}${outline ? ` ${crossing ? tx`${plural(crossing, 'plot')} cross the field outline (orange). ` : ''}${outside ? tx`${plural(outside, 'plot')} lie outside it (purple).` : crossing ? '' : tx('All lie inside the field outline.')}` : ''}`;
    const list = () => openSheet({ title: tx('What the check found'), body: h('div', { id: 'ov-list' },
      !outline ? h('p', { class: 'muted' }, tx('No field outline is set, so plots were not checked against one. Tap the field\'s shape and choose "This is the field outline" to add that check.')) : null,
      found.length ? h('h3', { class: 'lab' }, tx('Overlaps')) : null,
      ...found.slice(0, 100).map((o) => h('button', { class: 'choice', onclick: () => { mapview.fit(G.convexHull([...plots[o.a].coords, ...plots[o.b].coords]).reduce((e, p) => [Math.min(e[0], p[0]), Math.min(e[1], p[1]), Math.max(e[2], p[0]), Math.max(e[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity])); } },
        h('span', {}, h('div', {}, tx`${name(plots[o.a])} and ${name(plots[o.b])}`), h('div', { class: 'sub' }, tx`${o.area < 1 ? o.area.toFixed(2) : o.area.toFixed(1)} m² overlap: tap to see`)))),
      off.length ? h('h3', { class: 'lab' }, tx('Against the field outline')) : null,
      ...off.slice(0, 100).map((x) => h('button', { class: 'choice', onclick: () => { const c = plots[x.k].coords; mapview.fit([Math.min(...c.map((p) => p[0])) - 5, Math.min(...c.map((p) => p[1])) - 5, Math.max(...c.map((p) => p[0])) + 5, Math.max(...c.map((p) => p[1])) + 5]); } },
        h('span', {}, h('div', {}, name(plots[x.k])), h('div', { class: 'sub' }, x.where === 'outside' ? tx('Outside the field outline') : tx('Crosses the field outline'))))),
      found.length > 100 || off.length > 100 ? h('p', { class: 'muted' }, tx('The first 100 of each are listed.')) : null) });
    show(text, [found.length || off.length || !outline ? h('button', { class: 'btn small', id: 'ov-open', onclick: list }, tx('List…')) : null]);
  }

  /** How many plots of a size fit in an area. */
  async function budget() {
    const outline = app.outlineRing();
    const how = await ask(tx('How many plots fit: where?'), [
      { key: 'rect', label: tx('In a rectangle: three taps'), sub: tx('Tap two corners along one side, then a point on the side across from it') },
      ...(outline ? [{ key: 'outline', label: tx('In the field outline') }] : []),
      { key: 'draw', label: tx('In an area I draw'), sub: tx('Tap every corner') }]);
    if (!how) return;
    const withArea = (ring, side = null) => {
      let align = 'best';
      const alignRow = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Line the plots up'), id: 'bu-align' }, [['best', tx('Best fit')], ['first', side ? tx('Against the first side') : tx('Against the longest side')], ['second', tx('Against the side across')]].map(([k, label]) =>
        h('button', { class: 'chip', role: 'radio', 'data-key': k, 'aria-checked': String(k === align), onclick: () => { align = k; alignRow.querySelectorAll('[data-key]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.key === k))); go(); } }, label)));
      const go = () => {
        const o = { length: num('bu-length'), width: num('bu-width'), gapAlong: num('bu-gap-along'), gapAcross: num('bu-gap-across'), headland: num('bu-headland'), turn: $('#bu-turn').getAttribute('aria-pressed') === 'true', align, ...(side ? { side } : {}) };
        const r = B.plotsThatFit(ring, o);
        if (r.problem) { $('#bu-result').textContent = r.problem; return; }
        $('#bu-result').textContent = tx`${plural(r.count, 'plot')}: ${plural(r.columns, 'column')} of up to ${r.longest}. Under plots ${U.areaText(r.sown)} of ${U.areaText(r.area)} (${Math.round(r.share * 100)} %).`;
        mapview.setMarks([{ kind: 'area', coords: ring, dash: true, color: '#2563eb' }, ...r.plots.slice(0, 3000).map((p) => ({ kind: 'area', coords: p, color: '#16a34a' }))]);
      };
      const turn = h('button', { class: 'chip', id: 'bu-turn', 'aria-pressed': 'false', onclick: () => { turn.setAttribute('aria-pressed', String(turn.getAttribute('aria-pressed') !== 'true')); go(); } }, side ? tx('Columns across the first side') : tx('Columns across the longest side'));
      const sheet = openSheet({ title: tx('How many plots fit'), onClose: () => {}, body: [
        h('p', { class: 'muted' }, tx`The area is ${U.areaText(Math.abs(ringArea(ring)))}. Plots go in columns along ${side ? tx('the first side you tapped') : tx('its longest side')}, kept whole inside it.`),
        h('div', { class: 'grid2' }, numberField(tx('Plot length, m'), 'bu-length', 8), numberField(tx('Plot width, m'), 'bu-width', 1.5), numberField(tx('Gap between plots in a column, m'), 'bu-gap-along', 0.5), numberField(tx('Gap between columns, m'), 'bu-gap-across', 0), numberField(tx('Headland along the edge, m'), 'bu-headland', 0)),
        h('div', { class: 'seg' }, turn), alignRow,
        h('p', { id: 'bu-result', class: 'result' }, '')], foot: h('button', { class: 'btn primary', id: 'bu-go', onclick: go }, tx('Count')) });
      dock(sheet);      // the map stays in view above it
      sheet.body.style.overflow = 'auto';
      for (const el of sheet.body.querySelectorAll('input')) el.addEventListener('change', go);
      begin('budget');
      show(tx('How many plots fit: the plots are drawn in green.'), []);
      go();
    };
    if (how === 'outline') { withArea(outline); return; }
    begin('budget');
    if (how === 'rect') {
      const tellR = (n) => show([tx('How many plots fit: tap the first corner of one side.'), tx('Tap the other end of that side.'), tx('Tap a point on the side across: that sets the width.')][Math.min(n, 2)], [snapButton(),
        n ? h('button', { class: 'btn small', id: 'tool-undo', onclick: () => mapview.shapeUndo() }, tx('Undo')) : null]);
      tellR(0);
      mapview.startShape({ kind: 'plots', onChange: (n) => { if (n >= 3) setTimeout(() => mapview.shapeFinish(), 0); else tellR(n); }, onCancel: gaveUp,
        onDone: (pts) => { const r = B.rectFrom3(pts[0], pts[1], pts[2]); if (!r) { show(tx('Those taps make no rectangle: the three points lie on one line. Try again.'), []); return; } withArea(r, [pts[0], pts[1]]); } });
      return;
    }
    const tell = (n) => show(n < 3 ? tx`How many plots fit: tap the corners of the area (${n} so far).` : tx`${n} corners. Tap the first corner, or Finish.`, [snapButton(),
      n ? h('button', { class: 'btn small', id: 'tool-undo', onclick: () => mapview.shapeUndo() }, tx('Undo')) : null,
      n >= 3 ? h('button', { class: 'btn small primary', id: 'tool-finish', onclick: () => mapview.shapeFinish() }, tx('Finish')) : null]);
    tell(0);
    mapview.startShape({ kind: 'plots', onChange: (n) => tell(n), onCancel: gaveUp, onDone: (pts) => withArea(pts) });
  }

  /** Ground under plots in every season. */
  function sown() {
    const ws = S().ws, rows = B.sownBySeason(app.zoneShapes({ kinds: ['plots'] }).filter((x) => x.coords.length >= 3).map((x) => ({ season: x.season, category: x.category, ring: x.coords })));
    const td = (v) => h('td', { class: 'num' }, v);
    openSheet({ title: tx('Ground under plots'), body: [
      rows.length ? h('div', { class: 'tablewrap' }, h('table', { id: 'sown-table' }, h('tr', {}, h('th', {}, tx('Season')), h('th', {}, tx('Plots')), h('th', {}, tx('Under plots')), h('th', {}, tx('Research plots')), h('th', {}, tx('Border and other'))),
        rows.map((r) => h('tr', {}, h('td', {}, r.season), td(String(r.plots)), td(U.areaText(r.area)), td(U.areaText(r.research)), td(U.areaText(r.other)))))) : h('p', {}, tx('There are no plots yet.')),
      h('p', { class: 'muted' }, tx`Every area shape of a season counts as a plot, hidden ones too; plots taken out of a trial do not. ${ws.groups.length > rows.length ? tx('Seasons without plots are left out.') : ''}`)] });
  }

  /** The list of tools, from the button on the map. */
  /** The ruler button: only what measures. */
  async function menu() {
    const key = await ask(tx('Measure'), [
      { head: tx('Length and area') },
      { key: 'distance', label: tx('Measure a distance'), sub: tx('Tap two or more points: length, the last piece and its direction') },
      { key: 'area', label: tx('Measure an area'), sub: tx('Tap the corners: square metres, decares and the length around') },
      { head: tx('Position') },
      { key: 'coordinates', label: tx('Coordinates of a point'), sub: tx('Tap a point: degrees, and metres in the map\'s system') },
    ]);
    if (key === 'distance') measure(false);
    else if (key === 'area') measure(true);
    else if (key === 'coordinates') coordinates();
  }

  /** The plan button: planning and checking, finding a place, notes and paper. */
  async function planMenu() {
    const key = await ask(tx('Plan and check'), [
      { head: tx('Plan and check') },
      { key: 'budget', label: tx('How many plots fit…'), sub: tx('Plots of a size in the field outline or an area you draw') },
      { key: 'overlaps', label: tx('Check overlaps…'), sub: tx('Plots of a season over each other or over the field outline') },
      { key: 'sown', label: tx('Ground under plots'), sub: tx('Plots and area per season') },
      { key: 'buffer-hint', label: tx('Zone around a shape or a layer…'), sub: tx('In the sheet of a shape, or the menu of a layer: Zone around it') },
      { head: tx('Find a place') },
      { key: 'goto', label: tx('Go to coordinates…'), sub: tx('Type or paste a place and see it on the map') },
      ...(app.moreTools ? app.moreTools() : []),
    ]);
    if (key === 'budget') budget();
    else if (key === 'overlaps') overlaps();
    else if (key === 'sown') sown();
    else if (key === 'buffer-hint') toast(tx('Double tap a shape on the map and choose "Zone around it", or open a layer\'s menu and choose "Zone around it…".'));
    else if (key === 'goto') goTo();
    else if (key) app.runTool?.(key);
  }

  return { markSheet, clearMeasured, measured: () => measured.length, menu, planMenu, measure, coordinates, goTo, shiftImage, unshiftImage, buffer, overlaps, budget, sown, stop, busy: () => !!running, show, begin, gaveUp, snapButton, done: () => { running = ''; pressed(); bar.hidden = true; }, current: () => running };
}
