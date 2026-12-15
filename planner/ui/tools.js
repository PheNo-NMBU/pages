// Tools on the map: measuring, coordinates, and moving a picture that sits a little off.
// The numbers and their text are in ../measure.js; the taps are taken by ../mapview.js.

import { $, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { transformer, zoneName } from '../crs.js';
import { SNAP_NAMES } from '../snapping.js';
import * as U from '../measure.js';

/** @param app {{S, store, mapview, toast, ask, closeLayerSheet, snapSheet, saveImage}} */
export function setupTools(app) {
  const { S, mapview, toast, ask } = app;
  const bar = h('div', { class: 'modebar drawbar', id: 'toolbar', hidden: true, role: 'status' });
  document.body.append(bar);
  let running = '';      // the tool that has the map now

  function show(text, buttons = []) {
    bar.replaceChildren(...[h('span', { id: 'toolbar-text' }, text), ...buttons,
      h('button', { class: 'btn small', id: 'tool-done', onclick: () => stop() }, 'Done')].filter(Boolean));
    bar.hidden = false;
    $('#empty')?.setAttribute('hidden', '');
  }
  const snapButton = () => h('button', { class: 'btn small', id: 'tool-snap', title: 'What the point catches on', onclick: () => app.snapSheet() }, 'Snap…');
  function stop() {
    running = '';
    mapview.stopMode();
    mapview.setMarks([]);
    bar.hidden = true;
  }
  const begin = (name) => { app.closeLayerSheet(); stop(); running = name; };
  const gaveUp = () => { if (running) { running = ''; bar.hidden = true; mapview.setMarks([]); } };      // another tool or mode took the map
  // looked at before a sheet takes the key: Escape with a sheet open closes only the sheet
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !bar.hidden && !document.querySelector('.sheet')) stop(); }, true);

  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('This browser did not allow copying. Select the text and copy it by hand.', 'warn'); } };

  /** Measure along tapped points; with `area` the ground they enclose as well. */
  function measure(area = false) {
    begin('measure');
    const start = () => {
      mapview.setMarks([]);
      const tell = (n, kind) => {
        const pts = mapview.shapePoints(), caught = n && SNAP_NAMES[kind] ? `Caught: ${SNAP_NAMES[kind]}. ` : '';
        show(n === 0 ? `Measure ${area ? 'an area: tap its corners' : 'a distance: tap its points'}. Points catch on corners, ends and lines.` : `${caught}${U.measureLine(pts, area)}${n === 1 ? ' Tap the next point.' : ''}`, [
          snapButton(),
          n ? h('button', { class: 'btn small', id: 'tool-undo', onclick: () => mapview.shapeUndo() }, 'Undo') : null,
          n >= (area ? 3 : 2) ? h('button', { class: 'btn small primary', id: 'tool-finish', onclick: () => mapview.shapeFinish() }, 'Finish') : null]);
      };
      tell(0, '');
      mapview.startShape({ kind: area ? 'plots' : 'lines', onChange: (n, _s, kind) => tell(n, kind), onCancel: gaveUp,
        onDone: (pts) => {
          const m = U.measure(pts, area), text = area ? `${U.areaText(m.area)}, ${U.lengthText(m.around)} around` : U.lengthText(m.length);
          mapview.setMarks([{ kind: area ? 'area' : 'line', coords: pts, text: area ? U.areaText(m.area).split(' (')[0] : text }]);
          show(`Measured: ${text}${!area && pts.length === 2 ? `, direction ${Math.round(m.last.bearing)}° (${U.compass(m.last.bearing)})` : ''}.`, [
            h('button', { class: 'btn small', id: 'tool-copy', onclick: () => copy(text) }, 'Copy'),
            h('button', { class: 'btn small', id: 'tool-again', onclick: () => { running = 'measure'; start(); } }, 'Again')]);
        } });
    };
    start();
  }

  /** Both ways of writing a place: metres in the map's zone, and degrees. */
  function placeTexts(p) {
    const zone = S().ws.zone, toLL = zone ? transformer(zone, 4326) : null, ll = toLL ? toLL(p.slice()) : null;
    return { metres: U.metresText(p[0], p[1]), degrees: ll ? U.degreesText(ll[1], ll[0]) : '', zone: zone ? `${zoneName(zone)} (EPSG ${zone})` : '' };
  }
  function placeSheet(p, title = 'Coordinates') {
    const t = placeTexts(p);
    const row = (label, text, id) => h('div', { class: 'field' }, h('div', { class: 'lab' }, label), h('div', { class: 'row' }, h('code', { id, class: 'grow', style: 'user-select: all' }, text), h('button', { class: 'btn small', id: `${id}-copy`, onclick: () => copy(text) }, 'Copy')));
    openSheet({ title, body: [
      t.degrees ? row('Latitude, longitude (degrees, WGS 84)', t.degrees, 'co-degrees') : null,
      row(`East, north in metres${t.zone ? `, ${t.zone}` : ''}`, t.metres, 'co-metres'),
      h('p', { class: 'muted' }, 'The place is marked on the map until the tool is closed with Done.'),
    ].filter(Boolean) });
  }

  /** Tap a point and read where it is. */
  function coordinates() {
    begin('coordinates');
    const start = () => {
      show('Coordinates: tap a point. It catches on corners, ends and lines.', [snapButton()]);
      mapview.startShape({ kind: 'points', onCancel: gaveUp, onDone: (pts) => {
        const p = pts[0], t = placeTexts(p);
        mapview.setMarks([{ kind: 'point', coords: p, text: t.degrees || t.metres }]);
        show(`${t.degrees ? `${t.degrees}. ` : ''}${t.metres}.`, [
          h('button', { class: 'btn small', id: 'tool-details', onclick: () => placeSheet(p) }, 'Copy…'),
          h('button', { class: 'btn small', id: 'tool-again', onclick: () => { running = 'coordinates'; start(); } }, 'Another')]);
      } });
    };
    start();
  }

  /** Type coordinates and see where they are. */
  function goTo() {
    const zone = S().ws.zone;
    if (!zone) { toast('Add a layer or a picture first: the map takes its coordinate system from it.', 'warn'); return; }
    const input = h('input', { class: 'textfield', type: 'text', id: 'goto-input', inputmode: 'text', placeholder: '59.6615, 10.7790', 'aria-label': 'Coordinates' });
    const note = h('p', { class: 'muted', id: 'goto-note' }, `Latitude and longitude in degrees, or east and north in metres in ${zoneName(zone)}. A copied pair from a map or a GPS works as it is.`);
    const go = () => {
      const c = U.parseCoordinates(input.value);
      if (!c) { note.textContent = 'These are not two coordinates. Write for example 59.6615, 10.7790 or 600123 6612345.'; note.classList.add('warnline'); return; }
      const tf = c.kind === 'degrees' ? transformer(4326, zone) : null, p = c.kind === 'degrees' ? tf([c.lon, c.lat]) : [c.x, c.y];
      if (!p || !p.every(Number.isFinite)) { note.textContent = 'This place cannot be shown in the map\'s coordinate system.'; return; }
      sheet.close();
      begin('goto');
      const t = placeTexts(p);
      mapview.goTo(p);
      mapview.setMarks([{ kind: 'point', coords: p, text: t.degrees || t.metres }]);
      show(`Here: ${t.degrees ? `${t.degrees}. ` : ''}${t.metres}.`, [h('button', { class: 'btn small', id: 'tool-details', onclick: () => placeSheet(p) }, 'Copy…')]);
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });      // without this the key would also press the button the focus goes back to
    const sheet = openSheet({ title: 'Go to coordinates', body: [input, note], foot: h('button', { class: 'btn primary', id: 'goto-go', onclick: go }, 'Show on the map') });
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
    if (!zone || !tf) { toast('This picture cannot be moved here: its coordinate system is not known to the map.', 'warn'); return; }
    begin('shift');
    show(`Move "${rec.name}": tap a spot you recognise on the picture, for example a plot corner as the picture shows it.`, [snapButton()]);
    mapview.startDraw({ onCancel: gaveUp,
      onStage: () => show('Now tap where that spot really is, for example the same corner of the plot layer. It catches on corners.', [snapButton()]),
      onDone: async (a, b) => {
        running = ''; bar.hidden = true;
        const pa = tf(a.slice()), pb = tf(b.slice()), was = rec.shift || [0, 0], shift = [was[0] + pb[0] - pa[0], was[1] + pb[1] - pa[1]];
        const metres = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (metres < 0.005) { toast('The two taps are on the same spot: the picture stays where it is.'); return; }
        await app.patchImage(id, { shift });
        toast(`Moved "${rec.name}" by ${U.lengthText(metres)} towards ${U.compass(U.bearing(a, b))}. Its menu has "Put it back where the file says".`);
      } });
  }
  async function unshiftImage(id) {
    await app.patchImage(id, { shift: null });
    toast('The picture is back where its file says.');
  }

  /** The list of tools, from the button on the map. */
  async function menu() {
    const key = await ask('Tools', [
      { head: 'Measure' },
      { key: 'distance', label: 'Measure a distance', sub: 'Tap two or more points: length, the last piece and its direction' },
      { key: 'area', label: 'Measure an area', sub: 'Tap the corners: square metres, decares and the length around' },
      { head: 'Coordinates' },
      { key: 'coordinates', label: 'Coordinates of a point', sub: 'Tap a point: degrees, and metres in the map\'s system' },
      { key: 'goto', label: 'Go to coordinates…', sub: 'Type or paste a place and see it on the map' },
      ...(app.moreTools ? app.moreTools() : []),
    ]);
    if (key === 'distance') measure(false);
    else if (key === 'area') measure(true);
    else if (key === 'coordinates') coordinates();
    else if (key === 'goto') goTo();
    else if (key) app.runTool?.(key);
  }

  return { menu, measure, coordinates, goTo, shiftImage, unshiftImage, stop, busy: () => !!running, show, begin, gaveUp, snapButton, done: () => { running = ''; bar.hidden = true; } };
}
