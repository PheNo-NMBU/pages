// Field Trial Planner: the map view. One store holds the state; render() draws the panel and
// tells the map what to show. Shapes of fields are kept beside the store (they are large).

import {} from '../lang/index.js';       // first: the texts must be known before anything is written
import { LANGUAGES, chooseLanguage, chosenLanguage, counted, lang, locale, logged, otherLanguage, shownText, translatePage, tx } from '../../mgis2x/i18n.js';
import { createStore, loadPref, savePref } from '../../mgis2x/ui/store.js';
import { $, download, esc, h } from '../../mgis2x/ui/dom.js';
import { chooseFrom, openSheet, topSheet } from '../../mgis2x/ui/sheet.js';
import { installGestures } from '../../mgis2x/ui/gestures.js';
import { readProject, ProjectError } from '../../mgis2x/reader.js';
import { epsgInfo } from '../../mgis2x/utm.js';
import { sampleProject } from '../../mgis2x/sample.js';
import { setupHelp } from './help.js';
import { SAMPLE_BOUNDARY, SAMPLE_GUIDE, SAMPLE_SEASON, SAMPLE_TRIAL, sampleBoundaryGeoJSON, sampleGuide, sampleTrial } from '../sample.js';
import { addGuide } from '../guides.js';
import { timeStamp } from '../../mgis2x/exporter.js';
import { HANDOFF_PARAM, takeHandoff } from '../../mgis2x/handoff.js';
import * as M from '../model.js';
import { ImportError, gatherLayerFiles, parseGeoJSON, parseGPX, parseKML, parseShapefile } from '../importers.js';
import { ZONE_CHOICES, conversionName, datumOf, transformer, zoneFor, zoneName } from '../crs.js';
import { createMapView } from '../mapview.js';
import { dbAll, dbClear, dbDelete, dbGet, dbPut } from '../db.js';
import * as T from '../trials.js';
import { setupGuides } from './guides.js';
import { toggleAllGuides, toggleGuide, toggleGuideGroup, visibleGuides } from '../guides.js';
import { TractorError, addTractorLines, readZip, tractorLines } from '../tractor.js';
import { colourScale, sourceName, valueOf } from '../colorby.js';
import { setupTrials } from './trial.js';
import { setupExport } from './export.js';
import * as L from '../layers.js';
import * as A from '../attrs.js';
import { setupTable } from './table.js';
import { setupFeatureEdit } from './featedit.js';
import * as FE from '../featedit.js';
import { setupDraw } from './draw.js';
import { setupBackup } from './backup.js';
import * as U from '../duplicates.js';
import * as Y from '../strays.js';
import { SNAP_KINDS, snapOptions } from '../snapping.js';
import { setupTools } from './tools.js';
import { setupShapeTools } from './shapetools.js';
import { setupNotes } from './notes.js';
import { setupPrint } from './print.js';
import { lastPressed, pickColour } from './swatches.js';
import { popMenu } from './popmenu.js';
import { GUIDE_FILE } from '../helptopics.js';
import { decorateChoices, iconFor } from './menuicons.js';
import * as H from '../history.js';
import { normalizeFarms } from '../farms.js';
import { setupHere } from './here.js';
import { setupTimebar } from './timebar.js';
import { setupSatKeep } from './satkeep.js';
import { DEFAULT_CAP_MB, areaBytes, areaProblem, newArea } from '../satstore.js';
import * as TL from '../timeline.js';
import { noteTitle } from '../notes.js';
import { DRAWN_SOURCE } from '../drawing.js';
import * as D from '../drawing.js';
import { EMPTY_SATELLITE, SAT_ID, SAT_PRESETS, WHEN_CHOICES, normalSatellite, switchSource, withTeamKey, withoutKeys, cloudLimit, capabilitiesUrl, featureTypesFrom, layersFrom, passesByMonth, passesError, passesFrom, passesUrl, planetMosaics, planetMosaicsUrl, satelliteBackground, satelliteProblem, stepParts, trueColourLayer, withSatellite } from '../satellite.js';
import { setupImages } from './images.js';
import { setupInspector } from './inspector.js';
import { storageEstimate } from '../imagestore.js';

import { RELEASES, APP_VERSION, RELEASED, newsSince, releaseTime } from '../releases.js';
import { TEST_PAGE } from '../testpage.js';
import { isSealed, openKeys, passphraseProblem, newSalt, sealKeys, sharedSources, teamKeyFrom } from '../sharedkeys.js';

translatePage();

export { APP_VERSION };   // the version lives in releases.js, with what changed
const DEFAULT_BACKGROUNDS = [];

const store = createStore({
  ws: M.emptyWorkspace(), images: [], panelTab: 'layers', filtersOpen: false, expanded: new Set(), openFields: new Set(), query: '', catFilter: new Set(), picking: false, picked: new Set(), selField: null, searchScope: 'all', imagesCompact: loadPref('imagesCompact', true), fieldNames: loadPref('fieldNames', false), styleVersion: 0, shapesVersion: 0, backgrounds: DEFAULT_BACKGROUNDS, ready: false, timeView: null,
  theme: loadPref('theme', 'device'), size: loadPref('size', 'auto'), motion: loadPref('motion', 'full'),
});
const S = () => store.get();
let shapes = {};                  // field id -> [{features}] per layer
let layerSheet = null;
const wide = () => matchMedia('(min-width: 1000px)').matches;

const mapview = createMapView($('#map'), {
  // one tap selects a shape and its layer; a double tap (or double click) opens it
  // while a table is open, or a layer is open for changes, only that layer's shapes answer (mapview.setScope)
  onTap: (hit, ev, other) => {
    if (other) edit.tellScope();
    if (hit && trials.plotTap(hit)) return;
    const multi = !!(ev?.ctrlKey || ev?.metaKey || ev?.shiftKey);
    if (hit && table.mapPick(hit, multi)) { store.set({ selField: hit.fieldId }); return; }
    if (table.isOpen()) return;       // a tap beside the shapes leaves the ticked rows as they are
    if (hit) selectFeature(hit, multi); else if (edit.editing()) edit.clear(); else clearSelection();
  },
  onOpen: (hit) => { if (!trials.plotTap(hit)) featureSheet(hit); },
  // a double click on an ortho, where no shape lies over it: its properties, as a shape opens its own
  onOpenImage: (coord) => { const r = S().images.length ? images.topAt(coord) : null; if (!r) return false; images.action('i-props', r.id); return true; },
  // a right click on a shape opens the menu of that shape, or of all the selected ones when it is one of them
  // (the menu of the layer is its last line); on empty map, what can be added
  onMenu: (hit, at, other) => {
    if (other) edit.tellScope();
    if (!hit) { if (edit.editing() || table.isOpen()) return; addSheet(); return; }
    store.set({ selField: hit.fieldId });
    menuAt = at && wide() ? at : null;
    try { edit.menu(hit); } finally { menuAt = null; }
  },
  onMode: () => edit.stop(),       // a tool took the map over: the layer open for changes is locked again
  onShapesMoved: (dx, dy) => edit.shift(dx, dy),
  // Shift and drag selects in the layer of the table, the layer open for changes, or the layer of the selection
  onBoxLayer: () => { const s = edit.scope() || edit.selection(); return s ? { fieldId: s.fieldId, n: s.n } : null; },
  onBox: (o) => { if (!table.mapBox(o)) edit.setRows(o.fieldId, o.layer, o.rows); },
  onGuideTap: (id) => guides.guideSheet(id),
  onNoteTap: (id) => notes.noteSheet(id),
  onMarkTap: (i) => mapTools.markSheet(i),
  onImageError: (id) => images.lost(id),
  onDrawError: ({ fieldId, image }) => {
    const name = fieldId ? S().ws.fields[fieldId]?.name : S().images.find((r) => r.id === image)?.name;
    if (name) toast(tx`"${name}" could not be drawn fully. The rest of the map is shown as usual.`, 'warn', true);
  },
  onFrameEdit: (c) => trials.frame.edit(c), onFramePivot: (c) => trials.frame.pivot(c), onFrameDrag: (c) => trials.frame.live(c) });

// ---- small helpers ---------------------------------------------------------------------

const fmtInt = (n) => Math.round(n).toLocaleString(locale('en-GB'));
function fmtBytes(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  return `${Math.max(1, Math.round(n / 1e3))} kB`;
}

/**
 * A short message at the bottom. Every message goes by itself (a problem after 15 seconds), unless `stay`; ✕ takes it away at once.
 * `key`: a message with the same key that is still shown is changed in place (progress, one picture after another), not stacked.
 * At most four are shown at once: a new one pushes the oldest out, so they never fill the screen.
 */
const TOASTS_MAX = 4;
function toast(text, kind = '', stay = false, key = '') {
  const box = $('#toasts');
  let el = key ? [...box.children].find((x) => x.dataset.key === key) : null;
  if (el) {
    el.className = `toast ${kind}`;
    el.setAttribute('role', kind === 'bad' ? 'alert' : 'status');
    el.firstChild.textContent = text;
    clearTimeout(el.goTimer);
    if (stay) el.dataset.stay = '1'; else delete el.dataset.stay;
    box.append(el);       // the newest at the bottom, where the eye is
  } else {
    el = h('div', { class: `toast ${kind}`, role: kind === 'bad' ? 'alert' : 'status' }, h('span', {}, text),
      h('button', { class: 'iconbtn', 'aria-label': tx('Dismiss'), onclick: () => el.remove() }, '✕'));
    if (key) el.dataset.key = key;
    if (stay) el.dataset.stay = '1';
    box.append(el);
    // the oldest passing message goes first; one that was meant to stay only when nothing else can
    while (box.children.length > TOASTS_MAX) (box.querySelector('.toast:not([data-stay])') || box.firstElementChild).remove();
  }
  if (!stay) el.goTimer = setTimeout(() => el.remove(), kind === 'bad' ? 15000 : kind === 'warn' ? 9000 : 4500);
  return el;
}

// set by a right click on a row: the menu it opens is the small one by that row, not the sheet
let menuAt = null;
/** A list of choices in a sheet (or, from a right click, a small menu by the row); resolves with the chosen key, or null when closed. */
function ask(title, options, value = '') {
  if (menuAt) { const at = menuAt; menuAt = null; return popMenu({ title, options, value, at }); }
  return new Promise((resolve) => {
    let picked = null;
    const sheet = openSheet({ title, onClose: () => resolve(picked),
      body: h('div', { class: options.some((o) => iconFor(o)) ? 'choices iconic' : 'choices' }, options.map((o) => (o.head ? h('div', { class: 'choicehead', role: 'presentation' }, o.head) : h('button', { class: `choice${o.danger ? ' danger' : ''}`, 'data-key': o.key, role: 'menuitem',
        'aria-checked': value && o.key === value ? 'true' : null,
        onclick: () => { picked = o.key; sheet.close(); } }, iconFor(o) ? h('span', { class: 'cicon', html: iconFor(o) }) : null, h('span', {}, h('div', {}, o.label), o.sub ? h('div', { class: 'sub' }, o.sub) : null))))) });
  });
}

function confirmSheet(title, text, yesLabel) {
  return new Promise((resolve) => {
    let yes = false;
    const sheet = openSheet({ title, onClose: () => resolve(yes), body: h('p', {}, text),
      foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')),
        h('button', { class: 'btn primary', id: 'confirm-yes', onclick: () => { yes = true; sheet.close(); } }, yesLabel)] });
  });
}

/** Ask for a short text. Resolves to it, or null when given up; with `allowEmpty` an empty text is an answer too (''). */
function nameSheet(title, initial, saveLabel = tx('Save'), allowEmpty = false) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', { class: 'textfield', type: 'text', value: initial, maxlength: allowEmpty ? '250' : '60', 'aria-label': title, id: 'name-input' });
    const done = () => { result = input.value.trim() || (allowEmpty ? '' : null); sheet.close(); };
    // without preventDefault the key would also press the button that gets the focus back when the sheet closes
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
    const sheet = openSheet({ title, onClose: () => resolve(result), body: input,
      foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'name-save', onclick: done }, saveLabel)] });
    input.focus(); input.select();
  });
}

/** A password typed in a sheet (twice when it is set); resolves with it, or null when closed. */
function passwordSheet(title, { twice = false, note = '' } = {}) {
  return new Promise((resolve) => {
    let result = null;
    const field = (id, label, auto) => h('input', { class: 'textfield', type: 'password', id, 'aria-label': label, placeholder: label, autocomplete: auto });
    const a = field('pw-input', tx('Password'), twice ? 'new-password' : 'current-password'), b = twice ? field('pw-again', tx('The same again'), 'new-password') : null;
    const msg = h('p', { class: 'muted', id: 'pw-note' }, note), err = h('p', { class: 'pwerr', id: 'pw-error', role: 'alert' });
    const done = () => {
      if (!a.value) { err.textContent = tx('Type the password.'); return; }
      if (twice && a.value.length < 6) { err.textContent = tx('Use at least 6 characters.'); return; }
      if (twice && a.value !== b.value) { err.textContent = tx('The two do not match.'); return; }
      result = a.value; sheet.close();
    };
    for (const x of [a, b]) x?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
    const sheet = openSheet({ title, onClose: () => resolve(result), body: h('div', { class: 'pwsheet' }, msg, a, b, err),
      foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'pw-ok', onclick: done }, 'OK')] });
    a.focus();
  });
}

const pickZone = (title, current) => ask(title, ZONE_CHOICES.map((c) => ({ key: String(c), label: zoneName(c), sub: `EPSG ${c}` })), current ? String(current) : '').then((k) => (k ? Number(k) : null));

// ---- saving ------------------------------------------------------------------------------

let saveTimer = 0;
let protectedTold = 0;
// viewing the master in the shared folder: read only, until one starts a copy of one's own or edits the master
let readOnlyTold = 0;
let roleNow = () => 'local';       // set once the backup is ready
const readOnly = () => roleNow() === 'view';
function tellReadOnly() {
  if (Date.now() - readOnlyTold < 1500) return;
  readOnlyTold = Date.now();
  const t = toast(tx('You are viewing the master: it is read only. Start your own copy to plan, or edit the master if you are an editor.'), 'warn');
  t.querySelector('span').after(h('button', { class: 'btn small primary', id: 'ro-copy', onclick: () => { t.remove(); backup.startCopy(); } }, tx('Start my own copy')));
}
function tellMasterLayer(name) {
  if (Date.now() - readOnlyTold < 1500) return;
  readOnlyTold = Date.now();
  toast(tx`"${name}" belongs to the master: in your own copy it stays as it is. Use "Copy to a season…" in its menu to change a copy of it.`, 'warn');
}
/** Something else was started: adding to a layer by hand, and changing a layer's shapes, end when that is other work. */
function noteAction(act) { draw.noteAction(act); edit.noteAction(act); }
/** Why the shapes of a layer cannot be changed now ('' when they can), and saying so. */
const editBlockOf = (fieldId) => { const f = S().ws.fields[fieldId]; return FE.editBlock({ readOnly: readOnly(), trial: !!f?.trial, master: roleNow() === 'copy' && !!backup.masterIds()?.fields.has(fieldId), protectedName: protectedName(fieldId) }); };
/** The options of a menu as they are offered now: in a read-only view without what changes something. */
const forNow = (options) => (readOnly() ? FE.lookingOnly(options) : options);
function tellEditBlock(fieldId) {
  const b = editBlockOf(fieldId), f = S().ws.fields[fieldId];
  if (b === 'view') tellReadOnly();
  else if (b === 'master') tellMasterLayer(f.name);
  else if (b === 'protected') tellProtected(protectedName(fieldId));
  else if (b === 'trial') toast(tx('A trial\'s plots come from its design: change them under "Labels and kinds of plot" and "Change the design" in the trial\'s menu.'), 'warn');
}
function tellProtected(name) {
  if (Date.now() - protectedTold < 1500) return;
  protectedTold = Date.now();
  toast(tx`"${name}" is locked: protected from changes. Open its menu and choose "Allow changes again" first.`, 'warn');
}
/** The name of the protected season a field is in, or ''. */
const protectedName = (fieldId) => { const f = S().ws.fields[fieldId]; if (f?.protected) return f.name; const g = M.groupOfField(S().ws, fieldId); return g?.protected ? g.name : ''; };
/** Put a changed workspace in place. Returns false, and says why, when the change would touch a protected season. */
// ---- the timeline of this session: undo, redo, and going back to any step (timeline.js) ----
let timeline = null, travelling = false, lastLines = [], undoToast = null, onSharedChange = null;
const snapshot = () => ({ ws: S().ws, shapes: { ...shapes } });
function paintUndo() {
  const u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo');
  if (!u) return;
  const back = timeline && TL.backOf(timeline), fwd = timeline && TL.forwardOf(timeline);
  u.disabled = !back; r.disabled = !fwd;
  u.title = back ? tx`Undo: ${shownText(TL.current(timeline).what)} (Ctrl+Z)` : tx('Nothing to undo');
  r.title = fwd ? tx`Redo: ${shownText(fwd.what)} (Ctrl+Shift+Z or Ctrl+Y)` : tx('Nothing to redo');
}
/** Stand on another step of the timeline: the workspace and the shapes as they were then. Who did it is written in the history. */
function travelTo(id, how) {
  if (!timeline || draw.editing?.()) { if (draw.editing?.()) toast(tx('Finish or give up the drawing first.'), 'warn'); return false; }
  const from = TL.current(timeline), next = TL.goTo(timeline, id), step = TL.current(next);
  if (!step || step.id === from.id) return false;
  const st = step.state, old = shapes;
  travelling = true;
  try {
    shapes = { ...st.shapes };
    for (const [fid, layers] of Object.entries(shapes)) if (old[fid] !== layers) { mapview.dropField(fid); if (!st.ws.fields[fid]?.trial) dbPut('fields', { id: fid, layers }).catch(() => {}); }
    for (const fid of Object.keys(old)) if (!shapes[fid]) { mapview.dropField(fid); dbDelete('fields', fid).catch(() => {}); }
    const said = how === 'undo' ? logged`Undid: ${from.what}` : how === 'redo' ? logged`Redid: ${step.what}` : logged`Went back in the timeline to: ${step.what}`;
    const ws = H.addToLog({ ...st.ws, log: S().ws.log }, [said], myName());
    store.set({ shapesVersion: S().shapesVersion + 1 });
    setWs(ws, { style: true, force: true });
    timeline = next;
    onSharedChange?.();
    undoToast?.remove();       // one message for a run of undos, not a pile
    undoToast = toast(shownText(said));
  } finally { travelling = false; }
  edit.forget();       // the rows may be other shapes now
  paintUndo();
  return true;
}
const undo = () => { const b = timeline && TL.backOf(timeline); if (b) travelTo(b.id, 'undo'); else toast(tx('Nothing to undo in this session.')); };
const redo = () => { const f = timeline && TL.forwardOf(timeline); if (f) travelTo(f.id, 'redo'); else toast(tx('Nothing to redo.')); };
const KEYS = [['Ctrl+Z', tx('Undo')], ['Ctrl+Shift+Z, Ctrl+Y', tx('Redo')], ['Ctrl+C', tx('Copy the selected shapes, or the selected layer')], ['Ctrl+V', tx('Paste them into the selected layer (shapes) or season (a layer)')], [tx('Ctrl+click, Shift+click'), tx('Add a shape to the selection, or take it out')], [tx('Shift+drag'), tx('Select every shape of the layer inside a box')], ['Delete', tx('Delete the selected shapes (asks first)')], ['Escape', tx('Give up drawing or a tool; select nothing; stop changing a layer; close a sheet')], [tx('Right click'), tx('The menu of the selected shapes, or of a row; ends a measurement or a shape at the last point')]];
function timelineSheet() {
  const box = h('div', { class: 'tablewrap', 'data-own-touch': true, id: 'timeline-list' });
  const fill = () => {
    const rows = timeline ? TL.listing(timeline) : [];
    box.replaceChildren(h('table', { class: 'tltable' }, h('tbody', {}, rows.map((r) => h('tr', { class: `${r.here ? 'here' : ''}${r.onPath ? '' : ' off'}${r.ahead ? ' ahead' : ''}`, 'data-step': String(r.id), title: r.here ? tx('You are here') : tx('Go to this step'),
      onclick: () => { if (!r.here && travelTo(r.id, 'jump')) fill(); } },
      h('td', { class: 'num' }, new Date(r.at).toLocaleTimeString(locale())), h('td', {}, h('span', { class: 'tlbranch', title: tx`Branch ${r.branch + 1}` }, String.fromCharCode(65 + (r.branch % 26)))), h('td', {}, shownText(r.what), r.here ? tx(' (now)') : ''))))));
  };
  fill();
  openSheet({ title: tx('Timeline of this session'), body: [
    h('p', { class: 'muted' }, tx('Every change since this page was opened, newest first. Tap a step to go back (or forward) to it. A change made after going back starts a new branch (a new letter); the old branch stays here and can be reached again. Grey steps are on another branch. The timeline lasts while the page is open; the history under Settings keeps who did what for good.')),
    box,
    h('h3', {}, tx('Keys')),
    h('table', { class: 'keys' }, h('tbody', {}, KEYS.map(([k, w]) => h('tr', {}, h('td', {}, ...k.split(', ').flatMap((x, i) => [i ? tx(' or ') : '', h('kbd', {}, x)])), h('td', {}, w)))))],
  foot: [h('button', { class: 'btn', id: 'tl-undo', onclick: () => { undo(); fill(); } }, tx('Undo')), h('button', { class: 'btn', id: 'tl-redo', onclick: () => { redo(); fill(); } }, tx('Redo'))] });
}

// copy and paste with the keys: the selected shapes, or a selected layer
let clip = null;
function copySelection() {
  const sl = edit.selection();
  if (sl && S().ws.fields[sl.fieldId]) {
    const feats = shapes[sl.fieldId]?.[sl.n]?.features || [], n = sl.rows.length;
    clip = { kind: 'shape', from: sl.fieldId, layer: sl.n, layerKind: sl.kind, features: sl.rows.map((i) => JSON.parse(JSON.stringify(feats[i]))) };
    toast(tx`${n === 1 ? tx('The shape is') : tx`${n} shapes are`} copied. Select a layer of the same kind (or keep this one) and press Ctrl+V.`);
  } else if (S().selField && S().ws.fields[S().selField]) {
    clip = { kind: 'layer', from: S().selField };
    toast(tx`"${S().ws.fields[S().selField].name}" is copied. Select a layer in another season and press Ctrl+V, or press it now for this season.`);
  } else toast(tx('Select a shape on the map or a layer in the list first.'), 'warn');
}
async function pasteClip() {
  if (!clip) { toast(tx('Nothing copied yet: select a shape or a layer and press Ctrl+C.'), 'warn'); return; }
  const ws = S().ws;
  if (clip.kind === 'layer') {
    if (!ws.fields[clip.from]) { toast(tx('The copied layer is gone.'), 'warn'); return; }
    const g = M.groupOfField(ws, S().selField || clip.from) || M.groupOfField(ws, clip.from);
    if (g?.protected) { tellProtected(g.name); return; }
    await copyFields([clip.from], g.id);
    toast(tx`Pasted a copy of "${ws.fields[clip.from].name}" into "${g.name}".`);
    return;
  }
  const to = S().selField && ws.fields[S().selField] && !ws.fields[S().selField].trial ? S().selField : clip.from;
  const f = ws.fields[to];
  const n = to === clip.from ? clip.layer : f?.layers.findIndex((l) => l.kind === clip.layerKind);
  if (!f || f.trial || n < 0 || !shapes[to]?.[n]) { toast(tx`"${f?.name || tx('That layer')}" has no layer of this kind to paste the shape into.`, 'warn'); return; }
  const src = ws.fields[clip.from], projected = (c) => Math.abs(c?.[0] ?? 0) > 1000;
  const shift = to === clip.from && projected(clip.features[0]?.coords?.[0]) ? 1 : 0;      // into the same layer: a metre aside, so it can be seen
  const conv = src && src.epsg !== f.epsg ? transformer(src.epsg, f.epsg) : null;
  const count = clip.features.length;
  // pasting changes the layer it goes into: that layer is opened for changes first (asks)
  if (!(await edit.need(to, n, { what: tx`paste ${count === 1 ? tx('a shape') : tx`${count} shapes`} into it`, yes: tx('Allow and paste') }))) return;
  const feats = shapes[to][n].features;
  const clones = clip.features.map((ft) => ({ ...JSON.parse(JSON.stringify(ft)), coords: ft.coords.map((c) => { const q = conv ? conv(c.slice()) : c.slice(); return shift ? [q[0] + shift, q[1] + shift, ...q.slice(2)] : q; }) }));
  if (updateLayer(to, n, { features: [...feats, ...clones], columns: f.layers[n].columns }, logged`Pasted ${FE.shapesText(clones, clones.keys(), clip.layerKind)} into "${f.name}"`)) {
    selectField(to, { layer: n, index: feats.length }); edit.setRows(to, n, clones.map((_, i) => feats.length + i));
    toast(tx`Pasted ${count === 1 ? tx('the shape') : tx`${count} shapes`} into "${f.name}"${shift ? tx(', a metre aside') : ''}. Ctrl+Z takes ${count === 1 ? 'it' : 'them'} back.`);
  }
}
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.target.closest?.('input, textarea, select, [contenteditable]')) return;      // typing keeps its own undo, copy and paste
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
  else if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) { e.preventDefault(); redo(); }
  else if (mod && k === 'c' && !String(window.getSelection?.() || '')) { if (edit.selection() || S().selField) { e.preventDefault(); copySelection(); } }
  else if (mod && k === 'v') { if (clip && !document.querySelector('.sheet:not(.dock)')) { e.preventDefault(); pasteClip(); } }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && edit.selection() && !readOnly() && !document.querySelector('.sheet:not(.dock)')) { e.preventDefault(); edit.remove(); }
});

// the name changes are written down under (kept on this device only)
const myName = () => String(loadPref('me', '') || '');
/** The first change written down without a name: a quiet message offers to add one (once a session, never a blocking sheet). */
let nameAsked = false;
function askNameSoon() {
  if (nameAsked) return;
  nameAsked = true;
  setTimeout(() => {
    if (myName()) return;
    const el = toast(tx('Changes are written down in the history with your name. Add it, so colleagues see who changed what.'), '', true, 'ask-name');
    el.insertBefore(h('button', { class: 'btn small primary', id: 'ask-name-go', onclick: () => { el.remove(); setupSheet(); } }, tx('Add my name')), el.lastChild);
  }, 600);
}
function setWs(ws, { style = false, force = false, what = '' } = {}) {
  const hit = force ? '' : M.protectedChange(S().ws, ws);
  if (hit) { tellProtected(hit); return false; }
  const kept = !force && H.contentChanged(S().ws, ws);
  if (kept && S().ready && readOnly()) { tellReadOnly(); return false; }
  if (kept && S().ready && roleNow() === 'copy') { const hit2 = H.touchesMaster(S().ws, ws, backup.masterIds()); if (hit2) { tellMasterLayer(hit2); return false; } }
  if (!force && S().ready) {        // opening a file or a backup is not a change by this person
    const lines = H.namedChange(H.describeChange(S().ws, ws), what);
    lastLines = lines;
    if (lines.length) {
      ws = H.addToLog(ws, lines, myName());
      if (!myName()) askNameSoon();
    }
  }
  store.set({ ws, styleVersion: S().styleVersion + (style ? 1 : 0) });
  if (timeline && !travelling) {        // a step of the session's timeline: a change, or a file that was opened
    const what = force ? (lastLines.length ? lastLines.join('; ') : logged('Opened a file or a backup')) : lastLines.join('; ');
    if (force || lastLines.length) { timeline = TL.addStep(timeline, snapshot(), what); paintUndo(); }
  }
  // a change made here goes into the shared folder too: anything worth keeping, not only what the log names
  // (a style, a category or a moved shape changes the master as much); showing and hiding stays on this screen
  if (!force && (lastLines.length || (S().ready && kept))) contentChange();
  lastLines = [];
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => dbPut('kv', { id: 'workspace', value: S().ws }).catch(() => toast(tx('Could not save the workspace in this browser.'), 'bad')), 400);
  return true;
}

// ---- adding layers ---------------------------------------------------------------------------

function adoptZone(ws, epsg, firstCoord) {
  if (ws.zone) return ws;
  const info = epsgInfo(epsg);
  if (info?.kind === 'utm') return { ...ws, zone: epsg };
  if (info?.kind === 'lonlat' && firstCoord) return { ...ws, zone: zoneFor(firstCoord[0], firstCoord[1]) };
  return ws;
}

/** Layers that are here already are asked about before they are added a second time. Returns what to add, or null to add nothing. */
async function withoutDoubles(items) {
  const hits = U.alreadyHere(S().ws, shapes, items);
  if (!hits.length) return items;
  const one = hits.length === 1, first = hits[0];
  const title = one ? tx`"${first.name}" is here already` : tx`${hits.length} of ${items.length} layers are here already`;
  const where = one ? tx`Exactly the same as "${first.twin.name}" in "${first.twin.group}": name, shapes, labels and values` : tx`Such as "${first.name}": exactly the same as "${first.twin.name}" in "${first.twin.group}"`;
  const rest = items.length - hits.length;
  const key = await ask(title, [{ key: 'skip', label: one && !rest ? tx('Do not add it again') : rest ? tx`Add only the ${rest} new one${rest === 1 ? '' : 's'}` : tx('Do not add them again'), sub: where }, { key: 'all', label: one ? tx('Add it anyway') : tx('Add all anyway'), sub: tx('For a copy you mean to change') }]);
  if (!key) return null;
  if (key === 'all') return items;
  const drop = new Set(hits.map((x) => x.index));
  return items.filter((_, i) => !drop.has(i));
}

async function addFieldsToGroup(items, groupName, askGroup, toGroupId = null) {
  if (readOnly()) { tellReadOnly(); return null; }
  let ws = S().ws, groupId = toGroupId;
  if (!groupId && askGroup && ws.groups.length) {
    const key = await ask(tx('Add to which season?'), [{ key: '+new', label: tx`New season: ${groupName}` }, ...ws.groups.filter((g) => !g.protected).map((g) => ({ key: g.id, label: g.name, sub: tx`${g.fields.length} field${g.fields.length === 1 ? '' : 's'}` }))]);
    if (!key) return null;
    ws = S().ws;
    if (key !== '+new') groupId = key;
  }
  if (groupId && ws.groups.find((g) => g.id === groupId)?.protected) { tellProtected(ws.groups.find((g) => g.id === groupId).name); return null; }
  if (!groupId) { ws = M.addGroup(ws, groupName); groupId = ws.groups.at(-1).id; }
  for (const it of items) { shapes[it.field.id] = it.shapes; if (!it.field.trial) await dbPut('fields', { id: it.field.id, layers: it.shapes }); }   // a trial's shapes are worked out, never stored
  ws = M.addFields(ws, groupId, items.map((it) => it.field));
  const first = items[0];
  ws = adoptZone(ws, first.field.epsg, first.shapes[0].features[0].coords[0]);
  store.set({ expanded: new Set([...S().expanded, groupId]), shapesVersion: S().shapesVersion + 1 });
  setWs(ws);
  const ids = items.map((it) => it.field.id);
  setTimeout(() => {
    const ex = ol.extent.createEmpty();
    const e = mapview.fieldExtent(ids); if (e) ol.extent.extend(ex, e);
    if (!ol.extent.isEmpty(ex)) mapview.fit(ex);
    tellLeftOut();
  }, 60);
  return ws.groups.find((g) => g.id === groupId);
}

async function supportedEpsg(epsg, name) {
  if (epsgInfo(epsg)) return epsg;
  const picked = await pickZone(epsg ? tx`${name}: EPSG ${epsg} cannot be converted here. Which system is it really?` : tx`Coordinate system of ${name}`);
  if (!picked) toast(tx`${name} was not added: its coordinate system is not set.`, 'warn');
  return picked;
}

async function importLayerFiles(picked) {
  let files;
  try {
    files = await gatherLayerFiles(await Promise.all([...picked].filter((f) => !/\.(shx|cpg|qpj|sbn|sbx)$/i.test(f.name)).map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  } catch (ex) { toast(ex.message, 'bad'); return; }
  for (const file of files) {
    const name = file.name, base = name.replace(/\.[^.]+$/, ''), ext = file.ext;
    try {
      if (ext === 'mgis2x') {
        const project = readProject(file.bytes, name);
        const epsg = await supportedEpsg(project.epsg, name);
        if (!epsg) continue;
        let items = M.fieldsFromProject(project, epsg, name);
        if (!items.length) { toast(tx`${name}: no layers with shapes.`, 'warn'); continue; }
        items = await withoutDoubles(items);
        if (!items?.length) continue;
        const g = await addFieldsToGroup(items, project.name || base, false);
        toast(tx`Added ${items.length} field${items.length === 1 ? '' : 's'} as season "${g.name}".`);
      } else {
        let parsed;
        if (ext === 'shp') parsed = parseShapefile(file.set, base);
        else {
          const text = new TextDecoder().decode(file.bytes);
          if (ext !== 'kml' && ext !== 'gpx' && text.includes('"planner-backup"')) { await backup.restore([{ name: file.name || name, size: file.bytes.length, getFile: async () => new File([file.bytes], name) }]); continue; }
          if (ext !== 'kml' && ext !== 'gpx' && text.includes(`"${M.WORKSPACE_SCHEMA}"`)) { await openWorkspaceText(text); continue; }
          const xml = () => new DOMParser().parseFromString(text, 'application/xml');
          parsed = ext === 'kml' ? parseKML(xml(), base) : ext === 'gpx' ? parseGPX(xml(), base) : parseGeoJSON(text, base);
        }
        const epsg = await supportedEpsg(parsed.epsg, name);
        if (!epsg) continue;
        parsed.epsg = epsg;
        const item = M.fieldFromLayers(base, parsed, name);
        if (!(await withoutDoubles([item]))?.length) continue;
        const g = await addFieldsToGroup([item], tx('Layers'), true);
        if (!g) continue;
        setTimeout(() => { if (straysOf(item.field.id).some((x) => x.found.whole)) straysSheet(item.field.id); }, 200);
        const n = item.field.layers.reduce((a, l) => a + l.count, 0);
        toast(tx`Added ${name} (${n} shape${n === 1 ? '' : 's'}) to "${g.name}".` + (parsed.skipped ? tx` ${parsed.skipped} without a usable shape left out.` : ''), parsed.skipped ? 'warn' : '');
      }
    } catch (ex) {
      toast(`${name}: ${ex instanceof ProjectError || ex instanceof ImportError ? ex.message : tx`could not be read (${ex.message})`}`, 'bad');
    }
  }
}

/** AB lines of a tractor display (a zip of the AgGPS folder, or loose Swaths / LineFeature files) become a group of guide lines. */
async function importTractorFiles(files) {
  try {
    const all = [];
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (/\.zip$/i.test(file.name)) all.push(...await readZip(bytes)); else all.push({ name: file.webkitRelativePath || file.name, bytes });
    }
    const out = addTractorLines(S().ws, tractorLines(all), (files[0]?.name || '').replace(/\.[^.]+$/, ''));
    let ws = out.ws;
    for (const g of out.groups) ws = toggleGuideGroup(ws, g, true);
    setWs(ws);
    const xs = ws.guides.filter((g) => out.groups.includes(g.group)).flatMap((g) => [g.a, g.b]);
    setTimeout(() => mapview.fit([Math.min(...xs.map((c) => c[0])), Math.min(...xs.map((c) => c[1])), Math.max(...xs.map((c) => c[0])), Math.max(...xs.map((c) => c[1]))]), 60);
    toast(tx`Added ${out.added} line${out.added === 1 ? '' : 's'} from the tractor as ${out.groups.length === 1 ? tx`the group "${out.groups[0]}"` : tx`${out.groups.length} groups`}. In a trial's position sheet, "Along one line" lays it on one of them.`
      + (out.curved ? tx` ${out.curved} curved line${out.curved === 1 ? ' is' : 's are'} shown straight, from first to last point.` : ''), out.curved ? 'warn' : '');
  } catch (ex) {
    toast(ex instanceof TractorError ? ex.message : tx`The tractor files could not be read (${ex.message}).`, 'bad');
  }
}

/** Work out the shapes of every trial in a workspace; a trial that cannot be built is taken off the map and named. */
function addTrialShapes(ws) {
  const built = T.allTrialShapes(ws);
  Object.assign(shapes, built.shapes);
  for (const g of ws.groups) g.fields = g.fields.filter((f) => !ws.fields[f]?.trial || built.shapes[f]);
  if (built.failed.length) toast(tx`Could not build: ${built.failed.join(', ')}. Made by a newer version of this app?`, 'warn', true);
}

// ---- workspace file ---------------------------------------------------------------------------------

async function openWorkspaceText(text) {
  const parsed = M.parseWorkspace(text);
  if (S().ws.groups.length && !(await confirmSheet(tx('Open the workspace file?'), tx('The seasons and fields shown now are replaced by those in the file. Your images stay.'), tx('Replace')))) return;
  await applyWorkspace(parsed);
  toast(tx`Workspace opened: ${parsed.workspace.groups.length} season${parsed.workspace.groups.length === 1 ? '' : 's'}.`);
}
/** Put a read workspace in the place of what is shown. */
async function applyWorkspace(parsed) {
  draw.stop();
  await dbClear('fields');
  shapes = parsed.shapes;
  for (const [id, layers] of Object.entries(shapes)) await dbPut('fields', { id, layers });
  addTrialShapes(parsed.workspace);
  store.set({ shapesVersion: S().shapesVersion + 1, expanded: new Set() });
  setWs(parsed.workspace, { style: true, force: true });
  setTimeout(() => mapview.fit(mapview.allExtent()), 80);
}

async function saveWorkspace() {
  const n = S().images.length;
  if (n) {
    const folders = typeof window.showDirectoryPicker === 'function';
    const key = await ask(tx('Save the workspace'), [
      { key: 'zip', icon: 'save', label: tx`With the ${n} orthomosaic${n === 1 ? '' : 's'}, as one .zip file`, sub: tx('Seasons, layers and settings, every picture file, and the small levels made for them, so another computer shows them at once. Open it with Open a workspace file.') },
      { key: 'zip-light', icon: 'save', label: tx('Light .zip, without the .tif files'), sub: tx('Each orthomosaic only at half resolution and less: much smaller. For a computer that does not need full quality.') },
      ...(folders ? [{ key: 'all', icon: 'open', label: tx`With the ${n} orthomosaic${n === 1 ? '' : 's'}, into a folder…`, sub: tx('The same as separate files in a folder you choose') }] : []),
      { key: 'file', icon: 'names', label: tx('Seasons and layers only, one small file'), sub: tx('No pictures: add them again on the other device') },
    ]);
    if (!key) return;
    if (key === 'zip' || key === 'zip-light') {
      const note = toast(tx('Packing the workspace and the pictures…'), '', true);
      try {
        const r = await backup.saveZip((t) => { note.firstChild.textContent = t; }, { light: key === 'zip-light' });
        note.remove();
        toast(tx`Saved ${r.name} (${fmtBytes(r.bytes)}) to your downloads${r.pictures ? tx` with ${r.pictures} picture${r.pictures === 1 ? '' : 's'}` : ''}. Open it with Open a workspace file.${r.skipped.length ? tx` Not in it, because the file cannot be read now: ${r.skipped.join(', ')}.` : ''}`, r.skipped.length ? 'warn' : '');
      } catch (ex) { note.remove(); toast(tx`That did not work: ${ex.message}`, 'bad'); }
      return;
    }
    if (key === 'all') {
      const note = toast(tx('Choose a folder: a new folder with everything is made inside it.'), '', true);
      try {
        const r = await backup.saveToFolder((t) => { note.firstChild.textContent = t; });
        note.remove();
        if (r) toast(tx`Saved in the folder "${r.name}"${r.copied ? tx` with ${r.copied} picture${r.copied === 1 ? '' : 's'}` : ''}. Open it on another computer with Add, Backup and restore, Restore from a folder.${r.skipped.length ? tx` Not copied, because the file cannot be read now: ${r.skipped.join(', ')}.` : ''}`, r.skipped.length ? 'warn' : '');
      } catch (ex) { note.remove(); toast(tx`That did not work: ${ex.message}`, 'bad'); }
      return;
    }
  }
  const name = `planner-workspace_${timeStamp(new Date())}.json`;
  download(name, M.serializeWorkspace(S().ws, shapes), 'application/json');
  markSaved();
  toast(tx`Saved ${name} to your downloads.${n ? tx(' Images are not in the file; add them again on another device.') : ''}`);
}

// ---- unsaved changes: kept in this browser always, but not yet in the shared folder or a saved file -------------
// The workspace is written to this browser after every change. "Unsaved" means: changed since it last went into the
// shared folder (master or one's own copy) or into a saved file. A pill at the top says so and helps to save.
const UNSAVED_KEY = 'planner-unsaved';
let unsavedTimer = 0;
const unsavedSince = () => Number(localStorage.getItem(UNSAVED_KEY) || 0);
/** Something worth keeping changed: save it into the shared folder soon, and show it as unsaved until then. */
function contentChange() { onSharedChange?.(); markUnsaved(); }
function markUnsaved() {
  if (!unsavedSince()) localStorage.setItem(UNSAVED_KEY, String(Date.now()));
  clearTimeout(unsavedTimer);
  unsavedTimer = setTimeout(paintUnsaved, 7000);      // a shared folder saves by itself within seconds: no pill for that
}
function markSaved() { localStorage.removeItem(UNSAVED_KEY); clearTimeout(unsavedTimer); paintUnsaved(); }
const unsavedPill = h('button', { class: 'unsavedpill', id: 'unsaved-pill', hidden: true, title: tx('Changes not yet in the shared folder or a saved file. Tap to save them.'), onclick: () => saveSheet() }, tx('Unsaved'));
function paintUnsaved() {
  const since = unsavedSince();
  unsavedPill.hidden = !since;
  if (since) unsavedPill.title = tx`Changed since ${new Date(since).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}, not yet in the shared folder or a saved file. Everything is kept in this browser. Tap to save.`;
}
/** Where the changes can go now; resolves when the person chose (or closed the sheet). */
async function saveSheet(intro = '') {
  const sh = await backup.shared();
  const key = await ask(tx('Save your changes'), [
    ...(intro ? [{ head: intro }] : []),
    ...(sh?.handle ? [{ key: 'shared', icon: 'share', label: backup.mode() === 'edit' ? tx`Save into the master in "${sh.name}"` : tx`Save into your own copy in "${sh.name}"`, sub: tx('The shared folder, as it is set up now') }] : []),
    { key: 'file', icon: 'save', label: tx('Save a workspace file…'), sub: tx('Seasons and layers, with or without the orthomosaics') },
    { key: 'backup', icon: 'save', label: tx('Backup and restore…'), sub: sh?.handle ? tx('Other ways to keep or share it') : tx('Share to a folder for colleagues, or keep a backup') },
    { key: 'kept', icon: 'details', label: tx('It is fine as it is'), sub: tx('Everything stays in this browser: it is here again next time. Mark it as saved.') },
  ]);
  if (key === 'shared') { await backup.syncNow(true); }
  else if (key === 'file') await saveWorkspace();
  else if (key === 'backup') backup.open();
  else if (key === 'kept') markSaved();
  return key;
}
window.addEventListener('beforeunload', (e) => { if (unsavedSince() && !changingLanguage) { e.preventDefault(); e.returnValue = ''; } });

// ---- a new version: say so, help to save, then load it --------------------------------------------------------------
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
let updateShown = '';
async function checkForUpdate() {
  if (!location.protocol.startsWith('http')) return;
  let v = '';
  try { v = ((await (await fetch(`releases.js?v=${Date.now()}`, { cache: 'no-store' })).text()).match(/version:\s*'([\d.]+)'/) || [])[1] || ''; } catch { return; }
  if (!v || !newer(v, APP_VERSION) || updateShown === v) return;
  updateShown = v;
  navigator.serviceWorker?.getRegistration?.().then((r) => r?.update()).catch(() => {});
  const card = toast(tx`Version ${v} of the planner is ready (this page runs ${APP_VERSION}).${unsavedSince() ? tx(' Save your changes first, then reload.') : tx(' Reload to use it: your work stays.')}`, 'warn', true);
  card.id = 'update-card';
  const row = h('div', { class: 'row', style: 'margin-top: 6px' },
    unsavedSince() ? h('button', { class: 'btn small', id: 'update-save', onclick: async () => { await saveSheet(tx('First keep what you changed')); paintUpdate(); } }, tx('Save my changes…')) : null,
    h('button', { class: 'btn small primary', id: 'update-reload', onclick: async () => { if (unsavedSince() && !(await confirmSheet(tx('Reload with unsaved changes?'), tx('They are kept in this browser and are here again after the reload, but not yet in the shared folder or a saved file.'), tx('Reload')))) return; localStorage.setItem('planner-reloading', '1'); location.reload(); } }, tx('Reload now')));
  const paintUpdate = () => { const b = row.querySelector('#update-save'); if (b && !unsavedSince()) b.remove(); };
  card.firstChild.after(row);
}
setInterval(checkForUpdate, 10 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkForUpdate(); });

// ---- drawing the panel ------------------------------------------------------------------------------------

// small marks beside a name; the words are the tip on hover and what a screen reader says
const LOCK_ICON = (tip) => `<span class="mark lock" role="img" aria-label="${esc(tip)}" title="${esc(tip)}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2.4"/></svg></span>`;
const PIN_ICON = (tip) => `<span class="mark pin" role="img" aria-label="${esc(tip)}" title="${esc(tip)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 4 4H6l4-4zM12 13v8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg></span>`;
// the buttons beside a section title: icons, with the name and what it does as the tip
const svgI = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON = {
  openAll: svgI('M6 6l6 6 6-6M6 12l6 6 6-6'), closeAll: svgI('M6 12l6-6 6 6M6 18l6-6 6 6'), order: svgI('M4 6h10M4 12h7M4 18h4M17 5v14M14 16l3 3 3-3'),
  trial: svgI('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 14v6M13.5 17h6'), folderPlus: svgI('M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10v6M9 13h6'),
  pencil: svgI('M4 20l1-5L16 4l4 4L9 19zM14 6l4 4'), eye: svgI('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'),
  eyeOff: svgI('M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2'),
};
const secBtn = (act, id, name, tip, icon, enabled = true, extra = '') => `<button class="iconbtn secbtn" data-act="${act}"${id ? ` data-id="${id}"` : ''} aria-label="${esc(name)}" title="${esc(`${name}: ${tip}`)}" ${enabled ? '' : 'disabled'} ${extra}>${icon}</button>`;
const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
// the guide lines of the groups that are switched on; the same list for the same workspace, so the map redraws only on a change
let shownFor = [null, null, []];
function shownGuides(ws) {
  if (shownFor[0] !== ws.guides || shownFor[1] !== ws.guidesOff || shownFor[3] !== ws.guideColors) shownFor = [ws.guides, ws.guidesOff, visibleGuides(ws), ws.guideColors];
  return shownFor[2];
}
const sw = (on, act, id, label, extra = '') => `<button class="switch" role="switch" aria-checked="${on}" data-act="${act}" data-id="${esc(id)}" ${extra} aria-label="${esc(label)}"><i></i></button>`;
/** A row's switch tells what is on the map. One that is on by itself but hidden by something wider is marked, and a press shows it. */
const heldBy = (held) => (held ? `data-held title="${tx`Hidden by its season, its field or its layer type. Press to show it`}"` : '');
const SHAPE_NAMES = { circle: tx('Circle'), square: tx('Square'), triangle: tx('Triangle') };
const KIND_NOUN = { plots: 'plot', ab: 'AB line', lines: 'line', points: 'point', labels: 'label' };

function fieldSub(field) {
  return field.layers.map((l) => counted(l.count, KIND_NOUN[l.kind])).join(', ');
}

function panelHtml() {
  const s = S(), ws = s.ws;
  // search, categories and ticking: the list shows what the search leaves, and the ticked fields take one action together
  const scope = s.searchScope === 'shown' || ws.groups.some((g) => g.id === s.searchScope) ? s.searchScope : 'all';
  const found = L.findFields(ws, s.query, s.catFilter, scope), filtering = found.active, picking = true;
  const ticked = [...s.picked].filter((id) => ws.fields[id]);
  const tab = PANEL_TABS.some((t) => t.key === s.panelTab) ? s.panelTab : 'layers';
  const nLayers = Object.keys(ws.fields).length, nImages = s.images.length;
  // three tabs: the layers (seasons, groups, guide lines), the orthomosaics, and the map itself (background, coordinate system)
  let out = `<div class="ptabs" role="tablist" aria-label="${tx`Side panel`}">${PANEL_TABS.map((t) => `<button class="ptab" role="tab" id="ptab-${t.key}" data-act="p-tab" data-id="${t.key}" aria-selected="${tab === t.key}">${t.label}${t.key === 'layers' && nLayers ? ` <span class="n">${nLayers}</span>` : ''}${t.key === 'images' && nImages ? ` <span class="n">${nImages}</span>` : ''}</button>`).join('')}</div>`;
  if (tab === 'images') return out + images.panelHtml();
  if (tab === 'map') return out + mapTabHtml();
  const nFilters = (scope !== 'all' ? 1 : 0) + s.catFilter.size;
  const showFilters = s.filtersOpen || nFilters > 0;
  out += `<div class="psearch"><input type="search" id="p-search" class="textfield" placeholder="${tx`Search layers`}" value="${esc(s.query)}" data-act="search" aria-label="${tx`Search layers (a word with - in front leaves out)`}" title="${tx`Every word must be in the name, its layers or its category; -word leaves out`}" autocomplete="off">`
    + `<button class="btn" id="p-filter" data-act="p-filters" aria-pressed="${showFilters}" aria-expanded="${showFilters}" title="${tx`Where to search, and categories`}">${tx`Filter${nFilters ? ` <span class="badge">${nFilters}</span>` : ''}`}</button>`
    + `<button class="btn" id="p-select" data-act="pick-mode" aria-pressed="${!!s.picking}" title="${tx`Tick layers to do one thing with all of them`}">${s.picking ? tx('Done') : tx('Select')}</button></div>`;
  if (showFilters) {
    out += '<div class="pfilters" id="p-filters">';
    const sc = (key, label, tip) => `<button class="chip" data-act="search-scope" data-id="${key}" aria-pressed="${scope === key}" title="${esc(tip)}">${label}</button>`;
    const seasonsAll = ws.groups.filter((g) => !g.permanent);
    out += `<div class="lab">${tx`Where`}</div><div class="pscope" role="group" aria-label="${tx`Where to search`}">${sc('all', tx('All'), tx('Search every layer'))}${sc('shown', tx('Shown'), tx('Only layers that are switched on'))}${seasonsAll.length ? `<select id="p-search-season" class="chipselect${scope !== 'all' && scope !== 'shown' ? ' on' : ''}" data-act="search-season" aria-label="${tx`Search one season only`}"><option value="">${tx`One season…`}</option>${seasonsAll.map((g) => `<option value="${esc(g.id)}" ${scope === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` : ''}</div>`;
    const counts = L.categoryCounts(ws);
    out += `<div class="lab">${tx`Categories`}</div><div class="pcats" role="group" aria-label="${tx`Categories`}">`;
    for (const { category: c, count } of counts) out += `<button class="chip" aria-pressed="${s.catFilter.has(c.id)}" data-act="cat-filter" data-id="${esc(c.id)}"><i class="swatch${c.color ? '' : ' none'}" style="background:${esc(c.color || 'transparent')}"></i>${esc(c.name)} <span class="n">${count}</span></button>`;
    out += `<button class="btn small" data-act="cats-manage">${tx`Manage categories…`}</button></div></div>`;
  }
  const ticking = tickingNow();
  // how many are ticked, always in sight at the top of the list
  out += `<div class="psum" id="psum"><span>${esc(M.summary(ws, s.images))}</span>${ticking ? `<span class="tickcount${ticked.length ? ' on' : ''}" id="p-ticked" title="${tx`Layers ticked for one action together`}">${tx`${ticked.length} ticked`}</span>` : `<span class="tickcount" id="p-ticked" hidden>${tx`0 ticked`}</span>`}${filtering ? `<button class="linkbtn clearsearch" data-act="search-clear" id="p-clear">${tx`Clear search`}</button>` : ''}</div>`;
  if (ticking) out += `<div class="pbulk" id="p-bulk"><span class="grow" id="p-count">${tx`${found.ids.length} shown · ${ticked.length} ticked`}</span><button class="btn small" data-act="pick-all">${tx`Tick all shown`}</button><button class="btn small" data-act="pick-none" ${ticked.length ? '' : 'disabled'}>${tx`None`}</button><button class="btn small primary" data-act="bulk" ${ticked.length ? '' : 'disabled'}>${tx`Actions…`}</button></div>`;
  const groupRows = (g) => {
    const list = filtering ? found.byGroup.get(g.id) || [] : g.fields;
    if (filtering && !list.length) return '';
    const open = filtering || s.expanded.has(g.id);
    const allTicked = list.length > 0 && list.every((id) => s.picked.has(id));
    const nTicked = g.fields.filter((id) => s.picked.has(id)).length;
    let o = `<div class="prow" data-group="${esc(g.id)}"><input type="checkbox" class="ptick" data-act="pick-group" data-id="${esc(g.id)}" ${allTicked ? 'checked' : ''} ${list.length ? '' : 'disabled'} aria-label="${tx`Tick every layer of ${esc(g.name)}`}" title="${tx`Tick every layer shown here`}">${sw(g.visible, 'g-toggle', g.id, tx`Show ${g.name}`)}
      <button class="swbtn" data-act="g-style" data-id="${esc(g.id)}" title="${tx`Colours and labels`}" aria-label="${tx`Colours and labels of ${esc(g.name)}`}"><i class="swatch" style="background:${esc(g.style.color)}"></i></button>
      <button class="grow" data-act="g-zoom" data-id="${esc(g.id)}" title="${tx`Open and zoom to everything in it; once more to close the list`}"><span><div class="pname">${esc(g.name)}${g.protected ? ` ${LOCK_ICON(tx('Locked against changes: its layers cannot be changed, moved or removed until you allow it in its menu'))}` : ''}${g.locked ? ` ${PIN_ICON(tx('The order of this group and of its layers is fixed'))}` : ''}${nTicked ? ` <span class="tag ticktag" data-ticked="${nTicked}" title="${tx`Layers of ${esc(g.name)} that are ticked`}">${tx`${nTicked} ticked`}</span>` : ''}</div><div class="psub">${tx`${filtering ? tx`${list.length} of ` : ''}${g.fields.length} field${g.fields.length === 1 ? '' : 's'}`}</div></span></button>
      <button class="iconbtn" data-act="g-expand" data-id="${esc(g.id)}" aria-expanded="${open}" aria-label="${tx`Show the fields of ${esc(g.name)}`}" ${filtering ? 'disabled' : ''}>${CHEVRON}</button>
      <button class="iconbtn" data-act="g-menu" data-id="${esc(g.id)}" aria-label="${tx`More for ${esc(g.name)}`}">⋯</button></div>`;
    if (!open) return o;
    // seasons share one row of these at the top of their section; a group not tied to a season has its own
    // a chip only for a kind the season holds; labels go with every kind (plot numbers, names of points and lines)
    const held = new Set(g.fields.flatMap((k) => (ws.fields[k]?.layers || []).map((l) => M.switchFor(l))));
    if (held.size) held.add('labels');
    if (!filtering && held.size && g.permanent) o += `<div class="ptypes" data-types="${esc(g.id)}">${M.TYPE_SWITCHES.filter((t) => held.has(t.key)).map((t) => `<button class="chip" aria-pressed="${g.types[t.key]}" data-act="t-toggle" data-id="${esc(g.id)}" data-type="${t.key}">${t.label}</button>`).join('')}</div>`;
    for (const id of list) {
      const f = ws.fields[id];
      if (!f) continue;
      const cat = L.categoryOf(ws, f), other = cat.id !== L.DEFAULT_CATEGORY;
      o += `<div class="prow sub${s.selField === id ? ' sel' : ''}" data-field="${esc(id)}">${picking ? `<input type="checkbox" class="ptick" data-act="pick" data-id="${esc(id)}" ${s.picked.has(id) ? 'checked' : ''} aria-label="${tx`Tick ${esc(f.name)}`}">` : ''}${sw(M.fieldVisible(ws, id), 'f-toggle', id, tx`Show ${f.name}`, heldBy(f.visible && !M.fieldVisible(ws, id)))}
        <button class="grow" data-act="f-zoom" data-id="${esc(id)}" title="${tx`Zoom to it and flash it; double click for its table`}">${other ? `<i class="swatch" style="background:${esc(cat.color)}"></i>` : ''}<span><div class="pname">${esc(f.name)}${f.trial ? ` <span class="tag">${f.trial.record.final ? tx('Trial, final') : tx('Trial')}</span>` : ''}${f.protected ? ` ${LOCK_ICON(tx('Locked against changes until you allow it in its menu'))}` : ''}</div><div class="psub">${other ? `${esc(cat.name)} · ` : ''}${esc(fieldSub(f))}</div></span></button>
        ${f.layers.length > 1 ? `<button class="iconbtn" data-act="f-expand" data-id="${esc(id)}" aria-expanded="${s.openFields.has(id)}" aria-label="${tx`Show the layers inside ${esc(f.name)}`}" title="${tx`The layers inside it`}">${CHEVRON}</button>` : ''}
        <button class="iconbtn" data-act="f-menu" data-id="${esc(id)}" aria-label="${tx`More for ${esc(f.name)}`}">⋯</button></div>`;
      if (f.layers.length > 1 && s.openFields.has(id)) f.layers.forEach((l, n) => {
        o += `<div class="prow sub2" data-field="${esc(id)}" data-layer="${n}">${sw(M.layerVisible(ws, g, f, l), 'fl-toggle', `${id}|${n}`, tx`Show ${l.name} of ${f.name}`, heldBy(!f.off?.includes(n) && !M.layerVisible(ws, g, f, l)))}
          <button class="grow" data-act="fl-table" data-id="${esc(id)}|${n}" title="${tx`Click to fly to it and flash it; double click for its table`}"><span><div class="pname">${esc(l.name)}</div><div class="psub">${counted(l.count, KIND_NOUN[l.kind])}</div></span></button>
          <button class="iconbtn" data-act="fl-menu" data-id="${esc(id)}|${n}" aria-label="${tx`More for ${esc(l.name)} of ${esc(f.name)}`}">⋯</button></div>`;
      });
    }
    if (!g.fields.length) o += `<div class="pnote">${tx`Nothing in here yet.`}</div>`;
    return o;
  };
  const seasons = ws.groups.filter((g) => !g.permanent), permanent = ws.groups.filter((g) => g.permanent);
  const sectionTick = (list, key, what) => { const ids = list.flatMap((g) => (filtering ? found.byGroup.get(g.id) || [] : g.fields)); return ids.length ? `<input type="checkbox" class="ptick" data-act="pick-section" data-id="${key}" ${ids.every((id) => s.picked.has(id)) ? 'checked' : ''} aria-label="${tx`Tick every layer of ${what}`}" title="${tx`Tick every layer of ${what}`}">` : ''; };
  const anyOpen = ws.groups.some((g) => s.expanded.has(g.id));
  const secOpen = (list) => list.some((g) => s.expanded.has(g.id));
  const openClose = (list, key, what) => (list.length ? `${secBtn('sec-open', key, tx`Open all ${what}`, tx`Opens every ${what.replace(/s$/, '')} in the list`, ICON.openAll, !list.every((g) => s.expanded.has(g.id)))}${secBtn('sec-close', key, tx`Close all ${what}`, tx`Closes every ${what.replace(/s$/, '')} in the list`, ICON.closeAll, secOpen(list))}` : '');
  out += `<div class="psec">${sectionTick(seasons, 'seasons', tx('all seasons'))}<h3>${tx`Seasons`}</h3><span class="secbtns">${openClose(seasons, 'seasons', 'seasons')}${seasons.length > 1 ? secBtn('order', 'seasons', tx('Order'), tx('Sort the seasons and fix their order'), ICON.order) : ''}${secBtn('new-trial', '', tx('New trial'), tx('Design a new trial and place it in a season'), ICON.trial)}${secBtn('new-group', '', tx('New season'), tx('Make an empty season, for example for next year'), ICON.folderPlus)}</span></div>`;
  // one row of layer types for every season (or every group not tied to one) together: a chip is on when every one that has
  // that kind shows it, and marked as partly on (mixed) when only some do; a press then turns it on for all
  const holds = (g, key) => key === 'labels' ? g.fields.some((k) => ws.fields[k]?.layers?.length) : g.fields.some((k) => (ws.fields[k]?.layers || []).some((l) => M.switchFor(l) === key));
  const typesRow = (list, id, key, what) => {
    const chips = M.TYPE_SWITCHES.map((t) => ({ t, with: list.filter((g) => holds(g, t.key)) })).filter((x) => x.with.length);
    return chips.length && !filtering ? `<div class="ptypes seasontypes" id="${id}" role="group" aria-label="${tx`Layer types of ${what}`}">${chips.map(({ t, with: w }) => `<button class="chip" aria-pressed="${w.every((g) => g.types[t.key]) ? 'true' : w.some((g) => g.types[t.key]) ? 'mixed' : 'false'}" data-act="st-toggle" data-id="${key}" data-type="${t.key}" title="${esc(tx`${t.label} in ${what}`)}">${t.label}</button>`).join('')}</div>` : '';
  };
  {
    out += typesRow(seasons, 'season-types', 'seasons', tx('every season'));
  if (Object.keys(ws.fields).length) out += `<div class="ptypes"><button class="chip" id="names-toggle" data-act="names-toggle" aria-pressed="${!!s.fieldNames}" title="${tx`Show the name of each layer on the map: a click selects it, a double click opens its menu`}">${tx`Layer names on the map`}</button></div>`;
  }
  if (!seasons.length) out += `<div class="pempty">${tx`No seasons yet. Add a MiniGIS project, or start a trial.`}</div>`;
  out += seasons.map(groupRows).join('');
  if (seasons.length && !tipsSeen.has('menu')) out += `<div class="ptip" id="menu-hint" data-sec-start><span>${tx`Tap a shape on the map to select it; right click or long press it for what you can do with it. Right click or long press a row for a short menu, ⋯ for all of it.`}</span><button class="iconbtn" data-act="tip-close" data-id="menu" aria-label="${tx`Close this tip`}" title="${tx`Close this tip`}">✕</button></div>`;
  out += `<div class="psec">${sectionTick(permanent, 'permanent', tx('the groups not tied to a season'))}<h3>${tx`Every year`}</h3><span class="secbtns">${permanent.length ? secBtn('perm-toggle', '', permanent.some((g) => g.visible) ? tx('Hide all') : tx('Show all'), permanent.some((g) => g.visible) ? tx('Hide every group here on the map') : tx('Show every group here on the map'), permanent.some((g) => g.visible) ? ICON.eye : ICON.eyeOff, true, `aria-pressed="${permanent.some((g) => g.visible)}"`) : ''}${openClose(permanent, 'permanent', 'groups')}${permanent.length > 1 ? secBtn('order', 'permanent', tx('Order'), tx('Sort the groups and fix their order'), ICON.order) : ''}${secBtn('draw', '', tx('Draw'), tx('Draw an area, a line or a point by hand'), ICON.pencil, true, 'id="p-draw"')}${secBtn('new-perm', '', tx('New group'), tx('Make a group for what stays from year to year (not tied to a season): sensors, reference features, boundaries'), ICON.folderPlus)}</span></div>`;
  out += typesRow(permanent, 'perm-types', 'permanent', tx('every group not tied to a season'));
  if (!permanent.length) out += `<div class="pempty">${tx`Sensors, reference features and boundaries that stay from year to year. Nothing yet.`}</div>`;
  out += permanent.map(groupRows).join('');
  if (filtering && !found.ids.length) out += `<div class="pnote" id="p-nothing">${tx`No layer matches the search.`}</div>`;
  if (ws.bin?.length) out += `<div class="bgchips"><button class="btn small" data-act="bin">${tx`Bin (${ws.bin.length})`}</button></div>`;
  out += guides.panelHtml(sw);
  return out;
}

const PANEL_TABS = [{ key: 'layers', label: tx('Layers') }, { key: 'images', label: tx('Images') }, { key: 'map', label: tx('Map') }];
const tipsSeen = new Set();        // one-time tips closed in this session (kept in memory only: no new stored keys)
/** Tick boxes show while Select is on, while a search or a category filter is on, or while something is ticked. */
function tickingNow() {
  const s = S(), ws = s.ws;
  if (s.picking) return true;
  if ([...s.picked].some((id) => ws.fields[id])) return true;
  const scope = s.searchScope === 'shown' || ws.groups.some((g) => g.id === s.searchScope) ? s.searchScope : 'all';
  return L.findFields(ws, s.query, s.catFilter, scope).active;
}
/** The Map tab: the background, the coordinate system, what points catch on, and the satellite source. */
function mapTabHtml() {
  const s = S(), ws = s.ws;
  let out = `<div class="psec"><h3>${tx`Background`}</h3></div><div class="bgchips" role="radiogroup" aria-label="${tx`Background map`}">`;
  for (const b of [...s.backgrounds, { id: 'none', name: tx('None') }]) out += `<button class="chip" role="radio" aria-checked="${ws.background === b.id}" data-act="bg" data-id="${esc(b.id)}">${esc(tx(b.name))}</button>`;
  out += `</div><div class="pnote">${ws.background === 'none' ? tx('No background: nothing is requested from the internet.') : tx('The background comes from the internet; the map service sees which area you look at. Your files do not leave this device.')}</div>`;
  out += `<div class="bgchips"><button class="btn small" data-act="sat-settings" id="p-sat">${tx`Satellite pictures…`}</button></div>`;
  out += `<div class="psec"><h3>${tx`Map coordinate system`}</h3></div><div class="bgchips"><button class="btn" data-act="zone">${esc(zoneName(ws.zone))}${ws.zone ? ` (EPSG ${ws.zone})` : ''}</button></div>`;
  out += `<div class="pnote">${tx`Plots are placed and measured in metres in this zone, as in MiniGIS.`}</div>`;
  out += `<div class="psec"><h3>${tx`Drawing and measuring`}</h3></div><div class="bgchips"><button class="btn small" data-act="snap" id="p-snap">${tx`What points catch on…`}</button></div>`;
  return out;
}

function render() {
  const s = S(), root = document.documentElement;
  if (s.theme === 'device') root.removeAttribute('data-theme'); else root.dataset.theme = s.theme;
  if (s.size === 'auto') root.removeAttribute('data-size'); else root.dataset.size = s.size;
  root.dataset.motion = s.motion;
  if (!s.ready) return;
  const ws = s.ws;
  $('#subtitle').textContent = ws.groups.length || s.images.length ? M.summary(ws, s.images) : tx('Plan trials, place them, make machine files');
  $('#empty').hidden = !!(ws.groups.length || s.images.length || ws.guides?.length || guides.busy() || window.planner?.kept?.areas().length);
  $('#btn-fit').hidden = !(ws.groups.length || s.images.length);

  mapview.setZone(ws.zone || 25832);
  // while the slider of Through time is open it picks the Sentinel-2 picture and the orthomosaics shown (timebar.js)
  const tv = s.timeView, bg = tv?.bg || s.backgrounds.find((b) => b.id === ws.background);
  const bgKey = tv?.bg ? `time|${tv.bg.url}|${JSON.stringify(tv.bg.wms?.params || {})}` : (bg?.id || 'none');
  if (render.bg !== bgKey) { render.bg = bgKey; mapview.setBackground(bg || null); }
  const readyImages = s.images.filter((r) => r.status === 'ready');
  mapview.syncKept(tv?.kept || []);
  mapview.syncImages(tv ? readyImages.map((r) => ({ ...r, visible: tv.ids.includes(r.id) })) : readyImages, images.tiles);
  mapview.syncVectors(ws, shapes, s.styleVersion);
  mapview.syncGuides(shownGuides(ws));
  mapview.syncNotes(shownNotes(ws));

  drawLegend();
  const html = panelHtml(), ticking = tickingNow();
  for (const el of [$('#panel'), layerSheet?.panel]) {
    if (!el) continue;
    if (el.classList.contains('reordering')) continue;   // an image is being dragged to another place in the list
    const active = document.activeElement, dragging = active?.dataset?.act === 'i-opacity' && el.contains(active);
    if (dragging) {   // do not rebuild under a slider being dragged: only update its label
      active.nextElementSibling.textContent = `${active.value} %`;
      continue;
    }
    const top = el.scrollTop, typing = active?.id === 'p-search' && el.contains(active) ? [active.selectionStart, active.selectionEnd] : null;
    el.innerHTML = html;
    el.classList.toggle('picking', ticking);
    nestPanel(el);
    el.scrollTop = top;
    if (typing) { const box = el.querySelector('#p-search'); box.focus(); try { box.setSelectionRange(typing[0], typing[1]); } catch { /* not every input type has a caret */ } }
  }
}

/**
 * The list is drawn flat; here it is nested so its headings stay in view while their contents scroll past:
 * a section's head (the top of the list with the search, or "Not tied to a season", "Guide lines", "My images")
 * stays at the top until its last row has gone by; under it the row of a season or group stays until its layers
 * have gone by, and under that a package whose layers are open. Each part then scrolls away with the end of its
 * contents, and the next one takes its place.
 */
const GROUP_HEAD = '.prow[data-group], .prow.ghead, .prow.igroup';
function nestPanel(panel) {
  const kids = [...panel.children], sections = [];
  let sec = null;
  for (const el of kids) {
    if (!sec || (el.matches('.psec, [data-sec-start]') && !(sec.items.length && sec.items.at(-1).matches('[data-sec-start]')))) sections.push(sec = { items: [] });
    sec.items.push(el);
  }
  const wrap = (cls, list) => { const d = document.createElement('div'); d.className = cls; d.append(...list); return d; };
  sections.forEach(({ items }, n) => {
    const first = items.findIndex((el) => el.matches(GROUP_HEAD));
    if (n === 0) {
      // the top of the list (the search, the seasons' heading and buttons) never scrolls away: every other section's
      // head stacks under it in turn
      const top = wrap('pshead ptop', items.slice(0, first < 0 ? items.length : first));
      panel.prepend(top);
      if (first < 0) return;
      const section = wrap('psection pfirst', []);
      top.after(section);
      items = items.slice(first);
      nestSection(section, items);
      return;
    }
    if (first < 0) return;                                       // a part without groups (background, coordinate system) stays as it is
    const section = document.createElement('div');
    section.className = 'psection';
    items[0].before(section);
    section.append(wrap('pshead', items.slice(0, first)));
    nestSection(section, items.slice(first));
  });
  measurePanel(panel);
  // the heads change height without a new draw too (a wrapped row of chips, fonts arriving): measure again then
  panel._headsSeen?.disconnect();
  panel._headsSeen = new ResizeObserver(() => measurePanel(panel));
  for (const el of panel.querySelectorAll(':scope > .ptop, :scope > .psection > .pshead')) panel._headsSeen.observe(el);
}
function nestSection(section, items) {
  const wrap = (cls, list) => { const d = document.createElement('div'); d.className = cls; d.append(...list); return d; };
  {
    let grp = null, pkg = null;
    for (const el of items) {
      if (el.matches(GROUP_HEAD)) { grp = wrap('pgrp', [wrap('pghead', [el])]); section.append(grp); pkg = null; continue; }
      // rows that belong to the group above: its layers, their inner layers, its kind chips, "nothing in here yet"
      if (grp && (el.matches('.prow, .pimg, .ptypes[data-types]') || (el.matches('.pnote') && !el.id))) {
        if (el.matches('.prow.sub2') && pkg) { pkg.append(el); continue; }
        if (el.matches('.prow.sub') && el.nextElementSibling?.matches('.prow.sub2')) { pkg = wrap('ppkg', [wrap('ppkghead', [el])]); grp.append(pkg); continue; }
        pkg = null; grp.append(el); continue;
      }
      grp = null; pkg = null; section.append(el);
    }
  }
}
/**
 * How far down each sticky part sits: under the top of the list, the head of its section, and the row of its group.
 * Where the heads together would take more than about half the list's height (a short window, a phone), the parts
 * that do not fit scroll away as usual, so there is always room to see rows.
 */
function measurePanel(panel) {
  const ptop = panel.querySelector(':scope > .ptop');
  if (!ptop?.offsetHeight) return;                               // not shown now: measured when it is
  const box = panel.id === 'panel' ? panel : panel.closest('.sheet-body') || panel, room = box.clientHeight || innerHeight;
  ptop.classList.toggle('loose', ptop.offsetHeight > room * 0.45);
  // on a phone the list is a sheet with little room: there the top scrolls away as any section head does
  const top = getComputedStyle(ptop).position === 'sticky' ? ptop.offsetHeight : 0;
  panel.style.setProperty('--h1', `${top}px`);
  for (const sec of panel.querySelectorAll(':scope > .psection')) {
    const headEl = sec.classList.contains('pfirst') ? null : sec.firstElementChild;
    const row = sec.querySelector(':scope > .pgrp > .pghead')?.offsetHeight || 0;
    headEl?.classList.remove('loose');
    let head = headEl?.offsetHeight || 0;
    if (headEl && top + head + row > room * 0.6) { headEl.classList.add('loose'); head = 0; }
    sec.style.setProperty('--sh', `${top + head}px`);
    if (row) sec.style.setProperty('--gh', `${row}px`);
  }
}
new ResizeObserver(() => { for (const el of [$('#panel'), layerSheet?.panel]) if (el) measurePanel(el); }).observe($('#panel'));
window.addEventListener('resize', () => { for (const el of [$('#panel'), layerSheet?.panel]) if (el) measurePanel(el); });

/** The legend on the map: one block for every shown season whose plots are coloured by a value. */
const legendEl = h('div', { class: 'maplegend', id: 'legend', hidden: true });
$('#map').parentElement.append(legendEl);
const legendOpen = { all: localStorage.getItem('planner-legend') !== 'closed', shut: new Set(), every: false };
// ---- the name of each layer shown on the map, over the layer: a click selects it, a double click opens its menu ----
const namesBox = document.getElementById('field-names');
let namesAt = null, namesFrame = 0;
function fieldNames() {
  namesFrame = 0;
  const on = !!S().fieldNames && S().ready;
  namesBox.hidden = !on;
  if (!on) { namesBox.replaceChildren(); namesAt = null; return; }
  const ws = S().ws, shown = mapview.shownFields();
  if (!namesAt || namesAt.ws !== ws || namesAt.v !== S().shapesVersion || namesAt.shown !== [...shown].join()) {
    namesAt = { ws, v: S().shapesVersion, shown: [...shown].join(), list: [...shown].filter((id) => ws.fields[id]).map((id) => ({ id, name: ws.fields[id].name, ex: mapview.fieldExtent(id) })).filter((x) => x.ex) };
  }
  const size = mapview.map.getSize() || [0, 0], placed = [], keep = new Set();
  for (const x of namesAt.list) {
    const p = mapview.map.getPixelFromCoordinate([(x.ex[0] + x.ex[2]) / 2, (x.ex[1] + x.ex[3]) / 2]);
    if (!p || p[0] < -50 || p[1] < -20 || p[0] > size[0] + 50 || p[1] > size[1] + 20) continue;
    const w = Math.min(220, 18 + x.name.length * 7.2), box = [p[0] - w / 2, p[1] - 12, p[0] + w / 2, p[1] + 12];
    if (placed.some((b) => b[0] < box[2] && box[0] < b[2] && b[1] < box[3] && box[1] < b[3])) continue;      // no name over another
    placed.push(box);
    let el = namesBox.querySelector(`[data-id="${CSS.escape(x.id)}"]`);
    if (!el) {
      el = h('button', { class: 'fieldname', 'data-id': x.id, title: tx`${x.name}: click selects it, double click opens its menu`,
        onclick: () => selectField(x.id),
        ondblclick: (e) => { e.preventDefault(); e.stopPropagation(); store.set({ selField: x.id }); (S().ws.fields[x.id]?.trial ? trials.trialMenu(x.id) : fieldMenu(x.id)); } });
      namesBox.append(el);
    }
    if (el.textContent !== x.name) el.textContent = x.name;
    el.style.left = `${p[0]}px`; el.style.top = `${p[1]}px`;
    el.setAttribute('aria-pressed', String(S().selField === x.id));
    keep.add(el);
  }
  for (const el of [...namesBox.children]) if (!keep.has(el)) el.remove();
}
const fieldNamesSoon = () => { if (!namesFrame) namesFrame = requestAnimationFrame(fieldNames); };
mapview.map.on('postrender', fieldNamesSoon);
store.subscribe(fieldNamesSoon);

function drawLegend() {
  const ws = S().ws, blocks = [];
  for (const g of ws.groups) {
    if (!g.visible || !g.style.colorBy) continue;
    // every field is coloured from its own values, so each has its own block, folded by a tap on its name
    for (const id of g.fields) {
      const f = ws.fields[id];
      if (!f?.visible || f.style?.colorBy) continue;
      const values = [];
      f.layers.forEach((l, n) => { if (l.kind === 'plots' && M.layerVisible(ws, g, f, l)) for (const x of shapes[id]?.[n]?.features || []) if (!x.removed) values.push(valueOf(x, g.style.colorBy)); });
      if (!values.length) continue;
      const scale = colourScale(values, g.style.colorBy);
      if (scale.kind === 'none') continue;
      const shut = legendOpen.shut.has(id);
      blocks.push(h('div', { class: `lgblock${shut ? ' shut' : ''}`, 'data-group': g.id, 'data-field': id },
        h('button', { class: 'lgtitle', title: shut ? tx('Show its colours') : tx('Fold it'), 'aria-expanded': String(!shut), onclick: () => { legendOpen.shut[shut ? 'delete' : 'add'](id); drawLegend(); } },
          h('span', { class: 'lgchev', html: shut ? '&#9656;' : '&#9662;' }), `${f.name}: ${sourceName(g.style.colorBy)}`),
        shut ? null : scale.legend.map((e) => h('div', { class: 'lgrow' }, h('i', { class: 'swatch', style: `background:${e.colour}` }), h('span', { class: 'grow' }, e.label), h('span', { class: 'muted' }, String(e.count))))));
    }
  }
  const n = blocks.length;
  if (n > 6 && !legendOpen.every) { const more = n - 6; blocks.splice(6, more, h('button', { class: 'lgblock lgmore', id: 'legend-more', onclick: () => { legendOpen.every = true; drawLegend(); } }, tx`Show ${more} more field${more === 1 ? '' : 's'}`)); }
  const head = h('div', { class: 'lghead' },
    h('button', { class: 'lgtoggle', id: 'legend-toggle', 'aria-expanded': String(legendOpen.all), title: legendOpen.all ? tx('Fold the legend') : tx('Open the legend'),
      onclick: () => { legendOpen.all = !legendOpen.all; localStorage.setItem('planner-legend', legendOpen.all ? 'open' : 'closed'); drawLegend(); } },
      h('span', { class: 'lgchev', html: legendOpen.all ? '&#9662;' : '&#9656;' }), tx`Colours by value (${n} field${n === 1 ? '' : 's'})`),
    legendOpen.all && n > 1 ? h('button', { class: 'lgfold', id: 'legend-fold', title: legendOpen.shut.size ? tx('Open every field') : tx('Fold every field'),
      onclick: () => { if (legendOpen.shut.size) legendOpen.shut.clear(); else for (const b of blocks) if (b.dataset?.field) legendOpen.shut.add(b.dataset.field); drawLegend(); } }, legendOpen.shut.size ? tx('Open all') : tx('Fold all')) : null);
  legendEl.hidden = !n;
  legendEl.classList.toggle('closed', !legendOpen.all);
  legendEl.replaceChildren(head, ...(legendOpen.all ? blocks : []));
}

// ---- panel actions --------------------------------------------------------------------------------------------

/** A new search, categories or place to search: ticks on layers that drop out of the list go (see L.ticksAfterSearch). */
function setSearch(patch) {
  const s = S(), next = { query: s.query, catFilter: s.catFilter, searchScope: s.searchScope, ...patch };
  store.set({ ...patch, picked: L.ticksAfterSearch(s.ws, s.picked, next) });
}

/** A double click on an ortho's row opens its properties (Details), as a double click on a layer opens its table. */
function orthoDouble(e) {
  const row = e.target.closest?.('.pimg[data-image]');
  if (!row || e.target.closest('[data-act="i-toggle"], [data-act="i-menu"], [data-act="i-opacity"], input, .idrag')) return;
  e.preventDefault();
  images.action('i-props', row.dataset.image);
}

async function panelAction(e) {
  const t = e.target.closest('[data-act]');
  if (!t || (e.type === 'click' && t.dataset.act === 'i-opacity')) return;
  const { act, id } = t.dataset, s = S(), ws = s.ws;
  if (act === 'search' || act === 'search-season') return;
  noteAction(act);
  if (act === 'p-tab') { store.set({ panelTab: id }); return; }
  if (act === 'p-filters') { store.set({ filtersOpen: !(s.filtersOpen || t.getAttribute('aria-pressed') === 'true') }); if (t.getAttribute('aria-pressed') === 'true') setSearch({ searchScope: 'all', catFilter: new Set() }); return; }
  if (act === 'search-clear') { setSearch({ query: '', searchScope: 'all', catFilter: new Set() }); return; }
  if (act === 'tip-close') { tipsSeen.add(id); render(); return; }
  if (act === 'sat-settings') { settingsSheet('images'); return; }
  if (act === 'snap') { snapSheet(); return; }
  if (act === 'pick') { const p = new Set(s.picked); p.has(id) ? p.delete(id) : p.add(id); store.set({ picked: p }); }
  else if (act === 'pick-mode') store.set({ picking: !s.picking, picked: s.picking ? new Set() : s.picked });
  else if (act === 'pick-all') store.set({ picked: new Set([...s.picked, ...L.findFields(ws, s.query, s.catFilter, s.searchScope).ids]) });
  else if (act === 'pick-none') store.set({ picked: new Set() });
  else if (act === 'pick-group') {
    const g = ws.groups.find((x) => x.id === id), found = L.findFields(ws, s.query, s.catFilter), list = found.active ? found.byGroup.get(id) || [] : g?.fields || [];
    const p = new Set(s.picked), all = list.every((k) => p.has(k));
    for (const k of list) all ? p.delete(k) : p.add(k);
    store.set({ picked: p });
  }
  else if (act === 'pick-section') {
    const found = L.findFields(ws, s.query, s.catFilter), list = ws.groups.filter((g) => !!g.permanent === (id === 'permanent')).flatMap((g) => (found.active ? found.byGroup.get(g.id) || [] : g.fields));
    const p = new Set(s.picked), all = list.every((k) => p.has(k));
    for (const k of list) all ? p.delete(k) : p.add(k);
    store.set({ picked: p });
  }
  else if (act === 'sec-open' || act === 'sec-close') {
    const ids = ws.groups.filter((g) => !!g.permanent === (id === 'permanent')).map((g) => g.id), ex = new Set(s.expanded);
    for (const g of ids) act === 'sec-open' ? ex.add(g) : ex.delete(g);
    store.set({ expanded: ex });
  }
    else if (act === 'expand-all') store.set({ expanded: ws.groups.some((g) => s.expanded.has(g.id)) ? new Set() : new Set(ws.groups.map((g) => g.id)) });
  else if (act === 'f-expand') { const o = new Set(s.openFields); o.has(id) ? o.delete(id) : o.add(id); store.set({ openFields: o }); }
  else if (act === 'fl-toggle') { const [fid, n] = id.split('|'); switchLayer(fid, Number(n)); }
  else if ((act === 'fl-table' || act === 'f-zoom') && panelDouble(act, id)) return;
  else if (act === 'fl-table') { const [fid, n] = id.split('|'); layerClick(fid, Number(n)); }
  else if (act === 'g-zoom') {       // a closed season opens and shows all of it; an open one closes, and the map stays
    const ex = new Set(s.expanded);
    if (ex.has(id)) { ex.delete(id); store.set({ expanded: ex }); }
    else { zoomToGroup(id, false); ex.add(id); store.set({ expanded: ex }); }
  }
  else if (act === 'perm-toggle') { const on = !ws.groups.some((g) => g.permanent && g.visible); let next = ws; for (const g of ws.groups) if (g.permanent) next = M.toggleGroup(next, g.id, on); setWs(next); }
  else if (act === 'order') orderSheet(id === 'permanent');
  else if (act === 'i-compact') store.set({ imagesCompact: !s.imagesCompact });
  else if (act === 'cat-filter') { const c = new Set(s.catFilter); c.has(id) ? c.delete(id) : c.add(id); setSearch({ catFilter: c }); }
  else if (act === 'cats-manage') categoriesSheet();
  else if (act === 'bulk') bulkSheet([...s.picked].filter((k) => ws.fields[k]));
  else if (act === 'new-perm') { const name = await nameSheet(tx('New group that is not a season'), tx('Permanent'), tx('Create')); if (name) setWs(M.addGroup(S().ws, name, undefined, true)); }
  else if (act === 'g-toggle') setWs(M.toggleGroup(ws, id));
  else if (act === 'f-toggle') setWs(M.fieldVisible(ws, id) ? M.toggleField(ws, id, false) : M.revealField(ws, id));
  else if (act === 't-toggle') setWs(M.toggleType(ws, id, t.dataset.type));
  else if (act === 'search-scope') setSearch({ searchScope: id });
  else if (act === 'names-toggle') { const on = !S().fieldNames; store.set({ fieldNames: on }); savePref('fieldNames', on); }
  else if (act === 'st-toggle') { const on = t.getAttribute('aria-pressed') !== 'true'; setWs(ws.groups.filter((g) => !g.permanent === (id !== 'permanent')).reduce((w, g) => M.toggleType(w, g.id, t.dataset.type, on), ws)); }
  else if (act === 'g-expand') { const ex = new Set(s.expanded); ex.has(id) ? ex.delete(id) : ex.add(id); store.set({ expanded: ex }); }
  else if (act === 'g-style') styleSheet(id);
  else if (act === 'g-menu') groupMenu(id);
  else if (act === 'f-menu') (ws.fields[id]?.trial ? trials.trialMenu(id) : fieldMenu(id));
  else if (act === 'new-trial') { closeLayerSheet(); trials.openBuilder(); }
  else if (act === 'bin') trials.binSheet();
  else if (act === 'new-guide') guides.draw();
  else if (act === 'draw') draw.start();
  else if (act === 'fl-menu') { const [fid, n] = id.split('|'); layerMenu(fid, Number(n)); }
  else if (act === 'l-menu') guides.guideSheet(id);
  else if (act === 'lg-menu') guides.groupSheet(id);
  else if (act === 'lg-toggle') setWs(toggleGuideGroup(ws, id));
  else if (act === 'l-toggle') setWs(toggleGuide(ws, id));
  else if (act === 'lg-all') setWs(toggleAllGuides(ws, !visibleGuides(ws).length));
  else if (act === 'f-zoom') { showField(id); zoomToField(id); }
  else if (images.action(act, id)) return;
  else if (act === 'bg') setWs({ ...ws, background: id });
  else if (act === 'new-group') { const name = await nameSheet(tx('New season'), tx`Season ${new Date().getFullYear()}`, tx('Create')); if (name) setWs(M.addGroup(S().ws, name)); }
  else if (act === 'zone') { const z = await pickZone(tx('Map coordinate system'), ws.zone); if (z && z !== ws.zone) { store.set({ shapesVersion: s.shapesVersion + 1 }); setWs({ ...S().ws, zone: z }); } }
}
function panelInput(e) {
  if (e.target.dataset?.act === 'search') { setSearch({ query: e.target.value }); return; }
  if (e.target.dataset?.act === 'search-season') { setSearch({ searchScope: e.target.value || 'all' }); return; }
  const t = e.target.closest('[data-act="i-opacity"]');
  if (t) images.setOpacity(t.dataset.id, Number(t.value));
}
const closeLayerSheet = () => { if (layerSheet) layerSheet.sheet.close(); };

/** Bring everything of a season into view. @returns {boolean} false when it has nothing on the map */
function zoomToGroup(id, close = true) {
  const g = S().ws.groups.find((x) => x.id === id), ex = g?.fields.length ? mapview.fieldExtent(g.fields) : null;
  if (!ex) return false;
  mapview.fit(ex);
  tellLeftOut();
  if (close) closeLayerSheet();
  return true;
}

/** What is misplaced in a field from a file, per layer: [{n, name, kind, total, found}] (see strays.js). Trials are worked out, never misplaced. */
function straysOf(fieldId) {
  const f = S().ws.fields[fieldId], out = [];
  if (!f || f.trial || epsgInfo(f.epsg)?.kind !== 'utm') return out;
  (shapes[fieldId] || []).forEach((l, n) => { const found = Y.findStrays(l.features); if (found.all.length) out.push({ n, name: f.layers[n].name, kind: f.layers[n].kind, total: l.features.length, found }); });
  return out;
}
/** Zoom to a field. A layer that as a whole lies where it cannot be is not flown to: what is wrong is shown instead. */
function zoomToField(id) {
  const list = straysOf(id);
  if (list.length && list.every((x) => x.found.whole) && list.length === (shapes[id] || []).length) { straysSheet(id); return; }
  mapview.fit(mapview.fieldExtent(id));
  closeLayerSheet();
  tellLeftOut();
}
/** After a zoom: say once what was left out of it as far away, with the way to look at it. */
const toldLeftOut = new Set();
function tellLeftOut() {
  const left = mapview.leftOut();
  if (!left.count) return;
  const key = left.fields.join('|') + left.count;
  if (toldLeftOut.has(key)) return;
  toldLeftOut.add(key);
  const names = left.fields.map((id) => S().ws.fields[id]?.name).filter(Boolean), km = Math.round(left.farthest / 1000);
  const t = toast(tx`${left.count} shape${left.count === 1 ? '' : 's'} in ${names.length === 1 ? tx`"${names[0]}"` : tx`${names.length} layers`} lie${left.count === 1 ? 's' : ''} far from the rest (up to ${km.toLocaleString('en').replace(/,/g, ' ')} km) and ${left.count === 1 ? 'is' : 'are'} left out of the zoom.`, 'warn');
  t.querySelector('span').after(h('button', { class: 'btn small', id: 'strays-open', onclick: () => { t.remove(); left.fields.length === 1 ? straysSheet(left.fields[0]) : allStraysSheet(); } }, tx('Show')));
}
/** Every layer with misplaced shapes. */
function allStraysSheet() {
  const ws = S().ws, rows = [];
  for (const g of ws.groups) for (const id of g.fields) { const list = straysOf(id); if (list.length) rows.push({ id, name: ws.fields[id].name, group: g.name, n: list.reduce((a, x) => a + x.found.all.length, 0) }); }
  const sheet = openSheet({ title: rows.length ? tx`${rows.length} layer${rows.length === 1 ? '' : 's'} with misplaced shapes` : tx('Misplaced shapes'), body: h('div', { id: 'strays-all' },
    rows.length ? rows.map((r) => h('button', { class: 'choice', 'data-id': r.id, onclick: () => { sheet.close(); straysSheet(r.id); } }, h('span', {}, h('div', {}, r.name), h('div', { class: 'sub' }, tx`${r.group}, ${r.n} shape${r.n === 1 ? '' : 's'}`))))
      : h('p', { id: 'strays-none' }, tx('Nothing is misplaced: no shape lies at 0, 0, has degrees for coordinates, or lies far from the rest of its layer.'))) });
}
/** The misplaced shapes of one field, and what can be done about them. */
function straysSheet(fieldId) {
  const f = S().ws.fields[fieldId], list = straysOf(fieldId);
  if (!f) return;
  closeLayerSheet();
  let sheet = null;
  const again = () => { sheet.close(); if (straysOf(fieldId).length) straysSheet(fieldId); else { toast(tx`"${f.name}" has no misplaced shapes any more.`); setTimeout(() => mapview.fit(mapview.fieldExtent(fieldId)), 80); } };
  const feats = (n) => shapes[fieldId][n].features;
  const body = list.length ? list.map((x) => {
    const rows = x.found.all, deg = x.found.degrees;
    const show = (r) => { mapview.setPicked(r.map((i) => ({ kind: x.kind, coords: feats(x.n)[i].coords, epsg: f.epsg })), true); };
    return h('div', { class: 'dupset', 'data-layer': String(x.n) }, f.layers.length > 1 ? h('h4', {}, x.name) : null, h('p', { class: 'st-text' }, Y.straysText(x.found, x.total)),
      h('div', { class: 'fs-tools' },
        deg.length ? h('button', { class: 'btn small primary', 'data-st': 'degrees', onclick: () => {
          const tf = transformer(4326, f.epsg);
          if (!tf) { toast(tx('This coordinate system cannot be converted here.'), 'bad'); return; }
          updateLayer(fieldId, x.n, { features: Y.degreesToMetres(feats(x.n), deg, (p) => tf(p.slice()), x.found.home) });
          toast(tx`${deg.length} shape${deg.length === 1 ? '' : 's'} read as latitude and longitude.`);
          again();
        } }, x.found.whole === 'degrees' ? tx('Read the layer as degrees') : tx`Read the ${deg.length} as degrees`) : null,
        h('button', { class: 'btn small', 'data-st': 'show', onclick: () => { sheet.close(); show(rows); } }, tx('Show on the map')),
        h('button', { class: 'btn small', 'data-st': 'table', onclick: () => { sheet.close(); openTable(fieldId, x.n, { row: rows[0] }); } }, tx('Table…')),
        !x.found.whole && x.kind !== 'plots' ? h('button', { class: 'btn small', 'data-st': 'move', onclick: async () => { if (await moveShapes(fieldId, x.n, rows, false)) again(); } }, tx('Move to a layer…')) : null,
        !x.found.whole ? h('button', { class: 'btn small', 'data-st': 'delete', onclick: async () => {
          if (!(await confirmSheet(tx`Delete ${rows.length} misplaced shape${rows.length === 1 ? '' : 's'}?`, tx`They leave "${f.name}" in this app. The file they came from is not touched.`, tx('Delete')))) return;
          const drop = new Set(rows);
          updateLayer(fieldId, x.n, { features: feats(x.n).filter((_, i) => !drop.has(i)) }, logged`Deleted ${FE.countText(drop.size, S().ws.fields[fieldId].layers[x.n].kind)} from "${S().ws.fields[fieldId].name}" that lay far from the rest`);
          again();
        } }, tx`Delete the ${rows.length}`) : null));
  }) : h('p', { id: 'strays-none' }, tx('Nothing is misplaced in this layer.'));
  sheet = openSheet({ title: tx`Misplaced in "${f.name}"`, body: h('div', { id: 'strays-list' }, body,
    h('p', { class: 'muted' }, tx('A map in metres draws 0, 0 and coordinates in degrees in the sea off West Africa. Zooming leaves such shapes out, so the view stays on your fields.'))) });
}

/** A right click (or a long press on a touch screen) on a row opens the menu its three dots open. */
/** A layer inside a package: a click flies to it and flashes it (a double click opens its table, see panelDouble). */
let layerTimer = 0;
function layerClick(fieldId, n) {
  clearTimeout(layerTimer);
  // waits a moment: when a second click follows at once it is a double click, which opens the table instead
  layerTimer = setTimeout(() => {
    const list = pickedList(fieldId, { layer: n });
    if (!list.length) return;
    showField(fieldId, { layer: n });
    closeLayerSheet();
    mapview.setPicked(list, true);       // fits the view to it; nothing stays marked
    mapview.setPicked(null);
    mapview.flash(list);
  }, 460);
}
/** A click on a layer in the list: its row is marked there (for copy and paste), the list does not scroll, and on the map
 *  nothing stays selected: the shapes flash twice once the view has moved to them. */
function showField(fieldId, only = null) {
  if (!S().ws.fields[fieldId]) return;
  edit.noteLayer(fieldId, only?.layer ?? null);
  edit.clear(false);
  mapview.setPicked(null);
  store.set({ selField: fieldId });
  if (!only) mapview.flash(pickedList(fieldId));
}

/** A double click on a layer in the list opens its table (for a package of several, the one to open is asked). */
// (counted by hand: the list is drawn again after the first click, so the browser's own double click may not come)
let lastRowClick = { key: '', at: 0 };
function panelDouble(act, id) {
  const key = `${act}|${id}`, twice = lastRowClick.key === key && Date.now() - lastRowClick.at < 450;
  lastRowClick = twice ? { key: '', at: 0 } : { key, at: Date.now() };
  if (!twice) return false;
  clearTimeout(layerTimer);
  const [fid, n] = id.split('|');
  closeLayerSheet();
  if (S().ws.fields[fid]?.trial && n === undefined) { openTable(fid, 0); return true; }
  openTable(fid, n === undefined ? null : Number(n));
  return true;
}

function panelContext(e) {
  const row = e.target.closest('.prow');
  const btn = row?.querySelector('[data-act$="-menu"]');
  if (!btn) return;
  e.preventDefault();
  menuAt = { x: e.clientX, y: e.clientY, row: row.getBoundingClientRect() };
  try { btn.click(); } finally { menuAt = null; }      // the menus ask straight away; anything later gets the full sheet
}

/** Open a layer for changes to its shapes, or lock it again; a package of several layers asks which one. */
async function editLayerAsk(fieldId) {
  const f = S().ws.fields[fieldId], now = edit.editing();
  if (!f) return;
  if (now?.fieldId === fieldId) { edit.stop(); return; }
  const able = f.layers.map((l, i) => ({ l, i })).filter((x) => x.l.kind !== 'labels');
  if (!able.length) return;
  let n = able[0].i;
  if (able.length > 1) { const k = await ask(tx`Change which layer of "${f.name}"`, able.map((x) => ({ key: String(x.i), label: x.l.name, sub: counted(x.l.count, KIND_NOUN[x.l.kind]) }))); if (!k) return; n = Number(k); }
  if (await edit.toggle(fieldId, n)) selectField(fieldId, { layer: n, index: -1 });
}

/** The menu of one layer inside a field package (its plots, its AB lines, ...). */
async function layerMenu(fieldId, n) {
  const f = S().ws.fields[fieldId], l = f?.layers[n];
  if (!l) return;
  const on = M.layerVisible(S().ws, M.groupOfField(S().ws, fieldId), f, l);
  const key = await ask(tx`${l.name} of ${f.name}`, [
    { head: tx('View') },
    { key: 'zoom', label: tx('Zoom to'), sub: tx`Selects its ${counted(l.count, KIND_NOUN[l.kind])} and shows them` },
    { key: 'table', label: tx('Table…'), sub: tx('Its shapes with their labels and columns') },
    { key: 'toggle', label: on ? tx('Hide') : tx('Show'), sub: on ? tx('The rest of the package stays as it is') : '' },
    ...(!editBlockOf(fieldId) && l.kind !== 'labels' ? [{ head: tx('Shapes') }, edit.isEditing(fieldId, n) ? { key: 'edit', label: tx('Stop changing its shapes'), sub: tx('Locks the layer again') } : { key: 'edit', label: tx('Change its shapes…'), sub: tx('Move, delete or take shapes to another layer. Asks first; one layer at a time') }] : []),
    { head: tx('The whole package') },
    { key: 'field', label: `${f.name}…`, sub: tx('Rename, colour, move, copy, export or remove the package with all its layers') },
  ]);
  if (key === 'zoom') { selectField(fieldId, { layer: n }); const list = pickedList(fieldId, { layer: n }); if (list.length) { closeLayerSheet(); mapview.setPicked(list, true); } }
  else if (key === 'table') { closeLayerSheet(); openTable(fieldId, n); }
  else if (key === 'toggle') switchLayer(fieldId, n);
  else if (key === 'edit') { closeLayerSheet(); edit.toggle(fieldId, n); }
  else if (key === 'field') (f.trial ? trials.trialMenu(fieldId) : fieldMenu(fieldId));
}

async function groupMenu(id) {
  const g = S().ws.groups.find((x) => x.id === id), i = S().ws.groups.indexOf(g), n = S().ws.groups.length;
  const key = await ask(g.name, forNow([
    { head: tx('View') },
    { key: 'zoom', label: tx('Zoom to') },
    ...(g.fields.length ? [{ key: 'showall', label: tx('Show every layer'), sub: tx('Switches each of its layers on, one by one') }, { key: 'hideall', label: tx('Hide every layer'), sub: tx('Switches each layer off; the season itself stays on') }] : []),
    { key: 'style', label: tx('Colours and labels…') },
    ...(g.fields.some((k) => S().ws.fields[k]?.style) ? [{ key: 'clearstyle', label: tx("Use the group's colours and text for every layer"), sub: tx('Takes away what single layers were given of their own') }] : []),
    { head: tx('Add') },
    ...(g.permanent ? [] : [{ key: 'trial', label: tx('New trial here…'), sub: tx('Design a trial that goes to this season') }]),
    { key: 'draw', label: tx('Draw a new layer here…'), sub: tx('An area, a line or a point, drawn by hand') },
    ...(g.fields.length ? [{ head: tx('Copy and export') }, { key: 'export', label: tx('Export…'), sub: tx('Files or a package for a machine, for all or some of its fields, with boundaries if you like') },
      { key: 'copy', label: tx('Copy the season…'), sub: tx('All its fields and trials, into a new season or another one') }] : []),
    { head: tx('Name and order') },
    { key: 'rename', label: tx('Rename…') },
    ...(i > 0 && !g.locked ? [{ key: 'up', label: tx('Move up'), sub: tx('Groups higher in the list are drawn on top') }] : []),
    ...(i < n - 1 && !g.locked ? [{ key: 'down', label: tx('Move down') }] : []),
    ...(g.fields.length > 1 && !g.locked ? [{ key: 'sortaz', icon: 'order', label: tx('Sort its layers…'), sub: tx('By name A to Z or Z to A, trials first, or most shapes first') }] : []),
    ...(g.fields.length ? [{ key: 'renamemany', icon: 'rename', label: tx('Rename its layers…'), sub: tx('Many names at once: replace text, add before or after, number them; every new name is shown first') }] : []),
    ...(g.fields.length ? [{ key: 'names', label: tx('Layer names to a CSV file'), sub: tx('Fill the column new_name in a spreadsheet, then read the file back') }, { key: 'names-in', label: tx('Update layer names from a CSV file…') }] : []),
    { head: tx('Keep safe') },
    { key: 'history', label: tx('History…'), sub: tx('Who changed what in it') },
    { key: 'protect', label: g.protected ? tx('Allow changes again') : tx('Lock against changes'), sub: g.protected ? tx('Its layers can be changed, moved and removed again') : tx('For a season that is over: its layers cannot be changed, renamed, moved or removed by accident. Looking, colours and export stay.') },
    { key: 'lock', label: g.locked ? tx('Free the order') : tx('Fix the order'), sub: g.locked ? tx('It and its layers can be moved and sorted again') : tx('It keeps its place, and its layers keep theirs') },
    { key: 'remove', label: tx('Remove…'), danger: true },
  ]));
  if (key === 'trial') { noteAction('new-trial'); closeLayerSheet(); trials.openBuilder(null, { groupId: id }); return; }
  if (key === 'draw') { draw.start(null, { groupId: id }); return; }
  if (['export', 'copy', 'remove', 'names-in'].includes(key)) noteAction(key);
  if (key === 'export') { closeLayerSheet(); exporter.open(id); return; }
  if (key === 'copy') { await copyFieldsAsk([...g.fields], tx`Copy the fields of "${g.name}" to`, g); return; }
  if (key === 'clearstyle') { setWs(L.clearLayerStyles(S().ws, id), { style: true }); return; }
  if (key === 'sortaz') {
    const by = await ask(tx`Sort the layers of "${g.name}"`, [{ key: 'az', label: tx('Name, A to Z'), sub: tx('Numbers in the names in order: 2 before 10') }, { key: 'za', label: tx('Name, Z to A') }, { key: 'trials', label: tx('Trials first'), sub: tx('Then by name') }, { key: 'size', label: tx('Most shapes first') }]);
    if (by) setWs(M.sortFields(S().ws, id, by === 'za', by === 'az' || by === 'za' ? 'name' : by));
    return;
  }
  if (key === 'history') { historySheet([g.name, ...g.fields.map((k) => S().ws.fields[k]?.name).filter(Boolean)], tx`History of "${g.name}"`); return; }
  if (key === 'protect') { setWs(M.protectGroup(S().ws, id)); toast(g.protected ? tx`"${g.name}" can be changed again.` : tx`"${g.name}" is protected: its layers cannot be changed until you allow it here.`); return; }
  if (key === 'lock') { setWs(M.lockGroup(S().ws, id)); return; }
  if (key === 'names') { const name = `layer-names_${safeName(g.name)}_${timeStamp(new Date())}.csv`; download(name, L.namesCsv(S().ws, id), 'text/csv'); toast(tx`Saved ${name}. Fill the column new_name and read the file back from this menu.`); return; }
  if (key === 'renamemany') { const shut = g.protected ? g.name : g.fields.map(protectedName).find(Boolean); if (shut) { tellProtected(shut); return; } renameManySheet([...g.fields]); return; }
  if (key === 'names-in') { namesFromFile(); return; }
  if (key === 'showall' || key === 'hideall') { setWs(key === 'showall' ? g.fields.reduce((w, k) => M.revealField(w, k), M.toggleGroup(S().ws, id, true)) : L.setFieldsVisible(S().ws, g.fields, false)); return; }
  if (key === 'style') styleSheet(id);
  else if (key === 'rename') { const name = await nameSheet(tx('Rename season'), g.name); if (name) setWs(M.renameGroup(S().ws, id, name)); }
  else if (key === 'zoom') zoomToGroup(id);
  else if (key === 'up' || key === 'down') setWs(M.moveGroup(S().ws, id, key === 'up' ? -1 : 1));
  else if (key === 'remove') {
    if (g.protected) { tellProtected(g.name); return; }
    const text = g.fields.length ? tx`"${g.name}" and its ${g.fields.length} field${g.fields.length === 1 ? '' : 's'} are removed from this app. Files on your disk are not touched.` : tx`"${g.name}" is removed.`;
    if (!(await confirmSheet(tx('Remove this season?'), text, tx('Remove')))) return;
    if (readOnly()) { tellReadOnly(); return; }      // before the kept shapes go, not after
    const [ws, removed] = M.removeGroup(S().ws, id);
    for (const f of removed) { delete shapes[f]; await dbDelete('fields', f); }
    setWs(ws);
  }
}

const renameField = (ws, id, name) => (ws.fields[id]?.trial ? T.renameTrial(ws, id, name) : { ...ws, fields: { ...ws.fields, [id]: { ...ws.fields[id], name } } });

/** Move one field to another season; when its name carries the old season's year, a name for the new season is offered. */
async function moveFieldAsk(id) {
  const f = S().ws.fields[id], g = M.groupOfField(S().ws, id), others = S().ws.groups.filter((x) => x.id !== g.id);
  const to = await ask(tx`Move "${f.name}" to`, others.map((x) => ({ key: x.id, label: x.name, sub: x.permanent ? tx('not a season') : '' })));
  const target = S().ws.groups.find((x) => x.id === to);
  if (!target) return;
  const hint = L.suggestName(f.name, g.name, target.name);
  let name = f.name;
  if (hint !== f.name) { name = await nameSheet(tx`Name in "${target.name}"`, hint, tx('Move')); if (!name) return; }
  store.set({ expanded: new Set([...S().expanded, to]) });
  setWs(M.moveField(name !== f.name ? renameField(S().ws, id, name) : S().ws, id, to), { style: true });
}

/** Ask for a category (or make a new one). Resolves to its id, or null. */
async function pickCategory(title, current = '') {
  const key = await ask(title, [...L.categoriesOf(S().ws).map((c) => ({ key: c.id, label: c.name, sub: c.id === current ? tx('the category now') : (c.color ? '' : tx('drawn in the colour of its season')) })), { key: '+new', label: tx('A new category…') }], current);
  if (key !== '+new') return key || null;
  return newCategory();
}

async function newCategory() {
  const name = await nameSheet(tx('Name of the new category'), '', tx('Next'));
  if (!name) return null;
  const used = new Set(L.categoriesOf(S().ws).map((c) => c.color));
  const colour = await pickColour({ anchor: lastPressed(), title: tx`Colour of "${name}" (a dot: in use)`, colours: L.CATEGORY_COLOURS, used, custom: false });
  if (!colour) return null;
  try { const ws = L.addCategory(S().ws, name, colour); setWs(ws, { style: true }); return ws.categories.at(-1).id; } catch (e) { toast(e.message, 'bad'); return null; }
}

/** The categories: the built-in ones, and the user's own to rename, recolour or remove. */
async function categoriesSheet() {
  const ws = S().ws, counts = new Map(L.categoryCounts(ws).map((x) => [x.category.id, x.count]));
  const key = await ask(tx('Categories of layers'), [...L.categoriesOf(ws).map((c) => ({ key: c.id, label: c.name, sub: tx`${counts.get(c.id) || 0} field${counts.get(c.id) === 1 ? '' : 's'}${c.builtin ? '' : tx(' · your own')}${c.color ? ` · ${c.color}` : tx(' · the colour of its season')}` })), { key: '+new', label: tx('A new category…') }]);
  if (key === '+new') { await newCategory(); return; }
  const c = (S().ws.categories || []).find((x) => x.id === key);
  if (!c) { if (key) toast(tx('A built-in category cannot be changed. Make a category of your own for another name or colour.')); return; }
  const what = await ask(c.name, [{ key: 'rename', label: tx('Rename…') }, { key: 'colour', label: tx('Change the colour…') }, { key: 'remove', label: tx('Remove…'), danger: true }]);
  if (what === 'rename') { const name = await nameSheet(tx('Rename the category'), c.name); if (name) setWs(L.changeCategory(S().ws, c.id, { name })); }
  else if (what === 'colour') { const colour = await pickColour({ anchor: lastPressed(), title: tx`Colour of "${c.name}"`, colours: L.CATEGORY_COLOURS, value: c.color, custom: false }); if (colour) setWs(L.changeCategory(S().ws, c.id, { color: colour }), { style: true }); }
  else if (what === 'remove') { if (await confirmSheet(tx('Remove this category?'), tx`The fields of "${c.name}" stay and go back to the category Plots.`, tx('Remove'))) { setSearch({ catFilter: new Set([...S().catFilter].filter((k) => k !== c.id)) }); setWs(L.removeCategory(S().ws, c.id), { style: true }); } }
}

const safeName = (s) => String(s).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'layers';

/** Sort the seasons (or the groups outside seasons) and lock or free their order. */
async function orderSheet(permanent) {
  const what = permanent ? tx('groups outside seasons') : 'seasons', mine = S().ws.groups.filter((g) => !!g.permanent === permanent);
  if (!mine.length) { toast(tx`There are no ${what} yet.`); return; }
  const key = await ask(tx`Order of the ${what}`, [
    { key: 'az', label: tx('Sort by name, A to Z'), sub: tx('Numbers count as numbers: Season 2026 comes before Season 2027') }, { key: 'za', label: tx('Sort by name, Z to A'), sub: tx('The newest season on top') },
    { key: 'lock', label: tx('Lock the order of all'), sub: tx('Nothing here is moved or sorted until it is unlocked, and neither are the layers inside') }, { key: 'unlock', label: tx('Unlock all') }]);
  if (key === 'az' || key === 'za') { setWs(M.sortGroups(S().ws, permanent, key === 'za'), { style: true }); if (mine.some((g) => g.locked)) toast(tx('Locked ones kept their place.')); }
  else if (key === 'lock' || key === 'unlock') setWs(M.lockGroups(S().ws, permanent, key === 'lock'));
}

/**
 * Rename many layers together. Rules on the left (find and replace, with case, whole words or a pattern; text
 * before and after; characters off the start and end; letters and spaces; a new name from a pattern with a number,
 * the season or the category), and every new name on the right before anything is done. A new name can be typed
 * over by hand, a layer can be left out, and names that would be the same in one season are marked.
 */
function renameManySheet(ids) {
  const rule = { find: '', replace: '', matchCase: false, wholeWord: false, regex: false, prefix: '', suffix: '', cutStart: 0, cutEnd: 0, letters: '', spaces: '', pattern: '', start: 1, step: 1, digits: 0, order: 'list' };
  const edits = {}, skip = new Set(), rowEls = new Map();
  const go = h('button', { class: 'btn primary', id: 'rn-go' }, tx('Rename')), sum = h('div', { class: 'rn-sum', id: 'rn-sum', 'aria-live': 'polite' });
  const err = h('div', { class: 'note bad', id: 'rn-err', hidden: true });
  const tbody = h('tbody', {});
  const plan = () => L.renamePlan(S().ws, ids, rule, { edits, skip });
  const refresh = () => {
    const p = plan();
    err.hidden = !p.error; err.textContent = p.error;
    for (const r of p.rows) {
      const el = rowEls.get(r.id); if (!el) continue;
      if (document.activeElement !== el.input) el.input.value = r.to;
      el.input.placeholder = r.auto; el.input.disabled = r.skipped;
      el.tr.classList.toggle('changes', r.to !== r.from); el.tr.classList.toggle('clash', r.clash); el.tr.classList.toggle('skipped', r.skipped); el.tr.classList.toggle('edited', r.edited);
      el.undo.hidden = !r.edited;
      el.tr.title = r.clash ? tx('Another layer of this season has this name, or will have it') : r.edited ? tx('Typed by hand: the rules do not change it') : '';
    }
    const n = p.changes.length;
    go.disabled = !n || !!p.error; go.textContent = n ? tx`Rename ${n}` : tx('Rename');
    sum.replaceChildren(n ? tx`${n} of ${p.rows.length} name${p.rows.length === 1 ? '' : 's'} change.` : tx('No name changes yet.'),
      p.clashes ? h('span', { class: 'pwarn' }, tx` ${p.clashes} would be the same as another name in their season.`) : '');
  };
  const set = (k, v) => { rule[k] = v; refresh(); };
  const text = (id, label, k, ph, extra = {}) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
    h('input', { class: 'textfield', type: 'text', id, placeholder: ph, autocomplete: 'off', spellcheck: 'false', oninput: (e) => set(k, e.target.value), ...extra }));
  const num = (id, label, k, min) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
    h('input', { class: 'textfield', type: 'number', id, value: String(rule[k]), min, step: '1', inputmode: 'numeric', oninput: (e) => set(k, e.target.value === '' ? (k === 'start' ? 1 : k === 'step' ? 1 : 0) : Number(e.target.value)) }));
  const check = (id, label, k, tip) => h('label', { class: 'checkrow rn-chk', title: tip }, h('input', { type: 'checkbox', id, onchange: (e) => set(k, e.target.checked) }), label);
  const pick = (id, label, k, options) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
    h('select', { class: 'textfield', id, onchange: (e) => set(k, e.target.value) }, options.map(([v, t]) => h('option', { value: v }, t))));
  const patternIn = text('rn-pattern', tx('New name'), 'pattern', '{name}', { title: tx('Leave empty to keep the name. {name} is the name after the rules above, {n} a number, {season}, {category}, {old} the name it has now') });
  const field = patternIn.querySelector('input');
  const token = (t) => h('button', { class: 'chip rn-token', type: 'button', 'data-token': t, title: tx`Put ${t} in the new name`, onclick: () => {
    const at = field.selectionStart ?? field.value.length, to = field.selectionEnd ?? at;
    field.value = field.value.slice(0, at) + t + field.value.slice(to); field.focus(); field.setSelectionRange(at + t.length, at + t.length); set('pattern', field.value);
  } }, t);
  const section = (title, ...kids) => h('fieldset', { class: 'rn-sec' }, h('legend', {}, title), ...kids);
  const rules = h('div', { class: 'rn-rules' },
    section(tx('Replace text'),
      h('div', { class: 'tb-grid' }, text('rn-find', tx('Find'), 'find', '2026'), text('rn-replace', tx('Replace with'), 'replace', '2027')),
      h('div', { class: 'rn-checks' }, check('rn-case', tx('Match case'), 'matchCase'), check('rn-word', tx('Whole words'), 'wholeWord', tx('Only where the text is not part of a longer word')),
        check('rn-regex', tx('Pattern'), 'regex', tx('A regular expression: \\d is a digit, .* anything, ^ the start, $ the end; $1 in Replace with puts back what the first ( ) found')))),
    section(tx('Add and take off'),
      h('div', { class: 'tb-grid' }, text('rn-prefix', tx('Put before'), 'prefix', '27 '), text('rn-suffix', tx('Put after'), 'suffix', '_2027'),
        num('rn-cut-start', tx('Characters off the start'), 'cutStart', '0'), num('rn-cut-end', tx('Characters off the end'), 'cutEnd', '0'))),
    section(tx('Letters and spaces'),
      h('div', { class: 'tb-grid' }, pick('rn-letters', tx('Letters'), 'letters', L.NAME_CASES), pick('rn-spaces', tx('Spaces'), 'spaces', L.NAME_SPACES))),
    section(tx('Whole new names and numbers'),
      patternIn,
      h('div', { class: 'rn-tokens' }, ['{name}', '{n}', '{season}', '{category}', '{old}'].map(token)),
      h('div', { class: 'tb-grid' }, num('rn-start', tx('First number'), 'start'), num('rn-step', tx('Count by'), 'step'), num('rn-digits', tx('Digits (3 gives 007)'), 'digits', '0'),
        pick('rn-order', tx('Numbers go'), 'order', [['list', tx('In the order of the list')], ['name', tx('By name, A to Z')]]))));
  const p0 = plan();
  for (const r of p0.rows) {
    const input = h('input', { class: 'textfield rn-new', type: 'text', 'data-id': r.id, 'aria-label': tx`New name for ${r.from}`, autocomplete: 'off', spellcheck: 'false',
      oninput: (e) => { edits[r.id] = e.target.value; refresh(); }, onblur: () => refresh() });
    const undo = h('button', { class: 'btn icon small rn-undo', type: 'button', title: tx('Back to the name the rules give'), 'aria-label': tx('Back to the rules'), hidden: true, onclick: () => { delete edits[r.id]; refresh(); } }, '↺');
    const box = h('input', { type: 'checkbox', checked: true, 'data-id': r.id, 'aria-label': tx`Rename ${r.from}`, onchange: (e) => { e.target.checked ? skip.delete(r.id) : skip.add(r.id); refresh(); } });
    const tr = h('tr', { 'data-id': r.id }, h('td', { class: 'rn-tick' }, box), h('td', { class: 'rn-old' }, r.from, new Set(p0.rows.map((x) => x.season)).size > 1 ? h('div', { class: 'sub muted' }, r.season) : ''), h('td', { class: 'rn-to' }, h('div', { class: 'rn-cell' }, input, undo)));
    rowEls.set(r.id, { tr, input, undo });
    tbody.append(tr);
  }
  const all = h('input', { type: 'checkbox', checked: true, 'aria-label': tx('Rename all'), onchange: (e) => { for (const r of p0.rows) { e.target.checked ? skip.delete(r.id) : skip.add(r.id); tbody.querySelector(`input[type=checkbox][data-id="${CSS.escape(r.id)}"]`).checked = e.target.checked; } refresh(); } });
  const reset = h('button', { class: 'btn small', type: 'button', id: 'rn-reset', title: tx('Empty every rule and every name typed by hand') }, tx('Start over'));
  const table = h('div', { class: 'rn-preview' }, sum, err,
    h('div', { class: 'tablewrap rn-wrap', 'data-own-touch': true }, h('table', { class: 'rn-table', id: 'rn-table' },
      h('thead', {}, h('tr', {}, h('th', { class: 'rn-tick' }, all), h('th', {}, tx('Now')), h('th', { title: tx('Type in a box to give that layer a name of your own') }, tx('New name')))), tbody)));
  const sheet = openSheet({ title: tx`Rename ${ids.length} layer${ids.length === 1 ? '' : 's'}`, body: h('div', { class: 'rn' }, rules, table), foot: [reset, h('span', { class: 'grow' }), go] });
  sheet.el.classList.add('rn-sheet');
  reset.onclick = () => {
    for (const k of Object.keys(edits)) delete edits[k];
    Object.assign(rule, { find: '', replace: '', matchCase: false, wholeWord: false, regex: false, prefix: '', suffix: '', cutStart: 0, cutEnd: 0, letters: '', spaces: '', pattern: '', start: 1, step: 1, digits: 0, order: 'list' });
    for (const el of rules.querySelectorAll('input, select')) { if (el.type === 'checkbox') el.checked = false; else if (el.type === 'number') el.value = el.id === 'rn-start' || el.id === 'rn-step' ? '1' : '0'; else el.value = el.tagName === 'SELECT' ? el.options[0].value : ''; }
    refresh();
  };
  go.onclick = async () => {
    const p = plan();
    if (!p.changes.length || p.error) return;
    if (p.clashes && !(await confirmSheet(tx('Rename anyway?'), tx`${p.clashes} new name${p.clashes === 1 ? ' is' : 's are'} the same as another name in the season, for example "${p.rows.find((r) => r.clash).to}". Layers that are here twice can be numbered later under Settings, Find layers that are here twice.`, tx('Rename anyway')))) return;
    let ws = S().ws;
    for (const x of p.changes) ws = renameField(ws, x.id, x.to);
    setWs(ws);
    sheet.close();
    toast(tx`Renamed ${p.changes.length} layer${p.changes.length === 1 ? '' : 's'}. Undo brings the old names back.`);
  };
  refresh();
  sheet.el.querySelector('#rn-find').focus();
}

/** Read a CSV of names (written here, filled in a spreadsheet) and rename the layers it names. */
function namesFromFile() {
  const input = h('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true });
  input.onchange = async () => { const f = input.files[0]; input.remove(); if (f) applyNamesCsv(await f.text(), f.name); };
  document.body.append(input);
  input.click();
}
async function applyNamesCsv(text, fileName = tx('the file')) {
  let out;
  try { out = L.namesFromCsv(S().ws, text); } catch (e) { toast(`${fileName}: ${e.message}`, 'bad'); return; }
  if (!out.changes.length) { toast(tx`${fileName}: no name changes.${out.missed.length ? tx` ${out.missed.length} row${out.missed.length === 1 ? '' : 's'} fit no layer.` : ''}`, out.missed.length ? 'warn' : ''); return; }
  const eg = out.changes[0];
  if (!(await confirmSheet(tx`Rename ${out.changes.length} layer${out.changes.length === 1 ? '' : 's'}?`, tx`For example "${eg.from}" becomes "${eg.to}".${out.missed.length ? tx` ${out.missed.length} row${out.missed.length === 1 ? ' fits' : 's fit'} no single layer and ${out.missed.length === 1 ? 'is' : 'are'} skipped: ${out.missed.slice(0, 5).join(', ')}.` : ''}`, tx('Rename')))) return;
  let ws = S().ws;
  for (const c of out.changes) ws = renameField(ws, c.id, c.to);
  setWs(ws);
  toast(tx`Renamed ${out.changes.length} layer${out.changes.length === 1 ? '' : 's'}.`);
}

// ---- the table of a layer, and what one layer draws differently from its group ---------------------------------

/** Store changed shapes or columns of one layer of a field that came from a file, and draw them again. */
function updateLayer(fieldId, n, { features, columns }, what = '') { return changeLayers([{ fieldId, n, features, columns }], what); }
/**
 * Change the shapes of one or more layers as one step for Undo. Nothing is changed unless every one of them may be.
 * @param {{fieldId: string, n: number, features: object[], columns?: string[]}[]} list
 * @param {string} what how the history calls it @param {(ws: object) => object} also what else changes in the workspace with it
 */
function changeLayers(list, what = '', also = (ws) => ws) {
  for (const x of list) {
    const f = S().ws.fields[x.fieldId];
    if (!f || f.trial || !shapes[x.fieldId]?.[x.n]) return false;
    if (editBlockOf(x.fieldId)) { tellEditBlock(x.fieldId); return false; }
  }
  let ws = S().ws;
  for (const { fieldId, n, features, columns } of list) {
    const f = ws.fields[fieldId];
    shapes[fieldId] = shapes[fieldId].map((x, i) => (i === n ? { ...x, features } : x));
    dbPut('fields', { id: fieldId, layers: shapes[fieldId] }).catch(() => toast(tx('The change could not be kept in this browser.'), 'bad'));
    ws = { ...ws, fields: { ...ws.fields, [fieldId]: { ...f, layers: f.layers.map((l, i) => (i === n ? { ...l, columns: columns || l.columns, count: features.length } : l)) } } };
    mapview.dropField(fieldId);
  }
  store.set({ shapesVersion: S().shapesVersion + 1 });
  // a change of values or places alone does not show in the workspace: it is named here, so it is in the history and can be undone
  setWs(also(ws), { style: true, what: what || logged`Changed ${list.map((x) => `"${ws.fields[x.fieldId].name}"`).join(' and ')}` });
  contentChange();       // shapes and values live outside the workspace: their change is said here
  return true;
}
const setLayerStyle = (fieldId, patch) => setWs(L.setLayerStyle(S().ws, fieldId, patch), { style: true });

/** A new layer with one hand-drawn shape; returns the id of its field. */
async function addDrawnField(groupId, name, kind, epsg, feature) {
  const pg = S().ws.groups.find((g) => g.id === groupId);
  if (readOnly()) { tellReadOnly(); return null; }
  if (pg?.protected) { tellProtected(pg.name); return null; }
  const item = M.fieldFromLayers(M.freeFieldName(S().ws, groupId, name), { epsg, layers: [{ name, kind, columns: [], features: [feature] }] }, DRAWN_SOURCE);
  shapes[item.field.id] = item.shapes;
  try { await dbPut('fields', { id: item.field.id, layers: item.shapes }); } catch { toast(tx('The shape could not be kept in this browser.'), 'bad'); }
  store.set({ shapesVersion: S().shapesVersion + 1 });
  let ws = S().ws;
  if (!ws.zone) ws = { ...ws, zone: epsg };
  setWs(M.addFields(ws, groupId, [item.field]), { style: true });
  return item.field.id;
}

const shownNoteCache = new WeakMap();
/** What the map shows of the notes now: null when hidden or none. */
function shownNotes(ws) {
  if (ws.notesOff || !ws.notes?.length) return null;
  let list = shownNoteCache.get(ws.notes);
  if (!list) { list = ws.notes.map((n) => ({ id: n.id, at: n.at, epsg: n.epsg, title: noteTitle(n.text, 28), done: !!n.done })); shownNoteCache.set(ws.notes, list); }
  return list;
}

/** Coordinates of a layer in the map's zone, and back. null when the systems cannot be converted. */
function toZone(fieldId, coords) {
  const f = S().ws.fields[fieldId], tf = f && transformer(f.epsg, S().ws.zone || f.epsg);
  return tf ? coords.map((p) => tf(p.slice())) : null;
}
function fromZone(fieldId, coords) {
  const f = S().ws.fields[fieldId], tf = f && transformer(S().ws.zone || f.epsg, f.epsg);
  return tf ? coords.map((p) => tf(p.slice())) : null;
}

/**
 * Every shape, in the map's zone, for tools that measure and compare.
 * @param o {{groupIds?: string[], kinds?: string[], visibleOnly?: boolean, skipField?: string}}
 */
function zoneShapes(o = {}) {
  const ws = S().ws, out = [];
  for (const g of ws.groups) {
    if (o.groupIds && !o.groupIds.includes(g.id)) continue;
    for (const fid of g.fields) {
      const f = ws.fields[fid];
      if (!f || fid === o.skipField) continue;
      const tf = transformer(f.epsg, ws.zone || f.epsg);
      if (!tf) continue;
      (shapes[fid] || []).forEach((layer, n) => {
        const l = f.layers[n];
        if (!l || l.kind === 'labels' || (o.kinds && !o.kinds.includes(l.kind)) || (o.visibleOnly && !M.layerVisible(ws, g, f, l))) return;
        layer.features.forEach((ft, i) => {
          if (ft.removed || !ft.coords?.length) return;
          out.push({ fieldId: fid, n, i, kind: l.kind === 'ab' ? 'lines' : l.kind, coords: ft.coords.map((p) => tf(p.slice())), label: ft.label || '', category: ft.category || '', season: g.name, groupId: g.id, fieldName: f.name });
        });
      });
    }
  }
  return out;
}

/** A zone around all shapes of a layer. */
function zoneAroundField(fieldId) {
  const list = zoneShapes({ skipField: null }).filter((x) => x.fieldId === fieldId).map((x) => ({ kind: x.kind, coords: x.coords }));
  if (!list.length) { toast(tx('This layer has no shapes to put a zone around.')); return; }
  mapTools.buffer(list, tx`"${S().ws.fields[fieldId].name}"`, fieldId);
}

/** The field outline in the map's zone, or null. */
function outlineRing() {
  const o = S().ws.outline, ft = o && shapes[o.fieldId]?.[o.layer]?.features[o.index];
  return ft && ft.coords.length >= 3 ? toZone(o.fieldId, ft.coords) : null;
}

/** Keep an area that a tool made (in the map's zone) as a new layer. */
async function keepArea(ring, name) {
  const open = S().ws.groups.filter((g) => !g.protected);
  if (!open.length) { toast(tx('Every group is protected; make a new group to keep it in.'), 'warn'); return null; }
  const gid = open.length === 1 ? open[0].id : await ask(tx('Keep it in which group?'), open.map((g) => ({ key: g.id, label: g.name, sub: g.permanent ? tx('Not tied to a season') : '' })), (open.find((g) => g.permanent) || open[0]).id);
  if (!gid) return null;
  const label = await nameSheet(tx('Name of the new layer'), name, tx('Keep'));
  if (!label) return null;
  const id = await addDrawnField(gid, label, 'plots', S().ws.zone, D.newFeature('plots', ring, label));
  if (id) toast(tx`Kept as the layer "${S().ws.fields[id]?.name || label}".`);
  return id;
}

async function openTable(fieldId, n = null, start = {}) {
  const f = S().ws.fields[fieldId];
  if (!f) return;
  if (n === null && f.layers.length > 1) { const k = await ask(tx`Which layer of "${f.name}"`, f.layers.map((l, i) => ({ key: String(i), label: l.name, sub: counted(l.count, KIND_NOUN[l.kind]) }))); if (k === null || k === undefined || k === '') return; n = Number(k); }
  table.open(fieldId, n ?? 0, start);
}

async function layerColourSheet(fieldId, anchor = null) {
  const f = S().ws.fields[fieldId], cur = f.style?.color || '';
  anchor = anchor || lastPressed() || [...document.querySelectorAll(`[data-act="f-menu"][data-id="${CSS.escape(fieldId)}"]`)].find((b) => b.offsetParent);
  const key = await pickColour({ anchor, title: tx`Colour of "${f.name}"`, colours: L.LAYER_COLOURS, value: cur || '-', none: tx('The colour of its group or category') });
  if (key) setLayerStyle(fieldId, { color: key === '-' ? '' : key });
}

/**
 * Move or copy shapes to another layer of the same kind in the same group, or to a new layer there.
 * @returns {Promise<boolean>} true when it was done
 */
async function moveShapes(fieldId, n, rows, copy = false) {
  const ws = S().ws, f = ws.fields[fieldId], l = f?.layers[n], g = M.groupOfField(ws, fieldId);
  if (!f || !l || !g || f.trial || !rows.length) return false;
  if (g.protected) { tellProtected(g.name); return false; }
  if (readOnly()) { tellReadOnly(); return false; }
  if (!copy && editBlockOf(fieldId)) { tellEditBlock(fieldId); return false; }
  const kinds = l.kind === 'points' ? ['points'] : l.kind === 'plots' ? ['plots'] : ['lines', 'ab'], targets = [];
  for (const id of g.fields) { const o = ws.fields[id]; if (!o || o.trial || o.epsg !== f.epsg || editBlockOf(id)) continue;       // a locked layer takes no shapes
    o.layers.forEach((ol2, i) => { if (kinds.includes(ol2.kind) && !(id === fieldId && i === n)) targets.push({ key: `${id}|${i}`, label: o.layers.length > 1 ? `${o.name}: ${ol2.name}` : o.name, sub: counted(ol2.count, KIND_NOUN[ol2.kind]) }); }); }
  const what = FE.countText(rows.length, l.kind);
  const key = await ask(tx`${copy ? tx('Copy') : tx('Move')} ${what} to a layer of "${g.name}"`, [{ key: '+new', label: tx('A new layer…'), sub: tx`In "${g.name}"` }, ...targets]);
  if (!key) return false;
  const from = shapes[fieldId][n].features;
  // the shapes leave their layer and come into the other in one step, or nothing happens
  const said = (toName) => (copy ? logged`Copied ${FE.shapesText(from, rows, l.kind)} from "${f.name}" to "${toName}"` : logged`Moved ${FE.shapesText(from, rows, l.kind)} from "${f.name}" to "${toName}"`);
  const outline = (ws2) => (copy ? ws2 : { ...ws2, outline: FE.outlineAfterRemove(ws2.outline, fieldId, n, rows) });
  if (key === '+new') {
    const name = await nameSheet(tx('Name of the new layer'), '', tx('Create'));
    if (!name) return false;
    const out = A.moveRows(from, [], rows, copy), cols = A.columnsOf(l.columns, out.to);
    const item = M.fieldFromLayers(M.freeFieldName(S().ws, g.id, name), { epsg: f.epsg, layers: [{ name, kind: l.kind, columns: cols, features: out.to }] }, logged('made here'));
    if (f.category) item.field.category = f.category;
    if (!copy && editBlockOf(fieldId)) { tellEditBlock(fieldId); return false; }
    await dbPut('fields', { id: item.field.id, layers: item.shapes });       // kept before anything leaves the old layer
    shapes[item.field.id] = item.shapes;
    if (!changeLayers(copy ? [] : [{ fieldId, n, features: out.from }], said(item.field.name), (ws2) => M.addFields(outline(ws2), g.id, [item.field]))) { delete shapes[item.field.id]; await dbDelete('fields', item.field.id); return false; }
    toast(tx`${copy ? tx('Copied') : tx('Moved')} ${what} to the new layer "${item.field.name}".`);
    return true;
  }
  const [toId, toN] = key.split('|'), ti = Number(toN), out = A.moveRows(from, shapes[toId][ti].features, rows, copy);
  const into = { fieldId: toId, n: ti, features: out.to, columns: A.columnsOf(S().ws.fields[toId].layers[ti].columns, out.to) };
  if (!changeLayers(copy ? [into] : [{ fieldId, n, features: out.from }, into], said(S().ws.fields[toId].name), outline)) return false;
  toast(tx`${copy ? tx('Copied') : tx('Moved')} ${what} to "${S().ws.fields[toId].name}".`);
  return true;
}

/** One action for all ticked fields. */
/** Layers that an action from the ticks is done with are no longer ticked, so they do not ride along with the next one. */
function untick(ids) { const p = new Set(S().picked); for (const id of ids) p.delete(id); store.set({ picked: p }); }
async function bulkSheet(ids) {
  if (!ids.length) return;
  const n = tx`${ids.length} field${ids.length === 1 ? '' : 's'}`;
  const key = await ask(tx`${n} ticked`, [
    { key: 'export', label: tx('Export…'), sub: tx('Files, Google My Maps KML as plots or as outlines, or a package for a machine') },
    { key: 'rename', label: tx('Rename…'), sub: tx('Replace text, add before or after, change letters, number them; every new name is shown first') },
    { key: 'category', label: tx('Set the category…') }, { key: 'show', label: tx('Show on the map') }, { key: 'hide', label: tx('Hide on the map') },
    { key: 'move', label: tx('Move to a season…') }, { key: 'copy', label: tx('Copy to a season…') }, { key: 'remove', label: tx('Remove…'), danger: true }]);
  const ws = S().ws, groupsOf = new Set(ids.map((id) => M.groupOfField(ws, id)?.id));
  if (key && ['move', 'remove', 'rename'].includes(key)) { const shut = ids.map(protectedName).find(Boolean); if (shut) { tellProtected(shut); return; } }
  if (key === 'export') { closeLayerSheet(); groupsOf.size === 1 ? exporter.open([...groupsOf][0], { fields: ids }) : exporter.open(null, { fields: ids, name: tx('Ticked layers') }); }
  else if (key === 'rename') renameManySheet(ids);
  else if (key === 'category') { const c = await pickCategory(tx`Category for ${n}`); if (c) { setWs(L.setFieldCategory(S().ws, ids, c), { style: true }); untick(ids); } }
  else if (key === 'show' || key === 'hide') { setWs(key === 'show' ? ids.reduce((w, k) => M.revealField(w, k), ws) : L.setFieldsVisible(ws, ids, false)); untick(ids); }
  else if (key === 'copy') { if (await copyFieldsAsk(ids, tx`Copy ${n} to`, groupsOf.size === 1 ? ws.groups.find((g) => g.id === [...groupsOf][0]) : null)) untick(ids); }
  else if (key === 'move') {
    const to = await ask(tx`Move ${n} to`, ws.groups.map((x) => ({ key: x.id, label: x.name, sub: x.permanent ? tx('not a season') : '' })));
    const target = S().ws.groups.find((x) => x.id === to);
    if (!target) return;
    const hints = ids.map((id) => { const f = S().ws.fields[id]; return [id, f.name, L.suggestName(f.name, M.groupOfField(S().ws, id)?.name, target.name)]; }).filter(([id, a, b]) => a !== b && M.groupOfField(S().ws, id)?.id !== to);
    const rename = hints.length ? await confirmSheet(tx`Rename to match "${target.name}"?`, tx`${hints.length} name${hints.length === 1 ? '' : 's'} would change, for example "${hints[0][1]}" to "${hints[0][2]}". Close this to move without renaming.`, tx('Rename and move')) : false;
    let next = S().ws;
    if (rename) for (const [id, , b] of hints) next = renameField(next, id, b);
    for (const id of ids) next = M.moveField(next, id, to);
    store.set({ expanded: new Set([...S().expanded, to]) });
    setWs(next, { style: true });
    untick(ids);
    toast(tx`Moved ${n} to "${target.name}"${rename ? tx` and renamed ${hints.length}` : ''}.`);
  } else if (key === 'remove') {
    if (readOnly()) { tellReadOnly(); return; }
    const trialsIn = ids.filter((id) => ws.fields[id]?.trial).length;
    if (!(await confirmSheet(tx`Remove ${n}?`, tx`They leave this app; files on your disk are not touched.${trialsIn ? tx` ${trialsIn} trial${trialsIn === 1 ? ' goes' : 's go'} to the bin and can be brought back.` : ''}`, tx('Remove')))) return;
    let next = S().ws;
    for (const id of ids) {
      const f = next.fields[id];
      if (!f) continue;
      delete shapes[id];
      if (f.trial) { mapview.dropField(id); next = T.binTrial(next, id); } else { await dbDelete('fields', id); next = M.removeField(next, id); }
    }
    store.set({ picked: new Set() });
    setWs(next);
  }
}

/**
 * Copy fields (trials too) into a season. to: a season id, or null for a new season named newName.
 * A copy keeps its place on the map; in the same season it gets "copy" after its name.
 */
async function copyFields(ids, to, newName = '') {
  const when = new Date();
  let ws = S().ws;
  if (!to) { ws = M.addGroup(ws, newName || tx('New season')); to = ws.groups.at(-1).id; setWs(ws); }
  const items = [];
  for (const id of ids) {
    const f = S().ws.fields[id];
    if (!f || !shapes[id]) continue;
    const from = M.groupOfField(S().ws, id), target = S().ws.groups.find((x) => x.id === to), hinted = from?.id === to ? f.name : L.suggestName(f.name, from?.name, target?.name);
    const name = M.freeFieldName({ ...S().ws, fields: { ...S().ws.fields, ...Object.fromEntries(items.map((it) => [it.field.id, it.field])) }, groups: S().ws.groups.map((g) => (g.id === to ? { ...g, fields: [...g.fields, ...items.map((it) => it.field.id)] } : g)) }, to, hinted);
    try { items.push(f.trial ? T.copyTrialField(f, name, when) : { field: M.copyField(f, name), shapes: structuredClone(shapes[id]) }); }
    catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
  }
  if (!items.length) return null;
  const g = await addFieldsToGroup(items, '', false, to);
  toast(tx`Copied ${items.length} field${items.length === 1 ? '' : 's'} to "${g.name}".`);
  return g;
}

/**
 * Fields from another workspace (a colleague's copy) into this one: each goes into the season of the same name,
 * made when there is none. @returns how many were added
 */
async function takeFields(parsed, ids) {
  const when = new Date(), from = parsed.workspace, byGroup = new Map();
  for (const id of ids) {
    const f = from.fields[id], g = from.groups.find((x) => x.fields.includes(id));
    if (!f || !g) continue;
    if (!byGroup.has(g.name)) byGroup.set(g.name, { permanent: !!g.permanent, list: [] });
    byGroup.get(g.name).list.push(f);
  }
  let n = 0;
  for (const [name, { permanent, list }] of byGroup) {
    let ws = S().ws, target = ws.groups.find((g) => g.name === name && !!g.permanent === permanent);
    if (!target) { ws = M.addGroup(ws, name, undefined, permanent); setWs(ws); target = S().ws.groups.at(-1); }
    const items = [];
    for (const f of list) {
      const nm = M.freeFieldName(S().ws, target.id, f.name);
      try { items.push(f.trial ? T.copyTrialField(f, nm, when) : { field: M.copyField(f, nm), shapes: structuredClone(parsed.shapes[f.id] || []) }); } catch (e) { toast(`${f.name}: ${e.message}`, 'bad'); }
    }
    const usable = items.filter((it) => it.field.trial || it.shapes?.length);
    if (usable.length && await addFieldsToGroup(usable, name, false, target.id)) n += usable.length;
  }
  return n;
}

const FARM_SOURCE = 'Farm boundary', FARMS_GROUP = tx('Farms'), FARMS_GROUPS = ['Farms', 'Gårder'];       // made in either language, it is the same group
/**
 * A polygon of a layer as the boundary of a farm (an existing one, or a new one). The shape is copied into a layer
 * of its own in the group "Farms", so it is kept and edited apart from where it came from.
 */
async function farmBoundaryFrom(fieldId, n, index) {
  const f = S().ws.fields[fieldId], feat = shapes[fieldId]?.[n]?.features?.[index];
  if (!f || !feat) return null;
  if (readOnly()) { tellReadOnly(); return null; }
  const farms = normalizeFarms(S().ws.farms);
  let key = await ask(tx('Boundary of which farm?'), [...farms.map((x) => ({ key: x.id, label: x.name, sub: x.boundary && S().ws.fields[x.boundary] ? tx`Replaces its boundary now: ${S().ws.fields[x.boundary].name}` : tx('Has no boundary yet') })), { key: '+new', label: tx('A new farm…') }]);
  if (!key) return null;
  let farm = farms.find((x) => x.id === key);
  if (key === '+new') {
    const name = await nameSheet(tx('Name of the farm'), '', tx('Create'));
    if (!name) return null;
    if (farms.some((x) => x.name.toLowerCase() === name.trim().toLowerCase())) { toast(tx`There is a farm named "${name.trim()}" already: choose it in the list instead.`, 'warn'); return null; }
    farm = { id: `farm-${Date.now().toString(36)}`, name: name.trim(), boundary: null };
  }
  const shape = { ...structuredClone(feat), label: farm.name };
  const own = farm.boundary && S().ws.fields[farm.boundary]?.source === FARM_SOURCE ? farm.boundary : null;
  if (own && S().ws.fields[own].epsg === f.epsg) {
    // the farm has a boundary layer of its own already: its shape is replaced, the layer stays
    updateLayer(own, 0, { features: [shape] });
  } else {
    let ws = S().ws, g = ws.groups.find((x) => x.permanent && FARMS_GROUPS.includes(x.name));
    if (!g) { ws = M.addGroup(ws, FARMS_GROUP, undefined, true); g = ws.groups.at(-1); }
    const name = M.freeFieldName(ws, g.id, tx`${farm.name} boundary`);
    const item = M.fieldFromLayers(name, { epsg: f.epsg, layers: [{ name, kind: 'plots', columns: [], features: [shape] }] }, FARM_SOURCE);
    shapes[item.field.id] = item.shapes;
    try { await dbPut('fields', { id: item.field.id, layers: item.shapes }); } catch { toast(tx('The boundary could not be kept in this browser.'), 'bad'); }
    store.set({ shapesVersion: S().shapesVersion + 1 });
    if (!setWs(M.addFields(ws, g.id, [item.field]), { style: true })) return null;
    farm = { ...farm, boundary: item.field.id };
  }
  const list = farms.some((x) => x.id === farm.id) ? farms.map((x) => (x.id === farm.id ? { ...x, boundary: farm.boundary } : x)) : [...farms, farm];
  setWs({ ...S().ws, farms: normalizeFarms(list) });
  toast(tx`This shape is now the boundary of ${farm.name}, kept as its own layer in "${FARMS_GROUP}": edit it there. Fields inside it belong to ${farm.name}.`);
  return farm;
}

/** The farms: a name and the layer whose areas are its boundary. Resolves when closed. */
function farmsSheet() {
  return new Promise((resolve) => {
    const ws = S().ws, list = normalizeFarms(ws.farms).map((f) => ({ ...f }));
    const areas = Object.values(ws.fields).filter((f) => !f.trial && f.layers?.some((l) => l.kind === 'plots')).sort((a, b) => a.name.localeCompare(b.name));
    const box = h('div', { id: 'farm-list', class: 'trlist' }), err = h('p', { class: 'pwerr', id: 'farm-error', role: 'alert' });
    const paint = () => box.replaceChildren(...list.map((f, i) => h('div', { class: 'farmrow', 'data-i': String(i) },
      h('label', { class: 'trcell' }, h('span', { class: 'trlab' }, tx('Name')), h('input', { class: 'textfield', type: 'text', value: f.name, 'aria-label': tx('Farm name'), placeholder: tx('Farm name'), 'data-key': 'name', oninput: (e) => { f.name = e.target.value; err.textContent = ''; } })),
      h('label', { class: 'trcell' }, h('span', { class: 'trlab' }, tx('Boundary')), h('select', { class: 'textfield', 'aria-label': tx('Boundary layer'), 'data-key': 'boundary', onchange: (e) => { f.boundary = e.target.value || null; } },
        h('option', { value: '' }, tx('No boundary (a name only)')), ...areas.map((a) => h('option', { value: a.id, selected: a.id === f.boundary ? true : null }, a.name)))),
      h('button', { class: 'iconbtn', 'aria-label': tx`Remove ${f.name || tx('this farm')}`, onclick: () => { list.splice(i, 1); paint(); } }, '✕'))));
    paint();
    const save = () => {
      const names = new Set();
      for (const f of list) { const n = f.name.trim().toLowerCase(); if (!n) { err.textContent = tx('Each farm needs a name.'); return; } if (names.has(n)) { err.textContent = tx`There are two farms named "${f.name.trim()}".`; return; } names.add(n); }
      const clean = normalizeFarms(list.map((f, i) => ({ ...f, id: f.id || `farm-${Date.now().toString(36)}-${i}` })));
      if (JSON.stringify(clean) !== JSON.stringify(normalizeFarms(S().ws.farms))) setWs({ ...S().ws, farms: clean });
      sheet.close();
    };
    const sheet = openSheet({ title: tx('Farms'), onClose: () => resolve(),
      body: [h('p', { class: 'muted' }, tx('A farm\'s boundary is a layer of areas, such as an outline you drew or imported. A field whose middle lies inside it belongs to that farm, and the machine export fills in the farm by itself. You can still type another farm there.')), box, err,
        h('button', { class: 'btn', id: 'farm-add', onclick: () => { list.push({ id: '', name: '', boundary: null }); paint(); box.querySelector('.farmrow:last-child input')?.focus(); } }, tx('Add a farm'))],
      foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'farm-save', onclick: save }, tx('Save'))] });
  });
}

/** Layers of a colleague's copy in the place of the master's: [[id in the copy, id in the master], ...]. */
async function replaceFields(parsed, pairs) {
  let ws = S().ws, n = 0;
  const fields = { ...ws.fields };
  for (const [cid, mid] of pairs) {
    const f = parsed.workspace.fields[cid], was = fields[mid];
    if (!f || !was) continue;
    if (protectedName(mid)) { tellProtected(protectedName(mid)); continue; }
    fields[mid] = { ...f, id: mid, visible: was.visible };
    if (!f.trial) { shapes[mid] = structuredClone(parsed.shapes[cid] || []); await dbPut('fields', { id: mid, layers: shapes[mid] }); }
    mapview.dropField(mid);
    n++;
  }
  if (!n) return 0;
  ws = { ...ws, fields };
  addTrialShapes(ws);
  store.set({ shapesVersion: S().shapesVersion + 1 });
  setWs(ws, { style: true });
  contentChange();
  return n;
}

/** Ask where a copy should go, then copy. */
async function copyFieldsAsk(ids, title, fromGroup) {
  const key = await ask(title, [...S().ws.groups.map((x) => ({ key: x.id, label: x.name, sub: x.id === fromGroup?.id ? tx('the same season') : tx`${x.fields.length} field${x.fields.length === 1 ? '' : 's'}` })), { key: '+new', label: tx('A new season…') }]);
  if (!key) return null;
  if (key !== '+new') return copyFields(ids, key);
  const name = await nameSheet(tx('Name of the new season'), fromGroup ? tx`${fromGroup.name} copy` : tx('New season'));
  return name ? copyFields(ids, null, name) : null;
}

async function fieldMenu(id) {
  const f = S().ws.fields[id], g = M.groupOfField(S().ws, id);
  const others = S().ws.groups.filter((x) => x.id !== g.id);
  const key = await ask(f.name, forNow([
    { head: tx('View') },
    { key: 'zoom', label: tx('Zoom to') },
    { key: 'table', label: tx('Table…'), sub: tx('Every shape with its label and columns; type in the cells, add columns, find a shape on the map') },
    { key: 'details', label: tx('Details'), sub: tx('Season, file, coordinate system, what it holds and who changed it last') },
    { key: 'history', label: tx('History…'), sub: tx('Who changed what in it') },
    { head: tx('Look') },
    { key: 'colour', label: tx('Colour…'), sub: f.style?.color ? tx`Its own: ${f.style.color}` : tx('Now the colour of its group or category') },
    { key: 'category', label: tx('Category…'), sub: tx`Now ${L.categoryOf(S().ws, f).name}` },
    { key: 'rename', label: tx('Rename…') },
    { head: tx('Shapes') },
    ...(editBlockOf(id) === 'view' ? [] : [edit.editing()?.fieldId === id ? { key: 'edit', label: tx('Stop changing its shapes'), sub: tx('Locks the layer again') } : { key: 'edit', label: tx('Change its shapes…'), sub: tx('Move, delete or take shapes to another layer. Asks first; one layer at a time') }]),
    ...(readOnly() ? [] : f.layers.some((l) => ['plots', 'lines', 'points'].includes(l.kind)) ? [{ key: 'draw', label: tx('Add shapes by hand…'), sub: tx('Draw more of what this layer holds; they are added to it until you press Done') }] : []),
    ...(!readOnly() && f.layers.some((l) => l.kind === 'plots') ? [{ key: 'totrial', label: tx('Edit in the trial builder…'), sub: tx('Makes a trial from its plots and AB lines, to change rows, sizes and lines. This field stays as it is') }] : []),
    ...(straysOf(id).length ? [{ key: 'strays', label: tx('Misplaced shapes…'), sub: straysOf(id).map((x) => Y.straysText(x.found, x.total)).join(' ') }] : []),
    { key: 'zone', label: tx('Zone around it…'), sub: tx('A zone of a set width around all its shapes, and what else comes into it') },
    { head: tx('Place in the list') },
    ...(g.fields.indexOf(id) > 0 && !g.locked ? [{ key: 'up', label: tx('Move up'), sub: tx('Of two layers of a kind, the higher one is drawn on top') }] : []), ...(g.fields.indexOf(id) < g.fields.length - 1 && !g.locked ? [{ key: 'down', label: tx('Move down') }] : []),
    ...(others.length ? [{ key: 'move', label: tx('Move to another season…') }] : []), { key: 'copy', label: tx('Copy to a season…'), sub: tx('The copy stays at the same place on the map') },
    { head: tx('Export') },
    { key: 'export', label: tx('Export…'), sub: tx('GeoJSON, KML, Shapefile, or a package for a tractor or seeder') },
    { head: tx('Keep safe') },
    { key: 'protect', label: f.protected ? tx('Allow changes again') : tx('Lock against changes'), sub: f.protected ? tx('It can be changed, moved and removed again') : tx('Its shapes, name and place cannot be changed, moved or removed by accident. Looking, colours and export stay.') },
    { key: 'remove', label: tx('Remove…'), danger: true }]));
  if (key === 'history') { historySheet([f.name], tx`History of "${f.name}"`); return; }
  if (key === 'protect') { if (setWs(M.protectField(S().ws, id)) !== false) toast(f.protected ? tx`"${f.name}" can be changed again.` : tx`"${f.name}" is locked against changes.`); return; }
  if (key === 'copy') { await copyFieldsAsk([id], tx`Copy "${f.name}" to`, g); return; }
  if (key === 'zone') { closeLayerSheet(); zoneAroundField(id); return; }
  if (key && (g.protected || f.protected) && !['zoom', 'export', 'table', 'colour', 'copy', 'details', 'category', 'strays', 'history', 'protect'].includes(key)) { tellProtected(f.protected ? f.name : g.name); return; }
  if (key === 'draw') { draw.editLayer(id); return; }
  if (key === 'totrial') { closeLayerSheet(); trials.fromField(id); return; }
  if (key === 'edit') { closeLayerSheet(); editLayerAsk(id); return; }
  if (key && !['zoom', 'colour', 'details', 'category', 'rename', 'up', 'down'].includes(key) && !(key === 'table' && draw.editing()?.fieldId === id)) noteAction(key === 'table' ? 'table-other' : key);
  if (key === 'table') { closeLayerSheet(); openTable(id); return; }
  if (key === 'colour') { layerColourSheet(id); return; }
  if (key === 'up' || key === 'down') { setWs(M.stepField(S().ws, id, key === 'up' ? -1 : 1), { style: true }); return; }
  if (key === 'export') { closeLayerSheet(); exporter.open(g.id, { fields: [id] }); return; }
  if (key === 'rename') { const name = await nameSheet(tx('Rename the layer'), f.name); if (name && name !== f.name) setWs(renameField(S().ws, id, name)); return; }
  if (key === 'strays') { straysSheet(id); return; }
  if (key === 'zoom') zoomToField(id);
  else if (key === 'move') {
    await moveFieldAsk(id);
  } else if (key === 'category') {
    const c = await pickCategory(tx`Category of "${f.name}"`, L.categoryOf(S().ws, f).id);
    if (c) setWs(L.setFieldCategory(S().ws, [id], c), { style: true });
  } else if (key === 'details') {
    openSheet({ title: f.name, body: [h('div', { class: 'tablewrap', 'data-own-touch': true }, h('table', {}, [
      [tx('Season'), g.name], [tx('Last changed'), (() => { const e = H.linesAbout(S().ws, f.name)[0]; return e ? tx`${releaseTime(e.at)} by ${tx(e.by)}: ${shownText(e.what)}` : tx('Nothing written down yet'); })()], [tx('From file'), shownText(f.source || '-')], [tx('Coordinate system'), `${zoneName(f.epsg)} (EPSG ${f.epsg})`], [tx('Conversion to the map'), conversionName(f.epsg, S().ws.zone)],
      ...f.layers.map((l) => [l.name, counted(l.count, KIND_NOUN[l.kind])]),
    ].map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, String(v))))))] });
  } else if (key === 'remove') {
    if (!(await confirmSheet(tx('Remove this field?'), tx`"${f.name}" is removed from this app. The file it came from is not touched.`, tx('Remove')))) return;
    if (readOnly()) { tellReadOnly(); return; }      // before the kept shapes go, not after
    delete shapes[id]; await dbDelete('fields', id);
    setWs(M.removeField(S().ws, id));
  }
}

/** Layers that are here twice: the same shapes, or one name twice in a season. */
/** Hide a layer that is on the map, or show it whatever hides it (its field, its season or its layer type). */
function switchLayer(fieldId, n) {
  const ws = S().ws, f = ws.fields[fieldId];
  if (!f?.layers[n]) return;
  setWs(M.layerVisible(ws, M.groupOfField(ws, fieldId), f, f.layers[n]) ? M.toggleLayer(ws, fieldId, n, false) : M.revealLayer(ws, fieldId, n));
}

let dupSeasons = null;      // the seasons the doubles are looked for in: null = all
async function removeLayers(list) {
  if (readOnly()) { tellReadOnly(); return false; }
  const shut = list.find((x) => protectedName(x.id));
  if (shut) { tellProtected(protectedName(shut.id)); return false; }
  for (const x of list) { delete shapes[x.id]; await dbDelete('fields', x.id); }
  let ws = S().ws;
  for (const x of list) ws = M.removeField(ws, x.id);
  setWs(ws);
  return true;
}
const dupTicked = new Set();   // the sets of doubles ticked for one action together, by their layers
const dupKey = (set) => set.fields.map((x) => x.id).sort().join('|');
/**
 * The doubles, grouped by how the layers of a set differ: each group in its own section, the sets where only the
 * season and the file differ first. Sets can be ticked, one by one or a whole group, and handled together. A change
 * redraws the list in place: it keeps where it was scrolled.
 */
function duplicatesSheet() {
  let sheet = null;
  const FACET_MARK = { same: '= ', expected: '~ ', unexpected: '≠ ' };
  const FACET_TIP = { same: tx('The same in every layer of the set'), expected: tx('Differs, as expected for a copy'), unexpected: tx('Differs: not expected for a copy') };
  const chips = (facets) => h('div', { class: 'dupfacets', role: 'list', 'aria-label': tx('Where they are the same and where they differ') },
    facets.map((f) => h('span', { class: `dupfacet ${f.kind}`, role: 'listitem', 'data-facet': f.key, title: FACET_TIP[f.kind] }, `${FACET_MARK[f.kind]}${f.text}`)));
  const draw = () => {
    const groups = S().ws.groups;
    if (dupSeasons) dupSeasons = new Set([...dupSeasons].filter((id) => groups.some((g) => g.id === id)));
    const sets = U.findDuplicates(S().ws, shapes, { groups: dupSeasons });
    const items = sets.map((set) => ({ set, summary: U.setSummary(S().ws, shapes, set.fields.map((x) => x.id)) }));
    const live = new Set(sets.map(dupKey));
    for (const k of [...dupTicked]) if (!live.has(k)) dupTicked.delete(k);
    const pickSeason = (id) => {
      if (id === '*') dupSeasons = null;
      else {
        const now = new Set(dupSeasons || groups.map((g) => g.id));
        if (dupSeasons) { if (now.has(id)) now.delete(id); else now.add(id); } else { now.clear(); now.add(id); }
        dupSeasons = now.size && now.size < groups.length ? now : null;
      }
      draw();
    };
    const seasonsRow = h('div', { class: 'ptypes', id: 'dup-seasons', role: 'group', 'aria-label': tx('Look in these seasons') },
      h('button', { class: 'chip', 'data-season': '*', 'aria-pressed': String(!dupSeasons), onclick: () => pickSeason('*') }, tx('All seasons')),
      groups.map((g) => h('button', { class: 'chip', 'data-season': g.id, 'aria-pressed': String(!!dupSeasons?.has(g.id)), onclick: () => pickSeason(g.id) }, g.name)));
    const tick = (keys, on) => { for (const k of keys) on ? dupTicked.add(k) : dupTicked.delete(k); draw(); };
    const setBox = (set, i, summary) => {
      const { keep, drop } = U.extras(set), plain = drop.filter((x) => !x.trial), key = dupKey(set);
      const title = set.kind === 'same' ? tx`The same shapes ${set.fields.length} times${set.sameName ? '' : tx(', under different names')}` : tx`The name "${set.fields[0].name}" ${set.fields.length} times in "${set.fields[0].group}", with different shapes`;
      const said = summary.facets.filter((f) => f.kind === 'unexpected').map((f) => f.text.toLowerCase());
      const exp = summary.facets.filter((f) => f.kind === 'expected').map((f) => (f.key === 'season' ? 'season' : tx('source file')));
      const verdict = summary.clean ? tx`Nothing else differs${exp.length ? tx`: only the ${exp.join(tx(' and '))}` : ''}. One of them can go without comparing.`
        : tx`Not only season and file: ${said.join(', ')}. Compare before you remove one.`;
      return h('div', { class: `dupset ${summary.clean ? 'clean' : 'odd'}`, 'data-kind': set.kind, 'data-set': String(i), 'data-clean': String(summary.clean), 'data-key': key },
        h('label', { class: 'duphead' }, h('input', { type: 'checkbox', class: 'ptick', 'data-dup': 'tick', checked: dupTicked.has(key), onchange: (e) => tick([key], e.target.checked), 'aria-label': tx`Tick: ${title}` }), h('h4', {}, title)),
        chips(summary.facets),
        h('p', { class: 'dupverdict' }, verdict),
        set.fields.map((x) => h('div', { class: 'duprow' }, h('span', { class: 'dupname' }, h('div', {}, x.name), h('div', { class: 'sub' }, tx`${x.group}, ${x.shapes} shape${x.shapes === 1 ? '' : 's'}${x.trial ? tx(', a trial made here') : ''}${set.kind === 'same' && x.id === keep.id ? tx(', kept') : ''}`)),
          h('button', { class: 'btn small', 'data-dup': 'zoom', onclick: () => { store.set({ selField: x.id, expanded: new Set([...S().expanded, x.groupId]) }); mapview.fit(mapview.fieldExtent(x.id)); } }, tx('Show')),
          x.trial ? null : h('button', { class: 'btn small', 'data-dup': 'remove', 'data-id': x.id, onclick: async () => { if (await confirmSheet(tx('Remove this layer?'), tx`"${x.name}" in "${x.group}" is removed from this app. Files are not touched.`, tx('Remove'))) { await removeLayers([x]); draw(); } } }, tx('Remove')))),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', 'data-dup': 'compare', title: tx('Only these layers on the map, and what they hold side by side'), onclick: () => { sheet.close(); compareLayers(set.fields.map((x) => x.id)); } }, tx('Compare')),
          set.kind === 'same' && plain.length ? h('button', { class: 'btn', 'data-dup': 'clean', onclick: async () => {
            if (!(await confirmSheet(tx`Remove ${plain.length} double${plain.length === 1 ? '' : 's'}?`, tx`"${keep.name}" in "${keep.group}" stays. Removed: ${plain.map((x) => tx`"${x.name}" in "${x.group}"`).join(', ')}.`, tx('Remove')))) return;
            await removeLayers(plain); draw();
          } }, tx`Keep "${keep.name}", remove the other${plain.length === 1 ? '' : ` ${plain.length}`}`) : null,
          set.kind === 'name' ? h('button', { class: 'btn', 'data-dup': 'number', onclick: () => { numberNames([set]); draw(); } }, tx('Number the names: (2), (3)…')) : null));
    };
    // what the ticked sets can have done to them together
    const picked = items.filter((it) => dupTicked.has(dupKey(it.set)));
    const pickedSame = picked.filter((it) => it.set.kind === 'same'), pickedName = picked.filter((it) => it.set.kind === 'name');
    const toRemove = pickedSame.flatMap((it) => U.extras(it.set).drop.filter((x) => !x.trial && !protectedName(x.id)));
    const odd = pickedSame.filter((it) => !it.summary.clean).length;
    const bulk = sets.length ? h('div', { class: 'dupbulk', id: 'dup-bulk' },
      h('span', { class: 'grow', id: 'dup-count' }, picked.length ? tx`${picked.length} of ${sets.length} set${sets.length === 1 ? '' : 's'} ticked` : tx('Tick sets, or a whole group, to handle them together')),
      h('button', { class: 'btn small', id: 'dup-tick-all', onclick: () => tick(sets.map(dupKey), true) }, tx('Tick all')),
      h('button', { class: 'btn small', id: 'dup-tick-none', disabled: !picked.length, onclick: () => tick([...dupTicked], false) }, tx('None')),
      h('button', { class: 'btn small primary', id: 'dup-keep-ticked', disabled: !toRemove.length, onclick: async () => {
        const warn = odd ? tx` ${odd} of these set${odd === 1 ? ' differs' : 's differ'} in more than season and file.` : '';
        if (!(await confirmSheet(tx`Remove ${toRemove.length} double${toRemove.length === 1 ? '' : 's'}?`, tx`Of each of the ${pickedSame.length} ticked set${pickedSame.length === 1 ? '' : 's'} one layer stays (a trial, else the first listed); the other ${toRemove.length} are removed from this app. Files are not touched.${warn}`, tx('Remove')))) return;
        await removeLayers(toRemove);
        draw();
        toast(tx`${toRemove.length} double${toRemove.length === 1 ? '' : 's'} removed.`);
      } }, toRemove.length ? tx`Keep one of each, remove ${toRemove.length}` : tx('Keep one of each')),
      pickedName.length ? h('button', { class: 'btn small', id: 'dup-number-ticked', onclick: () => { numberNames(pickedName.map((it) => it.set)); draw(); } }, tx`Number the names (${pickedName.length})`) : null) : null;
    let n = 0;
    const list = sets.length ? U.groupSets(items).map((grp, gi) => {
      const keys = grp.items.map((it) => dupKey(it.set)), all = keys.every((k) => dupTicked.has(k));
      const head = grp.clean ? tx('Only the season and the file differ') : grp.kind === 'name' ? tx('One name twice, different shapes') : tx`Also differ: ${grp.facets.filter((f) => f.kind === 'unexpected').map((f) => f.text.toLowerCase()).join(', ')}`;
      return h('section', { class: `dupgroup ${grp.clean ? 'clean' : 'odd'}`, 'data-group': String(gi), 'data-clean': String(grp.clean) },
        h('div', { class: 'dupgrouphead' },
          h('label', { class: 'duphead' }, h('input', { type: 'checkbox', class: 'ptick', 'data-dup': 'tick-group', checked: all, onchange: (e) => tick(keys, e.target.checked), 'aria-label': tx`Tick the ${keys.length} sets of this group` }),
            h('h3', {}, tx`${head} (${keys.length} set${keys.length === 1 ? '' : 's'})`)),
          chips(grp.facets)),
        grp.items.map((it) => setBox(it.set, n++, it.summary)));
    }) : h('p', { id: 'dup-none' }, tx`No layer is here twice${dupSeasons ? tx(' in the chosen seasons') : ''}: no two layers have the same shapes, and no season has one name twice.`);
    const wasOpen = sheet?.body.querySelector('#dup-rules')?.open;
    const rules = h('details', { class: 'duprules', id: 'dup-rules', open: !!wasOpen }, h('summary', {}, tx('When layers count as doubles, and what can still differ')),
      h('p', {}, h('b', {}, tx('Colours. ')), tx('Green (=) is the same in every layer of a set. Grey (~) differs as expected for a copy: the season and the file it came from. Orange (≠) differs in anything else: names, labels, values, columns, parts, colour, category, trial or lock. Sets that are alike in this are grouped.')),
      h('p', {}, h('b', {}, tx('Same shapes. ')), U.RULES.same), h('p', {}, h('b', {}, tx('Same name. ')), U.RULES.name), h('p', {}, h('b', {}, tx('Still different? ')), U.RULES.differ),
      h('p', { class: 'muted' }, tx('When you add a file, a layer is flagged as here already only when everything matches: name, system, parts, every shape, label and value.')));
    const body = h('div', { id: 'dup-list' }, groups.length > 1 ? seasonsRow : null, rules, bulk, list,
      h('p', { class: 'muted' }, tx('A layer copied to another season on purpose shows up here too: leave it.')));
    const title = sets.length ? tx`${sets.length} set${sets.length === 1 ? '' : 's'} of doubles` : tx('Doubles');
    if (!sheet) { sheet = openSheet({ title, body }); sheet.el.classList.add('roomy'); return; }
    const top = sheet.body.scrollTop;
    sheet.body.replaceChildren(body);
    sheet.body.scrollTop = top;
    const t = sheet.el.querySelector('.sheet-top h2');
    if (t) t.textContent = title;
  };
  draw();
}
/** Equal names in a season get (2), (3)… */
function numberNames(sets) {
  let ws = S().ws;
  for (const set of sets) for (const x of set.fields.slice(1)) if (ws.fields[x.id]) ws = renameField(ws, x.id, M.freeFieldName(ws, x.groupId, x.name));
  setWs(ws);
}

/** A set of layers alone on the map, each one on or off, and what they hold side by side. Nothing in the workspace changes. */
function compareLayers(ids) {
  ids = ids.filter((id) => S().ws.fields[id]);
  if (!ids.length) return;
  closeLayerSheet();
  document.getElementById('compare-bar')?.remove();
  let on = new Set(ids);
  const apply = () => { mapview.setOnly([...on]); bar.querySelectorAll('[data-cmp]').forEach((b) => b.setAttribute('aria-pressed', String(on.has(b.dataset.cmp)))); };
  const end = (reopen) => { mapview.setOnly(null); bar.remove(); if (reopen) duplicatesSheet(); };
  const bar = h('div', { class: 'comparebar', id: 'compare-bar', role: 'region', 'aria-label': tx('Comparing layers') },
    h('div', { class: 'cmphead' }, h('b', {}, tx`Comparing ${ids.length} layers`), h('span', { class: 'muted' }, tx('Only these are on the map. Tap one to show or hide it.'))),
    h('div', { class: 'ptypes' }, ids.map((id) => h('button', { class: 'chip', 'data-cmp': id, title: M.groupOfField(S().ws, id)?.name || '', onclick: () => { if (on.has(id) && on.size > 1) on.delete(id); else on.add(id); apply(); } }, `${S().ws.fields[id].name} (${M.groupOfField(S().ws, id)?.name || ''})`))),
    h('div', { class: 'row' },
      h('button', { class: 'btn small', id: 'compare-table', onclick: () => compareSheet(ids) }, tx('Side by side…')),
      h('button', { class: 'btn small', id: 'compare-back', onclick: () => end(true) }, tx('Back to the doubles')),
      h('button', { class: 'btn small primary', id: 'compare-done', onclick: () => end(false) }, tx('Done: show everything'))));
  document.getElementById('mapwrap').append(bar);
  apply();
  const ex = mapview.fieldExtent(ids);
  if (ex) mapview.fit(ex);
}

/** What each layer of the set holds, in columns: where they differ is marked; then shape by shape. */
function compareSheet(ids) {
  ids = ids.filter((id) => S().ws.fields[id]);
  const c = U.compareLayers(S().ws, shapes, ids), ws = S().ws;
  let onlyDiffer = false, sheet = null;
  const MAX = 400;
  const draw = () => {
    const head = h('tr', {}, h('th', {}, ''), ids.map((id) => h('th', {}, ws.fields[id].name)));
    const summary = h('table', { class: 'cmptable', id: 'compare-summary' }, h('thead', {}, head),
      h('tbody', {}, c.rows.map((r) => h('tr', { class: r.differ ? 'differ' : '', 'data-row': r.key }, h('th', {}, `${r.differ ? '≠ ' : ''}${r.label}`), r.values.map((v) => h('td', {}, v))))));
    const rows = c.shapes.filter((x) => !onlyDiffer || x.missing.some(Boolean) || new Set(x.label).size > 1 || new Set(x.attrs).size > 1);
    const shapeTable = h('table', { class: 'cmptable', id: 'compare-shapes' },
      h('thead', {}, h('tr', {}, h('th', {}, '#'), ids.map((id) => h('th', { colspan: 2 }, ws.fields[id].name))), h('tr', {}, h('th', {}, ''), ids.flatMap(() => [h('th', {}, tx('Label')), h('th', {}, tx('Values'))]))),
      h('tbody', {}, rows.slice(0, MAX).map((x, i) => {
        const dl = new Set(x.label).size > 1, dv = new Set(x.attrs).size > 1;
        return h('tr', { class: x.missing.some(Boolean) ? 'differ' : '' }, h('th', {}, String(i + 1)),
          ids.flatMap((_, k) => x.missing[k] ? [h('td', { class: 'miss', colspan: 2 }, tx('not in this layer'))] : [h('td', { class: dl ? 'differ' : '' }, x.label[k] || '-'), h('td', { class: dv ? 'differ' : '' }, x.attrs[k] || '-')]));
      })));
    const d = c.differing;
    const body = [
      h('p', {}, d.labels + d.values + d.missing === 0 ? tx('Shape by shape they hold the same labels and values.') : tx`Shape by shape: ${d.labels} label${d.labels === 1 ? '' : 's'} differ, ${d.values} shape${d.values === 1 ? '' : 's'} with other values, ${d.missing} shape${d.missing === 1 ? '' : 's'} not in every layer. Marked ≠ and in colour.`),
      h('div', { class: 'tablewrap', 'data-own-touch': true }, summary),
      h('div', { class: 'ptypes' }, h('button', { class: 'chip', id: 'compare-only-differ', 'aria-pressed': String(onlyDiffer), onclick: () => { onlyDiffer = !onlyDiffer; draw(); } }, tx('Only shapes that differ'))),
      h('div', { class: 'tablewrap', 'data-own-touch': true }, shapeTable),
      rows.length > MAX ? h('p', { class: 'muted' }, tx`The first ${MAX} of ${rows.length} shapes. Open a layer's Table for all of them.`) : null,
      h('div', { class: 'row' }, ids.map((id) => h('button', { class: 'btn small', 'data-cmp-table': id, onclick: () => { sheet.close(); closeLayerSheet(); openTable(id); } }, tx`Table of ${ws.fields[id].name}`))),
    ];
    if (sheet) sheet.body.replaceChildren(...body); else { sheet = openSheet({ title: tx`Side by side: ${ids.length} layers`, body }); sheet.el.classList.add('roomy'); }
  };
  draw();
}

/** What a point being drawn catches on. Kept in this browser. */
function snapSheet() {
  let sheet = null;
  const draw = () => {
    const o = mapview.getSnap();
    const set = (patch) => { const next = snapOptions({ ...o, ...patch }); mapview.setSnap(next); savePref('snap', next); draw(); };
    const body = [
      h('div', { class: 'seg' }, h('button', { class: 'chip', id: 'snap-on', 'aria-pressed': String(o.on), onclick: () => set({ on: !o.on }) }, o.on ? tx('Catching is on') : tx('Catching is off'))),
      h('div', { id: 'snap-kinds' }, SNAP_KINDS.map((k) => h('button', { class: 'choice', role: 'switch', 'aria-checked': String(!!o[k.key]), 'data-key': k.key, disabled: !o.on, onclick: () => set({ [k.key]: !o[k.key] }) },
        h('span', {}, h('div', {}, `${o[k.key] ? '✓ ' : ''}${k.label}`), h('div', { class: 'sub' }, k.sub))))),
      h('p', { class: 'muted' }, tx('While you draw or measure, the point jumps to the nearest of these, and a small word says what it caught. It reaches further where little is around, and less where corners and lines lie close together. Of an end, a crossing and a midpoint the nearest wins; these go before an edge, unless you are right on the edge, and an edge before a direction.')),
    ];
    if (sheet) sheet.body.replaceChildren(...body); else { document.body.classList.add('bars-away'); sheet = openSheet({ title: tx('Snap'), body, onClose: () => setTimeout(() => document.body.classList.remove('bars-away'), 0) }); }
  };
  draw();
}

// ---- style sheet -------------------------------------------------------------------------------------------------

function seg(label, options, value, onPick) {
  return h('div', { class: 'field' }, h('div', { class: 'lab' }, label),
    h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, options.map((o) =>
      h('button', { class: 'chip', role: 'radio', 'aria-checked': String(o.key === value), 'data-key': o.key, onclick: () => onPick(o.key) }, o.label))));
}

function styleSheet(groupId) {
  let sheet = null;
  const draw = () => {
    const g = S().ws.groups.find((x) => x.id === groupId);
    if (!g) { sheet?.close(); return; }
    const st = g.style, set = (patch) => { setWs(M.setStyle(S().ws, groupId, patch), { style: true }); draw(); };
    const colours = (label, value, onPick, idp) => h('div', { class: 'field' }, h('div', { class: 'lab' }, label), h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': label },
      M.PALETTE.map((c) => h('button', { class: 'sw', role: 'radio', 'aria-checked': String(c === value.toLowerCase()), 'aria-label': c, 'data-colour': c, style: `background:${c}`, onclick: () => onPick(c) })),
      h('input', { type: 'color', value, 'aria-label': tx`${label}: any colour`, id: `${idp}-custom`, onchange: (e) => onPick(e.target.value) })));
    const range = (label, value, min, max, step, unit, onSet, id) => {
      const out = h('output', {}, `${value}${unit}`);
      return h('div', { class: 'field' }, h('div', { class: 'lab' }, label), h('div', { class: 'rangerow' },
        h('input', { type: 'range', min, max, step, value, id, 'aria-label': label, oninput: (e) => { out.textContent = `${e.target.value}${unit}`; }, onchange: (e) => onSet(Number(e.target.value)) }), out));
    };
    const e = M.effectiveStyle(g, 'plots'), el = M.effectiveStyle(g, 'lines'), ea = M.effectiveStyle(g, 'ab'), ep = M.effectiveStyle(g, 'points');
    const dashAttr = (x) => (x.dash ? `stroke-dasharray="${x.dash.join(' ')}" stroke-linecap="${x.cap}"` : '');
    const ab = { ...M.defaultStyle(st.color).ab, ...st.ab };
    // line types as small buttons that each show the line
    const typePick = (label, value, onPick, id) => {
      const cur = M.LINE_TYPES.find((t) => t.key === value) || M.LINE_TYPES[0];
      return h('div', { class: 'field' }, h('div', { class: 'lab' }, `${label}: ${cur.label.toLowerCase()}`),
        h('div', { class: 'seg lsamples', role: 'radiogroup', 'aria-label': label, id }, M.LINE_TYPES.map((t) => {
          const d = M.dashOf(t.key, 2.5);
          return h('button', { class: 'lsample', role: 'radio', 'aria-checked': String(t.key === cur.key), 'data-key': t.key, title: t.label, 'aria-label': t.label, onclick: () => onPick(t.key),
            html: `<svg viewBox="0 0 48 12" aria-hidden="true"><line x1="4" y1="6" x2="44" y2="6" stroke="currentColor" stroke-width="2.5"${d.dash ? ` stroke-dasharray="${d.dash.join(' ')}"` : ''} stroke-linecap="${d.cap}"/></svg>` });
        })));
    };
    const SHAPE_SVG = { circle: '<circle cx="12" cy="12" r="7"/>', square: '<rect x="5" y="5" width="14" height="14"/>', triangle: '<path d="M12 4l8 15H4z"/>' };
    const shapePick = (value, onPick) => h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Point shape')),
      h('div', { class: 'seg lsamples', role: 'radiogroup', 'aria-label': tx('Point shape'), id: 'point-shape' }, M.POINT_SHAPES.map((k) => h('button', { class: 'lsample shape', role: 'radio', 'aria-checked': String(k === value), 'data-key': k, title: SHAPE_NAMES[k], 'aria-label': SHAPE_NAMES[k], onclick: () => onPick(k),
        html: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${SHAPE_SVG[k]}</svg>` }))));
    const presets = async () => {
      const saved = S().ws.stylePresets || [];
      const key = await ask(tx('Presets'), [
        { key: 'save', label: tx('Save this look as a preset…'), sub: tx('Kept in the workspace: it goes along in its file, the backup and a shared folder, for everyone who opens it') },
        ...(saved.length ? [{ head: tx('Saved') }, ...saved.map((p) => ({ key: `use:${p.id}`, label: p.name }))] : []),
        { head: tx('Comes with the app') }, ...M.BUILT_IN_PRESETS.map((p) => ({ key: `use:${p.id}`, label: p.name, sub: p.sub })),
        ...(saved.length ? [{ head: tx('Tidy') }, { key: 'remove', label: tx('Remove a saved preset…') }] : []),
      ]);
      if (!key) return;
      if (key === 'save') {
        const name = await nameSheet(tx('Name of the preset'), g.name, tx('Save preset'));
        if (!name) return;
        setWs(M.saveStylePreset(S().ws, groupId, name));
        toast(tx`Saved the preset "${name.trim()}". It travels with the workspace.`);
      } else if (key === 'remove') {
        const id = await ask(tx('Remove which preset?'), saved.map((p) => ({ key: p.id, label: p.name, danger: true })));
        if (id) { setWs(M.removeStylePreset(S().ws, id)); toast(tx('Preset removed. Seasons that used it keep their look.')); }
      } else {
        const id = key.slice(4), mine = saved.find((p) => p.id === id);
        let colours = false;
        if (mine) {
          const how = await ask(tx`Use "${mine.name}"`, [{ key: 'keep', label: tx("Keep this season's colours"), sub: tx('Takes widths, line types, fill, points and text') }, { key: 'all', label: tx('With the colours of the preset') }]);
          if (!how) return;
          colours = how === 'all';
        }
        if (setWs(M.applyStylePreset(S().ws, groupId, id, colours), { style: true }) !== false) toast(tx('Preset applied.'));
      }
      draw();
    };
    const prev = `<svg class="styleprev" viewBox="0 0 300 64" preserveAspectRatio="none" role="img" aria-label="${tx`How this season is drawn`}" id="style-preview">
      <rect x="20" y="12" width="90" height="40" fill="${e.fill || 'none'}" stroke="${e.stroke}" stroke-width="${e.width}" ${dashAttr(e)}/>
      <line x1="130" y1="50" x2="180" y2="14" stroke="${el.stroke}" stroke-width="${el.width}" ${dashAttr(el)}/>
      <line x1="190" y1="50" x2="240" y2="14" stroke="${ea.stroke}" stroke-width="${ea.width}" ${dashAttr(ea)} id="style-preview-ab"/>
      ${ep.shape === 'square' ? `<rect x="${260 - ep.size / 2}" y="${32 - ep.size / 2}" width="${ep.size}" height="${ep.size}" fill="${ep.fill}"/>`
    : ep.shape === 'triangle' ? `<path d="M260 ${32 - ep.size * 0.7}l${ep.size * 0.6} ${ep.size * 1.1}h-${ep.size * 1.2}z" fill="${ep.fill}"/>` : `<circle cx="260" cy="32" r="${ep.size / 2}" fill="${ep.fill}"/>`}</svg>`;
    const cols = M.labelColumns(S().ws, g);
    const labelOptions = [{ key: 'label', label: tx('Label in the file'), sub: tx('the MiniGIS label, or the name') }, { key: 'none', label: tx('No text') }, ...cols.map((c) => ({ key: `attr:${c}`, label: tx`Column ${c}` }))];
    const curLabel = labelOptions.find((o) => o.key === st.label.source) || labelOptions[0];
    const sep = st.mode === 'separate';
    const body = [
      h('div', { html: prev }),
      // presets in plain sight: one tap puts a look on this season
      h('div', { class: 'field', id: 'style-preset-row' }, h('div', { class: 'lab' }, tx('Presets: one tap gives this season that look')),
        h('div', { class: 'seg' },
          ...(S().ws.stylePresets || []).map((p) => h('button', { class: 'chip', 'data-preset': p.id, title: tx`Your saved preset "${p.name}": its line types, widths, fill, points and text (the colours stay)`, onclick: () => { if (setWs(M.applyStylePreset(S().ws, groupId, p.id, false), { style: true }) !== false) toast(tx`"${p.name}" applied. The colours stayed; for its colours too, use More presets.`); } }, p.name)),
          ...M.BUILT_IN_PRESETS.map((p) => h('button', { class: 'chip', 'data-preset': p.id, title: p.sub || p.name, onclick: () => { if (setWs(M.applyStylePreset(S().ws, groupId, p.id, false), { style: true }) !== false) toast(tx`"${p.name}" applied.`); } }, p.name)),
          h('button', { class: 'chip', id: 'style-preset-save', title: tx('Save this look under a name; it is kept in the workspace for everyone who opens it'), onclick: async () => { const name = await nameSheet(tx('Name of the preset'), g.name, tx('Save preset')); if (name) { setWs(M.saveStylePreset(S().ws, groupId, name)); toast(tx`Saved the preset "${name.trim()}". It travels with the workspace.`); draw(); } } }, tx('+ Save this look')))),
      h('div', { class: 'row', id: 'style-tools' },
        h('button', { class: 'btn small', id: 'style-presets', onclick: presets }, tx('More presets…')),
        h('button', { class: 'btn small', id: 'style-reset', title: tx('Everything as a new season has it; the colour stays'), onclick: () => { if (setWs(M.resetStyle(S().ws, groupId), { style: true }) !== false) toast(tx('Back to the default look. The colour stays.')); draw(); } }, tx('Reset to default'))),
      seg(tx('Colours'), [{ key: 'one', label: tx('One colour for everything') }, { key: 'separate', label: tx('Separate for plots, lines, points') }], st.mode, (mode) => set({ mode })),
      sep ? null : colours(tx('Colour'), st.color, (color) => set({ color }), 'all'),
      h('div', { class: 'seg' }, h('button', { class: 'chip', 'aria-pressed': String(!!st.unique), id: 'style-unique', onclick: () => set({ unique: !st.unique }) }, tx('A colour of its own for every layer')), h('span', { class: 'muted' }, tx('Handed out in list order; a layer\'s menu changes its colour'))),
      h('h3', { class: 'lab' }, tx('Plots')),
      sep ? colours(tx('Plot colour'), st.polygon.color, (color) => set({ polygon: { color } }), 'polygon') : null,
      range(tx('Outline width'), st.polygon.width, 1, 6, 1, '', (width) => set({ polygon: { width } }), 'polygon-width'),
      typePick(tx('Outline type'), M.lineType(st.polygon.dash), (dash) => set({ polygon: { dash } }), 'polygon-dash'),
      h('div', { class: 'seg' }, h('button', { class: 'chip', 'aria-pressed': String(st.polygon.fill), id: 'polygon-fill', onclick: () => set({ polygon: { fill: !st.polygon.fill } }) }, tx('Fill'))),
      st.polygon.fill ? range(tx('Fill opacity'), st.polygon.opacity, 0, 100, 5, ' %', (opacity) => set({ polygon: { opacity } }), 'polygon-opacity') : null,
      (() => {
        const options = [{ key: '', label: tx('Not by a value'), sub: tx('every plot in the colour above') }, { key: 'category', label: tx('Kind of plot'), sub: tx('research, border, other') }, ...cols.map((c) => ({ key: `attr:${c}`, label: tx`Column ${c}` }))];
        const cur = options.find((o) => o.key === (st.colorBy || '')) || options[0];
        return h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Colour plots by a value')),
          h('button', { class: 'btn pick', id: 'colour-by', onclick: () => chooseFrom({ title: tx('Colour plots by'), options, value: cur.key, onPick: (colorBy) => set({ colorBy }) }) }, cur.label),
          st.colorBy ? h('p', { class: 'muted' }, tx('Each field is coloured from its own values, and the legend on the map has a block for each. Up to eight values get a colour of their own; a column of many numbers is shown in five steps. Set the text on each plot to the same column to read the values without colour.')) : null);
      })(),
      h('h3', { class: 'lab' }, tx('Lines')),
      sep ? colours(tx('Line colour'), st.line.color, (color) => set({ line: { color } }), 'line') : null,
      range(tx('Line width'), st.line.width, 1, 6, 1, '', (width) => set({ line: { width } }), 'line-width'),
      typePick(tx('Line type'), M.lineType(st.line.dash), (dash) => set({ line: { dash } }), 'line-dash'),
      h('h3', { class: 'lab' }, tx('AB lines')),
      h('div', { class: 'seg' }, h('button', { class: 'chip', 'aria-pressed': String(!ab.color), id: 'ab-auto', onclick: () => set({ ab: { ...ab, color: ab.color ? '' : ea.stroke } }) }, tx('A colour apart from the plots')), h('span', { class: 'muted' }, ab.color ? tx('Off: the colour below') : tx('Worked out from the plot colour'))),
      ab.color ? colours(tx('AB line colour'), ab.color, (color) => set({ ab: { ...ab, color } }), 'ab') : null,
      range(tx('AB line width'), ab.width, 1, 6, 1, '', (width) => set({ ab: { ...ab, width } }), 'ab-width'),
      typePick(tx('AB line type'), M.lineType(ab.dash, 'dashed'), (dash) => set({ ab: { ...ab, dash } }), 'ab-dash'),
      S().ws.groups.length > 1 ? h('div', { class: 'field' }, h('button', { class: 'btn', id: 'style-lines-all', onclick: () => { if (setWs(M.lineTypesToAll(S().ws, groupId), { style: true }) !== false) toast(tx('Every season now has these line types and widths. Colours are untouched; protected seasons are left alone.')); } }, tx('Use these line types and widths in every season'))) : null,
      h('h3', { class: 'lab' }, tx('Points')),
      sep ? colours(tx('Point colour'), st.point.color, (color) => set({ point: { color } }), 'point') : null,
      range(tx('Point size'), st.point.size, 4, 16, 1, '', (size) => set({ point: { size } }), 'point-size'),
      shapePick(st.point.shape, (shape) => set({ point: { shape } })),
      h('h3', { class: 'lab' }, tx('Labels')),
      h('button', { class: 'btn pick', id: 'label-source', onclick: () => chooseFrom({ title: tx('Text on each plot'), options: labelOptions, value: curLabel.key, onPick: (source) => set({ label: { source } }) }) }, curLabel.label),
      range(tx('Text size'), st.label.size, 9, 20, 1, tx(' px'), (size) => set({ label: { size } }), 'label-size'),
      h('p', { class: 'muted' }, tx('Text shows when plots are large enough on screen, and only while "Labels" is on for this season.')),
    ];
    if (sheet) { const top = sheet.body.scrollTop; sheet.body.replaceChildren(...body.filter(Boolean)); sheet.body.scrollTop = top; }
    else sheet = openSheet({ title: tx`${g.name}: colours and labels`, body: body.filter(Boolean) });
  };
  draw();
}

// ---- other sheets -----------------------------------------------------------------------------------------------------

/** Bring the selected layer into view in the list: its season's heading at the top when the row fits below it. */
function scrollToSelected() {
  for (const box of [$('#panel'), layerSheet?.sheet.scroller]) {
    if (!box || !box.offsetParent) continue;
    const row = box.querySelector('.prow.sel');
    if (!row) continue;
    // the heads that stay at the top (of its section, and its season) cover the top of the list
    const grp = row.closest('.pgrp'), sec = row.closest('.psection');
    const top = sec ? parseFloat(getComputedStyle(sec).getPropertyValue('--sh')) || 0 : 0, sticky = top + (grp?.firstElementChild?.offsetHeight || 0), b = box.getBoundingClientRect();
    if (grp) box.scrollTop += grp.getBoundingClientRect().top - b.top - top;
    const r = row.getBoundingClientRect();
    if (r.bottom > b.bottom || r.top < b.top + sticky) box.scrollTop += r.top - b.top - sticky - Math.max(0, (b.height - sticky) / 3);
  }
}

/** Select a layer: marked in the list, its season opened, and its shapes (or one of them) marked on the map. */
function selectField(fieldId, only = null) {
  const own = M.groupOfField(S().ws, fieldId), f = S().ws.fields[fieldId];
  if (!f) return;
  if (only?.index == null) edit.clear(false);       // the whole layer is shown: no single shapes are selected
  store.set({ selField: fieldId, expanded: new Set([...S().expanded, ...(own ? [own.id] : [])]) });
  const list = pickedList(fieldId, only);
  if (only?.index == null) mapview.setPicked(list.length ? list : null);
  setTimeout(scrollToSelected, 30);
}
/** The shapes of a field to mark on the map: all, one layer ({layer}) or one shape ({layer, index}). */
function pickedList(fieldId, only = null) {
  const f = S().ws.fields[fieldId], list = [];
  (shapes[fieldId] || []).forEach((layer, n) => {
    const l = f?.layers[n];
    if (!l || l.kind === 'labels' || (only && only.layer !== n)) return;
    layer.features.forEach((ft, i) => { if ((only?.index == null || only.index === i) && !ft.removed && ft.coords?.length && list.length < 3000) list.push({ kind: l.kind, coords: ft.coords, epsg: f.epsg }); });
  });
  return list;
}
/** A shape tapped on the map: it is the selection (with `multi`, it joins or leaves the selection of its layer), and its layer is marked in the list. */
const selectFeature = (hit, multi = false) => { selectField(hit.fieldId, hit); edit.tap(hit, multi); };
function clearSelection() {
  edit.clear(false);
  if (S().selField) store.set({ selField: null });
  if (!document.querySelector('#at-wrap')) mapview.setPicked(null);
}

function featureSheet(hit) {
  const f = S().ws.fields[hit.fieldId];
  if (!f) return;
  // the layer it belongs to is opened and marked in the list
  selectFeature(hit);
  const feat = shapes[hit.fieldId]?.[hit.layer]?.features[hit.index], layer = f.layers[hit.layer], g = M.groupOfField(S().ws, hit.fieldId);
  if (!feat) return;
  // nothing that changes the shape is offered in a read-only view; elsewhere a change first asks to open the layer for changes
  const editable = !f.trial && editBlockOf(hit.fieldId) !== 'view', n = hit.layer, where = () => shapes[hit.fieldId]?.[n]?.features || [];
  const allow = async (what) => !!(await edit.need(hit.fieldId, n, { what }));
  mapview.setPicked([{ kind: layer.kind, coords: feat.coords, epsg: f.epsg }]);
  // what it measures, in the map's zone
  const tf = transformer(f.epsg, S().ws.zone || f.epsg), pts = tf ? feat.coords.map((p) => tf(p.slice())) : [];
  const dist = (a, b2) => Math.hypot(a[0] - b2[0], a[1] - b2[1]);
  let measure = '';
  if (layer.kind === 'plots' && pts.length >= 3) {
    let area = 0, per = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; per += dist(p, q); });
    area = Math.abs(area) / 2;
    measure = tx`${area >= 10000 ? `${(area / 10000).toFixed(3)} ha` : `${area.toFixed(1)} m²`} · ${per.toFixed(1)} m around`;
  } else if (pts.length >= 2) { let len = 0; for (let i = 1; i < pts.length; i++) len += dist(pts[i - 1], pts[i]); measure = tx`${len.toFixed(2)} m long`; }
  const tableEl = h('div', { class: 'tablewrap', 'data-own-touch': true, id: 'feature-table' });
  const drawTable = () => {
    const ft = where()[hit.index] || feat, cols = A.columnsOf(S().ws.fields[hit.fieldId]?.layers[n]?.columns, [ft]);
    const fixed = [[tx('Field'), f.name], [tx('Season'), g?.name || ''], [tx('Layer'), layer.name]].map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, v)));
    const cell = (col, name) => {
      const td = h('td', { class: editable ? 'fs-edit' : '', 'data-col': col, title: editable ? tx('Click to change') : '' }, A.cellText(ft, col) || (editable ? h('span', { class: 'muted' }, tx('No value')) : ''));
      if (editable) td.onclick = async () => {
        if (td.querySelector('input') || !(await allow(tx('change a value'))) || td.querySelector('input') || !td.isConnected) return;
        const old = A.cellText(where()[hit.index], col), input = h('input', { class: 'at-input', type: 'text', value: old, 'aria-label': name });
        let done = false;
        const end = (keep) => { if (done) return; done = true; if (keep && input.value !== old) updateLayer(hit.fieldId, n, { features: A.setCells(where(), [hit.index], col, input.value) }, logged`Set ${col === A.LABEL ? logged('the label') : col} of ${FE.shapesText(where(), [hit.index], layer.kind)} in "${f.name}"`); drawTable(); };
        input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } e.stopPropagation(); };
        input.onblur = () => end(true);
        td.replaceChildren(input); input.focus(); input.select();
      };
      return h('tr', {}, h('th', {}, name), td);
    };
    tableEl.replaceChildren(h('table', {}, [...fixed, cell(A.LABEL, 'label'), ...cols.map((c) => cell(c, c))]));
  };
  drawTable();
  const close = () => topSheet()?.close();
  const movable = editable && layer.kind !== 'labels';
  const tool = (id, label, fn) => h('button', { class: 'btn small', id, onclick: fn }, label);
  const tools = [
    tool('feature-table-open', tx('Table…'), () => { close(); closeLayerSheet(); openTable(hit.fieldId, n, { row: hit.index }); }),
    editable ? tool('feature-colour', tx('Colour…'), async (e) => {
      const anchor = e?.currentTarget || $('#feature-colour');
      if (!(await allow(tx('give the shape a colour')))) return;
      const cur = where()[hit.index]?.color || '';
      const key = await pickColour({ anchor, title: tx('Colour of this shape'), colours: L.LAYER_COLOURS, value: cur || '-', none: tx('The colour of its layer') });
      if (!key) return;
      updateLayer(hit.fieldId, n, { features: where().map((x, i) => { if (i !== hit.index) return x; const { color: _, ...rest } = x; return key === '-' ? rest : { ...rest, color: key }; }) }, logged`Coloured ${FE.shapesText(where(), [hit.index], layer.kind)} in "${f.name}"`);
    }) : null,
    editable ? tool('feature-more', tx('Add more here…'), () => { close(); draw.editLayer(hit.fieldId, n); }) : null,
    movable ? tool('feature-move', tx('Move to a layer…'), async () => { if (!(await allow(tx('move the shape to another layer')))) return; if (await moveShapes(hit.fieldId, n, [hit.index], false)) { edit.clear(); close(); } }) : null,
    movable ? tool('feature-copy', tx('Copy to a layer…'), async () => { if (await moveShapes(hit.fieldId, n, [hit.index], true)) { edit.clear(); close(); } }) : null,
    movable ? tool('feature-alike', tx('All alike…'), async () => {
      const cols = A.columnsOf(S().ws.fields[hit.fieldId].layers[n].columns, where());
      if (!cols.length) { toast(tx('This layer has no columns yet. Make one in the table and give the shapes a value.')); return; }
      const col = await ask(tx('Alike in which column'), cols.map((c) => ({ key: c, label: c, sub: tx`this one: ${A.cellText(where()[hit.index], c) || tx('(no value)')}` })));
      if (!col) return;
      const want = A.cellText(where()[hit.index], col), rows = where().map((x, i) => (A.cellText(x, col) === want ? i : -1)).filter((i) => i >= 0);
      const how = await ask(tx`${rows.length} shape${rows.length === 1 ? '' : 's'} with ${col} = ${want || tx('(no value)')}`, [{ key: 'move', label: tx('Move them to a layer…') }, { key: 'copy', label: tx('Copy them to a layer…') }, { key: 'colour', label: tx('Colour the layer by this column') }]);
      if (how === 'colour') { setLayerStyle(hit.fieldId, { colorBy: `attr:${col}` }); return; }
      if (how === 'move' && !(await allow(tx`move ${FE.countText(rows.length, layer.kind)} to another layer`))) return;
      if (how && await moveShapes(hit.fieldId, n, rows, how === 'copy')) { edit.clear(); close(); }
    }) : null,
    tool('feature-zone', tx('Zone around it…'), async () => {
      const k = await ask(tx('Zone around what?'), [{ key: 'one', label: tx('This shape') }, { key: 'layer', label: tx`All of "${f.name}"`, sub: tx('One zone around all its shapes together') }]);
      if (!k) return;
      close();
      const kindNow = layer.kind === 'ab' ? 'lines' : layer.kind;
      if (k === 'one') { const zc = toZone(hit.fieldId, where()[hit.index].coords); if (zc) mapTools.buffer([{ kind: kindNow, coords: zc }], tx`"${feat.label || layer.name}"`, hit.fieldId); }
      else zoneAroundField(hit.fieldId);
    }),
    editable && ['plots', 'lines'].includes(layer.kind) ? tool('feature-offset', tx('Offset copy…'), async () => { if (!(await allow(tx('add offset copies of the shape')))) return; close(); shapeTools.offsetSheet(hit.fieldId, n, hit.index); }) : null,
    editable && ['plots', 'lines'].includes(layer.kind) ? tool('feature-split', layer.kind === 'plots' ? tx('Cut with a line…') : tx('Cut the line…'), async () => { if (!(await allow(tx('cut the shape')))) return; close(); shapeTools.split(hit.fieldId, n, hit.index); }) : null,
    editable && ['plots', 'lines'].includes(layer.kind) ? tool('feature-merge', tx('Join with a neighbour…'), async () => { if (!(await allow(tx('join the shape with a neighbour')))) return; close(); shapeTools.merge(hit.fieldId, n, hit.index); }) : null,
    movable ? tool('feature-remove', tx('Delete…'), async () => { edit.setRows(hit.fieldId, n, [hit.index]); if (await edit.remove()) close(); }) : null,
  ].filter(Boolean);
  openSheet({ title: feat.label || `${layer.name} ${hit.index + 1}`, body: [tableEl,
    measure ? h('p', { class: 'muted', id: 'feature-measure' }, measure) : null,
    h('div', { class: 'fs-tools', id: 'feature-tools' }, tools),
    editable && layer.kind === 'plots' ? (() => {
      const o = S().ws.outline, is = o && o.fieldId === hit.fieldId && o.layer === hit.layer && o.index === hit.index;
      return h('div', { class: 'row' }, h('button', { class: 'btn', id: 'feature-outline', onclick: () => {
        topSheet()?.close();
        setWs({ ...S().ws, outline: is ? null : { fieldId: hit.fieldId, layer: hit.layer, index: hit.index } });
        toast(is ? tx('No field outline is set now.') : tx('This shape is the field outline. A trial says which of its plots lie outside it, and can be cut on it.'));
      } }, is ? tx('Stop using as the field outline') : tx('Use as the field outline')),
        h('button', { class: 'btn', id: 'feature-farm', onclick: () => { topSheet()?.close(); farmBoundaryFrom(hit.fieldId, n, hit.index); } }, tx('Use as a farm boundary…')));
    })() : null,
    f.trial && !readOnly() ? h('div', { class: 'row' }, h('button', { class: 'btn', id: 'feature-position', onclick: () => { topSheet()?.close(); trials.positionSheet(hit.fieldId); } }, tx('Position of the trial…')))
      : h('p', { class: 'muted', id: 'feature-note' }, !editable ? tx('You are viewing the master: it is read only.') : tx('Click a value to change it. A change first asks to open the layer for changes. Moving and copying stay inside the group, so nothing leaves its season by accident.'))].filter(Boolean) });
}

function addSheet() {
  const act = (fn) => () => { sheet.close(); noteAction('import'); fn(); };
  const sheet = openSheet({ title: tx('Add to the map'), body: h('div', {},
    h('div', { class: 'choicehead' }, tx('Make new')),
    h('button', { class: 'choice', id: 'add-trial', onclick: act(() => trials.openBuilder()) }, h('span', {}, h('div', {}, tx('New trial…')), h('div', { class: 'sub' }, tx('Design a plot or spray trial and place it on the map')))),
    h('button', { class: 'choice', id: 'add-guide', onclick: act(() => guides.draw()) }, h('span', {}, h('div', {}, tx('Guide line…')), h('div', { class: 'sub' }, tx('Draw a line on the map to lay trials along')))),
    h('button', { class: 'choice', id: 'add-draw', onclick: act(() => draw.start()) }, h('span', {}, h('div', {}, tx('Draw an area, a line or a point…')), h('div', { class: 'sub' }, tx('For a layer of your own: buildings, drains, sensors. You name the layer when the shape is done, then add more to it')))),
    h('div', { class: 'choicehead' }, tx('Bring in files')),
    h('button', { class: 'choice', id: 'add-layers', onclick: act(() => $('#file-layers').click()) }, h('span', {}, h('div', {}, tx('Layers or a project…')), h('div', { class: 'sub' }, tx('MiniGIS project (.mgis2x), GeoJSON, shapefile (.shp with .dbf and .prj, or a zip), KML, KMZ, GPX')))),
    h('button', { class: 'choice', id: 'add-tractor', onclick: act(() => $('#file-tractor').click()) }, h('span', {}, h('div', {}, tx('Lines from the tractor…')), h('div', { class: 'sub' }, tx('The AB lines of a Trimble display: a zip of its AgGPS folder, or the Swaths files of one field. They become a group of guide lines.')))),
    h('button', { class: 'choice', id: 'add-images', onclick: act(() => images.pick()) }, h('span', {}, h('div', {}, tx('Orthomosaics…')), h('div', { class: 'sub' }, tx('GeoTIFF, 8-bit colour. Shown at full resolution from your file')))),
    h('button', { class: 'choice', id: 'add-sample', onclick: act(addSample) }, h('span', {}, h('div', {}, tx('See a sample')), h('div', { class: 'sub' }, tx('Invented: four fields from a MiniGIS project, a field boundary, a guide line and a placed trial with varieties')))),
    h('div', { class: 'choicehead' }, tx('Save and restore')),
    h('button', { class: 'choice', id: 'add-workspace', onclick: act(() => $('#file-workspace').click()) }, h('span', {}, h('div', {}, tx('Open a workspace file…')), h('div', { class: 'sub' }, tx('Seasons, fields and styles saved from this app; a backup file opens too, with its pictures if you choose them along')))),
    S().ws.groups.length ? h('button', { class: 'choice', id: 'save-workspace', onclick: act(saveWorkspace) }, h('span', {}, h('div', {}, tx('Save a workspace file')), h('div', { class: 'sub' }, tx('To keep a copy, or to move to another device; with the orthomosaics if you like')))) : null,
    h('button', { class: 'choice', id: 'add-backup', onclick: act(() => backup.open()) }, h('span', {}, h('div', {}, tx('Backup and restore…')), h('div', { class: 'sub' }, tx('Everything with the orthomosaics, into a folder for another computer or one shared with colleagues; and back again'))))) });
}

/**
 * The sample: an invented MiniGIS project as a season, and beside it what shows the whole job:
 * a field boundary marked as the field outline, a guide line along its edge, and a placed trial with varieties.
 * The user says where it goes with a tap on the map, so the app holds no place of its own.
 * @param {{ask?: boolean}} [o] ask: false puts it in the middle of the map as it is shown (the tour)
 */
async function addSample(o = {}) {
  let at = mapview.viewCenter();
  // on an empty map the sample goes in the middle of the view at once; with work on the map, the user says where
  const s0 = S(), empty = !(s0.ws.groups.length || s0.images.length || s0.ws.guides?.length);
  if (o.ask !== false && !empty) {
    closeLayerSheet();
    at = await guides.pickPoint(tx('Tap where the sample should go. It is invented, so any piece of ground will do.'));
    if (!at) { const s = S(); $('#empty').hidden = !!(s.ws.groups.length || s.images.length || s.ws.guides?.length); return; }
  }
  // the map's zone when the workspace has one; on an empty map the zone that fits the place
  const shown = mapview.getZone(), lonLat = transformer(shown, 4326)(at.slice());
  const epsg = S().ws.zone || zoneFor(lonLat[0], lonLat[1]);
  const xy = transformer(shown, epsg)?.(at.slice());
  if (!xy || !xy.every(Number.isFinite)) { toast(tx('The sample could not be placed there.'), 'warn'); return; }
  const place = { e: Math.round(xy[0]), n: Math.max(200, Math.round(xy[1])), epsg };
  const before = new Set(S().ws.groups.map((g) => g.id));
  await importLayerFiles([new File([sampleProject(place)], `${SAMPLE_SEASON}.mgis2x`)]);
  const g = S().ws.groups.find((x) => !before.has(x.id));
  if (!g || S().ws.zone !== epsg) return;      // it was here already and was left out, or the map is in another zone
  try {
    const boundary = M.fieldFromLayers(SAMPLE_BOUNDARY, parseGeoJSON(sampleBoundaryGeoJSON(place), SAMPLE_BOUNDARY), logged('Sample'));
    const t = sampleTrial(place), trial = T.newTrialField(t.name, { design: t.design, data: t.data, record: t.record });
    if (!(await addFieldsToGroup([boundary, trial], g.name, false, g.id))) return;
    let ws = L.setFieldCategory(S().ws, [boundary.field.id], 'boundary');
    ws = addGuide({ ...ws, outline: { fieldId: boundary.field.id, layer: 0, index: 0 } }, sampleGuide(place), epsg, SAMPLE_GUIDE);
    setWs(ws, { style: true });
    setTimeout(() => mapview.fit(mapview.allExtent()), 120);
    // the trial is selected, so its bar of actions shows: the place to start
    if (o.ask !== false) setTimeout(() => { if (S().ws.fields[trial.field.id]) selectField(trial.field.id); }, 200);
    toast(tx`The sample is on the map. It is invented: remove it with its season's menu. Tap the trial "${t.name}" to move it, label it or export it.`, '', false, 'sample');
  } catch (ex) { toast(tx`The sample's trial could not be added (${ex.message}).`, 'warn'); }
}

function openLayerSheet() {
  const panel = h('div', { class: 'panelbody' });
  panel.addEventListener('click', panelAction);
  panel.addEventListener('dblclick', orthoDouble);
  panel.addEventListener('contextmenu', panelContext);
  panel.addEventListener('input', panelInput);
  images.bind(panel);
  const sheet = openSheet({ title: tx('Layers'), body: panel, onClose: () => { layerSheet = null; } });
  layerSheet = { sheet, panel };
  panel.innerHTML = panelHtml();
  nestPanel(panel);
  new ResizeObserver(() => measurePanel(panel)).observe(panel);
}

/** The Sentinel-2 passes over `bbox` (web mercator) between two dates, through the source's WFS: [{date, cloud}], newest first. */
async function fetchPasses(pref, bbox, from, to) {
  let feats = [], type = '';
  const source = SAT_PRESETS.find((x) => x.id === pref.preset)?.name.replace(/ Sentinel-2.*| by Planet.*/, '') || tx('The service');
  for (let offset = 0; offset < 2000; offset += 100) {
    const res = await fetch(passesUrl(pref, bbox, from, to, offset, type));
    if (!res.ok) {
      const why = passesError(res.status, await res.text().catch(() => ''), source);
      if (why.none) break;      // the service says so when no picture covers the area
      if (why.retryType && !type) {      // the service names its own feature type: read it and ask again
        const caps = await fetch(capabilitiesUrl(pref, 'wfs')).then((r) => (r.ok ? r.text() : '')).catch(() => '');
        type = featureTypesFrom(caps)[0] || '';
        if (type) { offset -= 100; continue; }
      }
      throw new Error(why.message);
    }
    const got = (await res.json())?.features || [];
    feats = feats.concat(got);
    if (got.length < 100) break;
  }
  return passesFrom(feats);
}

// ---- keys shared with the team (sharedkeys.js) ----------------------------------------------------------------------
// The workspace may hold keys sealed with the team passphrase (ws.sharedKeys). This browser keeps only the key made
// from the passphrase (a CryptoKey that cannot be read out, in IndexedDB under its salt); the opened keys stay here.
const team = { keys: null, cryptoKey: null, salt: '', sealed: null };
const teamKeyId = (salt) => `teamkey:${salt}`;

/** Open the workspace's shared keys with the key this browser kept for them, if it has one. */
async function openTeamKeys(sealed) {
  if (sealed === team.sealed) return;
  team.sealed = sealed || null;
  if (!isSealed(sealed)) { Object.assign(team, { keys: null, cryptoKey: null, salt: '' }); return; }
  const kept = team.salt === sealed.salt && team.cryptoKey ? { key: team.cryptoKey } : await dbGet('kv', teamKeyId(sealed.salt)).catch(() => null);
  const keys = kept?.key ? await openKeys(sealed, kept.key) : null;
  Object.assign(team, keys ? { keys, cryptoKey: kept.key, salt: sealed.salt } : { keys: null, cryptoKey: null, salt: '' });
}

/** The satellite background again, after the keys it may use changed. */
function refreshSatellite() {
  render.bg = null;
  const list = withSatellite(S().backgrounds, satPrefNow());
  store.set({ backgrounds: list });
}

// a workspace opened from a file or a shared folder may bring other shared keys
store.subscribe(() => { const sk = S().ws?.sharedKeys || null; if (S().ready && sk !== team.sealed) openTeamKeys(sk).then(refreshSatellite); });

/** Type the team passphrase to open the workspace's shared keys; true when it opened them. */
async function unlockTeam(pass) {
  const sealed = S().ws.sharedKeys;
  if (!isSealed(sealed)) return false;
  const cryptoKey = await teamKeyFrom(pass, sealed.salt, sealed.iter), keys = await openKeys(sealed, cryptoKey);
  if (!keys) return false;
  await dbPut('kv', { id: teamKeyId(sealed.salt), key: cryptoKey }).catch((ex) => console.warn('The team key is not kept in this browser', ex));
  Object.assign(team, { keys, cryptoKey, salt: sealed.salt, sealed });
  refreshSatellite();
  return true;
}

/** Seal `keys` into the workspace with the team key (a new one from `pass` when there is none yet). */
async function sealTeam(keys, pass = '') {
  if (pass) {
    const salt = newSalt(), cryptoKey = await teamKeyFrom(pass, salt);
    await dbPut('kv', { id: teamKeyId(salt), key: cryptoKey }).catch((ex) => console.warn('The team key is not kept in this browser', ex));
    Object.assign(team, { cryptoKey, salt });
  }
  const ws = S().ws, list = Object.keys(keys).length;
  const next = list ? await sealKeys(keys, team.cryptoKey, team.salt) : null;
  const { sharedKeys: _old, ...rest } = ws;
  if (setWs(next ? { ...rest, sharedKeys: next } : rest) === false) return false;
  Object.assign(team, { keys: list ? keys : null, sealed: next });
  if (!list) Object.assign(team, { cryptoKey: null, salt: '' });
  refreshSatellite();
  return true;
}

/** Forget the team key in this browser: the shared keys are no longer used here until the passphrase is typed again. */
async function forgetTeam() {
  if (team.salt) await dbDelete('kv', teamKeyId(team.salt)).catch(() => {});
  Object.assign(team, { keys: null, cryptoKey: null, salt: '' });
  refreshSatellite();
}

/** Settings: where satellite pictures come from. The choice and its key stay in this browser; a key shared with the team is sealed in the workspace. */
let satDraft = null, satFound = null, teamMsg = '';      // satFound: {for, passes?, mosaics?, note} — what was last listed, kept while Settings is open
function satelliteSettings(redraw) {
  const saved = normalSatellite(loadPref('satellite', EMPTY_SATELLITE));
  const d = satDraft || (satDraft = { ...saved }), p = SAT_PRESETS.find((x) => x.id === d.preset) || SAT_PRESETS[0];
  // what the requests use: this browser's own key, or else the team's; `d` (and what is saved) holds only the own key
  const E = () => withTeamKey(d, team.keys), teamHas = !!team.keys?.[d.preset]?.key;
  const field = (id, label, k, placeholder = '', type = 'text', extra = {}) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
    h('input', { class: 'textfield', type, id, value: d[k] ?? '', placeholder, autocomplete: 'off', spellcheck: 'false', ...extra, oninput: (e) => { d[k] = e.target.value; check(); } }));
  const problem = h('div', { class: 'tb-err', id: 'sat-problem' });
  const apply = (quiet = false) => {
    savePref('satellite', normalSatellite(d));
    const list = withSatellite(S().backgrounds, E()), ws = S().ws, sat = satelliteBackground(E());
    render.bg = null;      // the same id may now stand for another source
    store.set({ backgrounds: list });
    setWs({ ...ws, background: sat ? SAT_ID : (ws.background === SAT_ID ? (list[0]?.id || 'none') : ws.background) });
    if (!quiet) toast(sat ? tx`"${sat.name}" is now among the backgrounds and is shown.` : tx('Satellite imagery is off.'));
  };
  const save = h('button', { class: 'btn primary', id: 'sat-save', onclick: () => { apply(); redraw(); } }, tx('Use this'));
  const check = () => { const why = satelliteProblem(E()); problem.textContent = why; problem.hidden = !why; save.disabled = !!why; };
  const foundKey = () => `${d.preset}|${String(E().key || '').trim()}`, found = satFound?.for === foundKey() ? satFound : null;
  const note = h('p', { class: 'muted', id: 'sat-found-note' }, found?.note || '');

  // Planet: the mosaics this key may use
  const listMosaics = async () => {
    const key = String(E().key || '').trim();
    if (!key) { note.textContent = tx('Paste the Planet API key first.'); return; }
    note.textContent = tx('Asking Planet for your mosaics…');
    try {
      let url = planetMosaicsUrl(key), all = [];
      for (let page = 0; url && page < 8; page++) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? tx('Planet did not accept the key') : tx`Planet answered ${res.status}`);
        const { list, next } = planetMosaics(await res.json());
        all = all.concat(list);
        url = next && !/api_key=/.test(next) ? `${next}${next.includes('?') ? '&' : '?'}api_key=${encodeURIComponent(key)}` : next;
      }
      satFound = { for: foundKey(), mosaics: all, note: all.length ? tx`${all.length} mosaics. Pick one below, or type a name.` : tx('Your Planet account has no basemap mosaics.') };
    } catch (ex) {
      satFound = { for: foundKey(), mosaics: [], note: tx`The list could not be read (${ex.message || tx('no answer')}). Find the mosaic's name in Planet Explorer under Basemaps and type it.` };
    }
    redraw();
  };

  // Sentinel Hub: the layers of the configuration, so nobody has to find the name in the dashboard
  const listLayers = async (quiet = false) => {
    const url = capabilitiesUrl(E());
    if (!url) { if (!quiet) note.textContent = tx`Paste the ${tx(p.keyName || 'key')} first.`; return null; }
    if (!quiet) note.textContent = tx('Reading the layers of your configuration…');
    let layers = [], msg;
    try {
      const res = await fetch(url), text = await res.text();
      if (!res.ok) throw new Error(passesError(res.status, text, p.name.replace(/ Sentinel-2.*| by Planet.*/, '')).message);
      layers = layersFrom(text);
      const now = String(d.layers || '').trim();
      if (p.listWithoutKey) msg = tx`${layers.length} layers.${layers.includes(now) ? tx` "${now}" is one of them.` : ''} Pick one below if you want another.`;
      else if (!layers.includes(now)) {
        const tc = trueColourLayer(layers);
        if (tc) { d.layers = tc; msg = tx`${layers.length} layers. ${now ? tx`"${now}" is not one of them, so ` : ''}"${tc}" (true colour) is chosen; pick another below if you like.`; }
        else msg = tx`${layers.length} layers, none of them true colour. Pick one below.`;
      } else msg = tx`${layers.length} layers. "${now}" is one of them.`;
      if (!layers.length) msg = p.listWithoutKey ? tx`${p.name} lists no layers. Type the layer's name in Layer.` : tx('The configuration has no layers. Add one in the Sentinel Hub dashboard (the Full WMS template has them all).');
    } catch (ex) { msg = tx`The layers could not be read. ${ex.message || tx('There was no answer: check the network')}.`; }
    satFound = { ...(found || {}), for: foundKey(), layers, note: msg };
    if (!quiet) redraw();
    return layers;
  };

  // Sentinel-2: the passes over what the map shows
  const findPasses = async () => {
    const bbox = mapview.viewExtent3857?.();
    if (!bbox) { note.textContent = tx('The map is not ready yet.'); return; }
    const w = bbox[2] - bbox[0], hgt = bbox[3] - bbox[1];
    if (w * hgt > 4e10) { note.textContent = tx('Zoom in to your fields first (to less than about 200 km across).'); return; }
    note.textContent = tx('Looking for Sentinel-2 pictures over the map, the last 12 months…');
    const to = new Date(), from = new Date(Date.UTC(to.getUTCFullYear() - 1, to.getUTCMonth(), to.getUTCDate()));
    const iso = (t) => t.toISOString().slice(0, 10);
    try {
      // a layer name the configuration does not have shows nothing on the map: check it on the way
      let fixed = '';
      if (!found?.layers?.length && capabilitiesUrl(E())) {
        const was = String(d.layers || '').trim(), layers = await listLayers(true);
        if (layers?.length && d.layers !== was) {
          fixed = tx` Layer set to "${d.layers}", the true colour layer of your configuration.`;
          if (saved.preset === d.preset && !satelliteProblem(E())) apply(true);      // already in use: show the layer that exists
        }
      }
      const passes = await fetchPasses(E(), bbox, iso(from), iso(to));
      satFound = { for: foundKey(), passes, layers: satFound?.for === foundKey() ? satFound.layers : found?.layers, note: (passes.length ? tx`${passes.length} dates with at most ${cloudLimit(d)} % cloud. Tap a date or a month to show it.` : tx`No pictures with at most ${cloudLimit(d)} % cloud. Raise the cloud limit and look again.`) + fixed };
    } catch (ex) {
      satFound = { for: foundKey(), passes: [], layers: found?.layers, note: tx`The pictures could not be listed. ${ex.message || tx('There was no answer: check the network')}.` };
    }
    redraw();
  };
  const show = (patch) => { Object.assign(d, patch); if (!satelliteProblem(E())) { apply(true); toast(tx`Showing ${satelliteBackground(E()).name}.`); } redraw(); };
  const passList = found?.passes?.length ? h('div', { id: 'sat-passes', class: 'tablewrap' }, passesByMonth(found.passes).map((g) => h('div', { class: 'field' },
    h('div', { class: 'seg' },
      h('button', { class: 'chip', 'data-month': g.month, 'aria-pressed': String(d.when === 'month' && d.month === g.month), onclick: () => show({ when: 'month', month: g.month }) }, tx`${g.month}: clearest`),
      g.passes.map((x) => h('button', { class: 'chip', 'data-date': x.date, 'aria-pressed': String(d.when === 'date' && d.date === x.date), onclick: () => show({ when: 'date', date: x.date }) },
        `${Number(x.date.slice(8))}${x.cloud == null ? '' : ` · ${Math.round(x.cloud)} %`}`)))))) : null;

  const dated = p.dated ? [
    h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Which pictures')),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Which pictures'), id: 'sat-when' }, WHEN_CHOICES.map((x) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String((d.when || 'latest') === x.key), 'data-key': x.key, onclick: () => { d.when = x.key; redraw(); } }, x.label)))),
    d.when === 'date' ? field('sat-date', tx('Date'), 'date', '', 'date') : null,
    d.when === 'month' ? field('sat-month', tx('Month'), 'month', 'YYYY-MM', 'month') : null,
    field('sat-cloud', tx('Most cloud in a picture (%)'), 'cloud', '30', 'number', { min: '0', max: '100', step: '5' }),
    h('div', { class: 'seg' }, h('button', { class: 'btn', id: 'sat-find', onclick: findPasses }, tx('Find pictures over the map'))),
    note, passList] : [];
  const mosaics = p.needsMosaic ? [
    h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, tx('Mosaic')),
      h('input', { class: 'textfield', id: 'sat-mosaic', list: 'sat-mosaic-list', value: d.mosaic || '', placeholder: 'global_monthly_2026_10_mosaic', autocomplete: 'off', spellcheck: 'false', oninput: (e) => { d.mosaic = e.target.value; check(); } }),
      h('datalist', { id: 'sat-mosaic-list' }, (found?.mosaics || []).map((m) => h('option', { value: m.name }, m.from ? tx`${m.from} to ${m.to}` : '')))),
    h('div', { class: 'seg' }, h('button', { class: 'btn', id: 'sat-mosaics', onclick: listMosaics }, tx('List my mosaics'))),
    note] : [];

  // kept pictures of an area, for Through time without a network
  const keepBox = p.dated ? keepSection(d, found, redraw) : null;
  const box = h('div', { class: 'field', id: 'sat-settings' }, h('div', { class: 'lab' }, tx('Satellite imagery')),
    h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Satellite imagery'), id: 'sat-preset' }, SAT_PRESETS.map((x) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(x.id === d.preset), 'data-key': x.id, onclick: () => { if (d.preset !== x.id) Object.assign(d, switchSource(d, x.id)); redraw(); } }, x.name))),
    p.help ? h('p', { class: 'muted' }, p.help) : null,
    p.setup ? h('details', { class: 'sat-setup', id: 'sat-setup', open: !!satelliteProblem(E()) },
      h('summary', {}, tx('How to set it up, step by step')),
      h('ol', {}, p.setup.map((step) => h('li', {}, stepParts(step, location.origin).map((x) => (x.href ? h('a', { href: x.href, target: '_blank', rel: 'noopener' }, x.label) : x.text)))))) : null,
    p.custom ? field('sat-url', p.kind === 'wms' ? tx('Address of the service') : tx('Tile address'), 'url', p.kind === 'wms' ? 'https://…/wms' : 'https://…/{z}/{x}/{y}.jpg?key={key}') : null,
    p.kind === 'wms' && p.custom ? field('sat-layers', tx('Layer'), 'layers', p.layers || '') : null,
    p.needsKey || p.custom || p.optionalKey ? field('sat-key', p.keyName ? tx(p.keyName) : (p.custom ? tx('Key (if the address has {key})') : tx('Key')), 'key', teamHas ? tx('Shared by the team (hidden). Paste your own to use it instead') : '', 'password',
      { 'data-source': d.preset, oncopy: (e) => e.preventDefault(), oncut: (e) => e.preventDefault() }) : null,
    p.needsKey || p.custom || p.optionalKey ? teamBox(d, p, redraw) : null,
    ...(p.kind === 'wms' && !p.custom ? [
      field('sat-layers', tx('Layer'), 'layers', p.layers || '', 'text', { list: 'sat-layer-list' }),
      h('datalist', { id: 'sat-layer-list' }, (found?.layers || []).map((n) => h('option', { value: n }))),
      h('div', { class: 'seg' }, h('button', { class: 'btn', id: 'sat-list-layers', onclick: () => listLayers() }, p.listWithoutKey ? tx('List the layers') : tx('List my layers'))),
      p.dated ? null : note] : []),
    ...mosaics, ...dated,
    p.custom ? field('sat-name', tx('Name in the list of backgrounds'), 'name', tx('Satellite')) : null,
    problem, h('div', { class: 'seg' }, save), keepBox,
    h('p', { class: 'muted' }, tx('The pictures come straight from the source you choose, so that source sees your address on the internet and which area you look at. Each source keeps its own key. A key you paste is kept in this browser only; a key shared with the team is written into the workspace only sealed with the team passphrase.')));
  check();
  return box;
}

/** Settings: share the chosen source's key with everyone who opens this workspace, sealed with a team passphrase. */
function teamBox(d, p, redraw) {
  const sealed = S().ws.sharedKeys, own = String(d.key || '').trim(), names = (ids) => ids.map((id) => SAT_PRESETS.find((x) => x.id === id)?.name || id).join(', ');
  const msg = h('p', { class: 'tb-err', id: 'team-msg', role: 'alert', hidden: !teamMsg }, teamMsg);
  const say = (t) => { teamMsg = t; msg.textContent = t; msg.hidden = !t; };
  const pw = (id, label, auto) => h('input', { class: 'textfield', type: 'password', id, placeholder: label, 'aria-label': label, autocomplete: auto, spellcheck: 'false' });
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (ex) { console.error(ex); say(tx`It did not work: ${ex.message || ex}`); } btn.disabled = false; };
  const head = h('summary', {}, team.keys ? tx`Keys shared with the team: ${names(sharedSources(team.keys)) || tx('none')}` : isSealed(sealed) ? tx('This workspace holds keys shared by the team') : tx('Share this key with the team'));
  const parts = [];
  if (isSealed(sealed) && !team.keys) {
    // locked here: the passphrase opens them
    const a = pw('team-pass', tx('Team passphrase'), 'current-password');
    const btn = h('button', { class: 'btn', id: 'team-open', onclick: () => busy(btn, async () => { if (await unlockTeam(a.value)) { say(''); toast(tx('The keys shared with the team are in use in this browser.')); redraw(); } else say(tx('That is not the team passphrase.')); }) }, tx('Use the shared keys'));
    parts.push(h('p', { class: 'muted' }, tx('Type the team passphrase once on this computer. Ask whoever set up the shared folder for it.')), a, h('div', { class: 'seg' }, btn));
  } else {
    const has = !!team.keys?.[d.preset]?.key, needNew = !team.keys;
    const a = needNew ? pw('team-new', tx('A new team passphrase'), 'new-password') : null, b = needNew ? pw('team-again', tx('The same again'), 'new-password') : null;
    const share = h('button', { class: 'btn', id: 'team-share', disabled: !own || !!satelliteProblem(d), onclick: () => busy(share, async () => {
      if (needNew) { const why = passphraseProblem(a.value, b.value); if (why) { say(why); return; } }
      if (await sealTeam({ ...(team.keys || {}), [d.preset]: { key: own } }, needNew ? a.value : '')) {
        // the key is the team's now: this browser uses it from there and no longer keeps a copy of its own
        d.key = '';
        savePref('satellite', normalSatellite(d));
        say(''); toast(tx`The ${tx(p.keyName || 'key')} of ${p.name} is shared, sealed, with everyone who opens this workspace.`); redraw();
      } }) }, has ? tx('Share this key instead') : tx('Share this key with the team'));
    const stop = has ? h('button', { class: 'btn', id: 'team-stop', onclick: () => busy(stop, async () => { const { [d.preset]: _, ...rest } = team.keys; if (await sealTeam(rest)) { say(''); toast(tx`${p.name} no longer has a shared key.`); redraw(); } }) }, tx('Stop sharing this key')) : null;
    const forget = team.keys ? h('button', { class: 'btn', id: 'team-forget', onclick: () => busy(forget, async () => { await forgetTeam(); redraw(); }) }, tx('Forget the passphrase here')) : null;
    parts.push(h('p', { class: 'muted' }, needNew
      ? tx('Paste the key above, choose a passphrase for the team and share it. The key goes into the workspace sealed (AES-256), so it travels with the workspace file, the backup and the shared folder but is of no use without the passphrase. Tell the passphrase to your colleagues yourself, not in the shared folder.')
      : tx('Shared keys go into the workspace sealed with the team passphrase. They are used here but never shown, and the key field stays empty.')),
    a, b, h('div', { class: 'seg' }, share, stop, forget));
  }
  parts.push(h('p', { class: 'muted' }, tx('A browser that shows the pictures sends the key to the source, so someone with the passphrase could still find it in the browser\'s developer tools. Limit each key at its source to this site where the source allows it (Mapbox, MapTiler, Esri).')));
  return h('details', { class: 'sat-setup', id: 'sat-team', open: isSealed(sealed) && !team.keys ? true : null }, head, ...parts, msg);
}

/** Settings: keep the Sentinel-2 pictures of an area, season by season, in this browser. */
let keepDraft = null;
function keepSection(d, found, redraw) {
  const year = new Date().getUTCFullYear(), k = keepDraft || (keepDraft = { name: '', fromYear: year - 2, m0: 4, m1: 10, capMB: DEFAULT_CAP_MB, ndvi: false });
  const months = [tx('Jan'), tx('Feb'), tx('Mar'), tx('Apr'), tx('May'), tx('Jun'), tx('Jul'), tx('Aug'), tx('Sep'), tx('Oct'), tx('Nov'), tx('Dec')];
  const sel = (id, label, key, opts) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
    h('select', { class: 'textfield', id, onchange: (e) => { k[key] = Number(e.target.value); } }, opts.map(([v, t]) => h('option', { value: String(v), selected: k[key] === v ? true : null }, t))));
  const msg = h('p', { class: 'tb-err', id: 'keep-problem', hidden: true });
  const start = () => {
    const e = withTeamKey(d, team.keys), bbox = mapview.viewExtent3857?.(), why = !String(e.key || '').trim() ? tx('Paste the instance id and press Use this first.') : areaProblem(bbox);
    if (why) { msg.textContent = why; msg.hidden = false; return; }
    if (satelliteProblem(e)) { msg.textContent = satelliteProblem(e); msg.hidden = false; return; }
    savePref('satellite', normalSatellite(d));      // the area is fetched with the source as it is set here
    const main = String(d.layers || SAT_PRESETS.find((x) => x.id === d.preset)?.layers || '').trim();
    const ndvi = k.ndvi ? (found?.layers || []).find((n) => /^NDVI$/i.test(n)) || 'NDVI' : '';
    const a = kept.add(newArea({ name: k.name.trim() || tx`Area ${kept.areas().length + 1}`, bbox, fromYear: k.fromYear, months: [Math.min(k.m0, k.m1), Math.max(k.m0, k.m1)], layers: [main, ndvi], capMB: k.capMB, cloud: cloudLimit(d) }));
    keepDraft = null;
    kept.update(a.id).then((r) => { if (r?.added) toast(tx`${r.added} Sentinel-2 pictures of "${a.name}" kept.`); });
    redraw();
  };
  const list = h('div', { id: 'sat-areas' });
  const paint = () => {
    list.replaceChildren(...kept.areas().map((a) => {
      const run = kept.progress(a.id), n = Object.keys(a.dates || {}).length, mb = areaBytes(a) / 1048576;
      const status = run ? (run.total ? tx`Fetching ${run.done} of ${run.total}…` : run.note) : tx`${n} picture${n === 1 ? '' : 's'}, ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} of ${a.capMB} MB · seasons from ${a.fromYear}, ${months[a.months[0] - 1]} to ${months[a.months[1] - 1]} · ${a.layers.join(tx(' and '))}${a.lastNote ? ` · ${a.lastNote}` : ''}`;
      return h('div', { class: 'keep-area', 'data-area': a.id },
        h('div', {}, h('b', {}, a.name), h('div', { class: 'muted keep-status' }, status)),
        h('div', { class: 'seg' },
          h('button', { class: 'btn', 'data-act': 'keep-show', onclick: () => mapview.fit3857(a.bbox) }, tx('Show')),
          h('button', { class: 'btn', 'data-act': 'keep-update', disabled: !!run, onclick: () => kept.update(a.id) }, tx('Fetch new')),
          n ? h('button', { class: 'btn', 'data-act': 'keep-refetch', disabled: !!run, title: tx('Fetch every picture of the area again, for example after Show logo was unticked in the configuration'), onclick: async () => { if (await confirmSheet(tx`Fetch the pictures of "${a.name}" again?`, tx`Its ${n} kept picture${n === 1 ? ' is' : 's are'} fetched again from Copernicus, without the black edges and, once Show logo is unticked in your configuration, without the logo. It counts against the free tiles of the month.`, tx('Fetch again'))) kept.refetch(a.id); } }, tx('Fetch again')) : null,
          h('button', { class: 'btn', 'data-act': 'keep-remove', onclick: async () => { if (await confirmRemoveArea(a)) kept.remove(a.id); } }, tx('Remove'))));
    }));
  };
  satAreasPaint = paint;
  paint();
  return h('details', { class: 'sat-setup', id: 'sat-keep', open: kept.areas().length ? true : null },
    h('summary', {}, tx('Keep the pictures of an area')),
    h('p', { class: 'muted' }, tx('One picture per date, cut to the area the map shows, at the satellite\'s 10 m. Older seasons are fetched once, newer pictures each time the planner opens. Through time then shows them without a network. When an area reaches its space, its cloudiest pictures go first.')),
    h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, tx('Name')), h('input', { class: 'textfield', id: 'keep-name', value: k.name, placeholder: 'Vollebekk', oninput: (e) => { k.name = e.target.value; } })),
    sel('keep-from', tx('Seasons from'), 'fromYear', Array.from({ length: 8 }, (_, i) => [year - i, String(year - i)])),
    h('div', { class: 'seg' }, sel('keep-m0', tx('From month'), 'm0', months.map((m, i) => [i + 1, m])), sel('keep-m1', tx('To month'), 'm1', months.map((m, i) => [i + 1, m]))),
    sel('keep-cap', tx('Most space for the area'), 'capMB', [[50, '50 MB'], [100, '100 MB'], [200, '200 MB'], [500, '500 MB'], [1000, '1 GB']]),
    h('label', { class: 'checkrow' }, h('input', { type: 'checkbox', id: 'keep-ndvi', checked: k.ndvi ? true : null, onchange: (e) => { k.ndvi = e.target.checked; } }), tx('Also keep NDVI (the configuration needs an NDVI layer)')),
    msg,
    h('div', { class: 'seg' }, h('button', { class: 'btn', id: 'keep-start', onclick: start }, tx('Keep pictures of what the map shows'))),
    list);
}

async function confirmRemoveArea(a) {
  const n = Object.keys(a.dates || {}).length;
  return !n || confirmSheet(tx`Remove "${a.name}"?`, tx`Its ${n} kept picture${n === 1 ? ' goes' : 's go'} from this browser. Copernicus still has them: keeping the area again fetches them again.`, tx('Remove'));
}

/** What changed, release by release, in plain words, each with a link into the guide. */
function whatsNewSheet(list, title = tx('What is new')) {
  const sheet = openSheet({ title, body: h('div', { class: 'news', id: 'news' },
    list.map((r) => h('section', {},
      h('h3', {}, tx`Version ${r.version}`, h('span', { class: 'muted' }, ` · ${releaseTime(r.date)}`)),
      h('ul', {}, r.items.map((it) => h('li', {}, tx(it.text), it.guide ? [' ', h('a', { href: `${GUIDE_FILE}#${it.guide}`, target: '_blank', rel: 'noopener', onclick: (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); sheet.close(); help.open(it.guide); } }, tx('More in the guide'))] : null))))),
    h('p', { class: 'muted' }, tx('This list is always under Settings, About, and under the ? button at the top, with the guide.'))),
    foot: [h('button', { class: 'btn primary', id: 'news-ok', onclick: () => sheet.close() }, 'OK')] });
}

/** After an update: tell what is new since the version this browser last opened. A first visit is not an update. */
function greetAfterUpdate(hasData) {
  const seen = loadPref('plannerSeenVersion', '');
  if (seen === APP_VERSION) return;
  const news = newsSince(typeof seen === 'string' ? seen : '', hasData);
  if (TEST_PAGE) return;   // the live planner owns plannerSeenVersion; the test page neither writes it nor greets
  savePref('plannerSeenVersion', APP_VERSION);
  if (news.length) whatsNewSheet(news, seen ? tx`New since you were last here (${seen})` : tx('What is new'));
}

/** Who changed what, newest first; `about` narrows it to the lines naming one of these. */
function historySheet(about = null, title = tx('History of changes')) {
  const all = [...(S().ws.log || [])].reverse();
  const rows = about ? all.filter((e) => about.some((n) => e.what.includes(`"${n}"`))) : all;
  const list = h('div', { id: 'history-list' });
  const when = (iso) => new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const meta = (g) => h('div', { class: 'histmeta' }, h('b', {}, tx(g.by)), h('span', {}, when(g.at)));
  const fill = (q = '') => {
    const t = q.trim().toLowerCase(), hit = (e) => !t || `${e.by} ${shownText(e.what)}`.toLowerCase().includes(t);
    // one action that changed many layers is one row; it opens to list them
    const groups = H.groupLog(rows).map((g) => ({ ...g, all: g.items.length, items: g.items.filter(hit) })).filter((g) => g.items.length).slice(0, 400);
    list.replaceChildren(groups.length ? h('ul', { class: 'histlist' }, groups.map((g) => h('li', { class: 'histrow' },
      g.all > 1
        ? h('details', { class: 'histmany', open: t && g.items.length < g.all ? true : null }, h('summary', {}, h('span', { class: 'histwhat' }, shownText(g.what)), h('span', { class: 'histcount', title: tx`${g.all} changes at once` }, String(g.all))),
          h('ul', {}, g.items.map((e) => h('li', {}, shownText(e.what)))))
        : h('div', { class: 'histwhat' }, shownText(g.items[0].what)),
      meta(g))))
      : h('p', { class: 'muted' }, rows.length ? tx('Nothing matches.') : tx('Nothing written down yet. Changes from now on are listed here, with the name set under Settings.')));
  };
  fill();
  const hs = openSheet({ title, body: [
    myName() ? null : h('p', { class: 'note', id: 'history-noname' }, tx('Your changes are written down as "Someone" until you give your name. '),
      h('button', { class: 'btn small', id: 'history-setname', onclick: () => { hs.close(); setupSheet(); } }, tx('Give my name…'))),
    rows.length > 8 ? h('input', { class: 'textfield', id: 'history-find', type: 'search', placeholder: tx('Find a name or a layer'), oninput: (e) => fill(e.target.value) }) : null,
    h('div', { class: 'tablewrap', 'data-own-touch': true }, list)].filter(Boolean),
  foot: rows.length ? [h('button', { class: 'btn', id: 'history-csv', onclick: () => download(`planner-history_${timeStamp(new Date())}.csv`, H.logCsv({ log: [...rows].reverse() }), 'text/csv') }, tx('Save as CSV'))] : null });
}

/**
 * Open the planner in another language. The page loads again: everything is kept in this browser, only undo and the
 * session's timeline start over, so that is asked about once there is something in them.
 */
let changingLanguage = false;
async function switchLanguage(v) {
  if (v === lang) return;
  if (timeline?.steps.length > 1 && !(await confirmSheet(tx('Change the language?'), tx('The page opens again in the other language. Your work stays; undo and the timeline of this session start over.'), LANGUAGES.find((l) => l.key === v).label))) return;
  if (!chooseLanguage(v)) { toast(tx('This browser does not keep the choice of language.'), 'bad'); return; }
  clearTimeout(saveTimer);
  await dbPut('kv', { id: 'workspace', value: S().ws }).catch(() => {});
  changingLanguage = true;
  location.reload();
}
/**
 * The language in a backup is that of the person who made it: it comes along to their other computer, but a
 * colleague's shared folder does not change it, and neither does a backup once a language was chosen here.
 */
function takeLanguage(p, shared) {
  const v = LANGUAGES.find((l) => l.key === p?.lang)?.key, me = myName(), by = String(p?.langBy || '');
  if (!v || chosenLanguage() || !(by === me ? me || !shared : !shared && (!me || !by))) return;
  if (!chooseLanguage(v) || v === lang) return;
  const box = toast(tx`Your language, ${LANGUAGES.find((l) => l.key === v).label}, came along. It is used the next time the page opens.`, '', true);
  box.firstChild.after(h('button', { class: 'btn small', id: 'language-now', onclick: () => switchLanguage(v) }, tx('Change now')));
}

/** Settings in six sections: Look, You and sharing, Images, Data, Tools, About. `at`: a section to scroll to. */
function settingsSheet(at = '') {
  if (typeof at !== 'string') at = '';
  let sheet = null;
  const SECTIONS = [['look', tx('Look')], ['you', tx('You and sharing')], ['images', tx('Images')], ['data', 'Data'], ['tools', tx('Tools')], ['about', tx('About')]];
  const head = (key, text) => h('h3', { class: 'setsec', id: `set-sec-${key}` }, text);
  const go = (key) => sheet?.body.querySelector(`#set-sec-${key}`)?.scrollIntoView({ block: 'start', behavior: S().motion === 'off' ? 'auto' : 'smooth' });
  const btn = (id, label, fn) => h('button', { class: 'btn', id, onclick: () => { sheet.close(); fn(); } }, label);
  const draw = async () => {
    const s = S(), space = await storageEstimate();
    const set = (key) => (value) => { store.set({ [key]: value }); savePref(key, value); draw(); };
    const body = [
      h('nav', { class: 'setnav', 'aria-label': tx('Sections of the settings') }, SECTIONS.map(([k, t]) => h('button', { class: 'chip', onclick: () => go(k) }, t))),
      head('look', tx('Look')),
      seg('Språk / Language', LANGUAGES, lang, switchLanguage),
      seg(tx('Theme'), [{ key: 'device', label: tx('As the device') }, { key: 'day', label: tx('Day') }, { key: 'soft', label: tx('Soft grey') }, { key: 'night', label: tx('Night') }], s.theme, set('theme')),
      seg(tx('Size'), [{ key: 'auto', label: tx('Auto') }, { key: 'compact', label: tx('Compact') }, { key: 'comfort', label: tx('Comfort') }, { key: 'large', label: tx('Large') }], s.size, set('size')),
      seg(tx('Animation'), [{ key: 'full', label: tx('On') }, { key: 'device', label: tx('Follow the device') }, { key: 'off', label: tx('Off') }], s.motion, set('motion')),
      head('you', tx('You and sharing')),
      h('div', { class: 'field' }, h('label', { for: 'set-me' }, tx('Your name, for the history of changes')),
        h('input', { class: 'textfield', id: 'set-me', type: 'text', maxlength: '40', value: myName(), placeholder: tx('For example Kari or "Field team"'),
          onchange: (e) => savePref('me', e.target.value.trim()) }),
        h('p', { class: 'muted' }, tx('Kept on this device. It goes beside every change you make; the history travels with the workspace, the backup and the shared folder.'))),
      h('div', { class: 'fs-tools' }, btn('set-setup', tx('Shared folder…'), () => setupSheet())),
      head('images', tx('Images')),
      backup.qualityRow(),
      satelliteSettings(draw),
      h('p', { class: 'note', id: 'storage-note' }, tx`What is kept for your images takes ${fmtBytes(images.keptBytes())}.` + (space.quota ? tx` This browser allows about ${fmtBytes(space.quota)} for this site; ${fmtBytes(space.used)} is used.` : '')),
      head('data', 'Data'),
      h('p', { class: 'muted' }, tx('Everything is kept in this browser on this device. Clearing the site data in the browser removes it; save a workspace file or a backup to keep a copy.')),
      h('div', { class: 'fs-tools' }, btn('set-backup', tx('Save, backup and restore…'), () => backup.open()), btn('set-history', tx('History of changes…'), () => historySheet()), btn('set-timeline', tx('Timeline of this session…'), () => timelineSheet())),
      head('tools', tx('Tools')),
      h('div', { class: 'fs-tools' }, btn('set-snap', tx('What points catch on (snap)…'), () => snapSheet()), btn('set-strays', tx('Find misplaced shapes…'), () => allStraysSheet()), btn('set-doubles', tx('Find layers that are here twice…'), () => duplicatesSheet())),
      head('about', tx('About')),
      h('p', { id: 'about' }, tx`Field Trial Planner, version ${APP_VERSION}${TEST_PAGE ? tx(' (test version)') : ''}, released ${releaseTime(RELEASED)}.`),
      h('p', { class: 'muted' }, TEST_PAGE ? tx('This is the redesigned planner as a test page. It works on the same data in this browser as the live planner.') : tx('It updates by itself when you open it with a connection. After an update it tells you what is new.')),
      h('div', { class: 'fs-tools' }, btn('set-news', tx('What is new…'), () => whatsNewSheet(RELEASES, tx('What is new, release by release'))), btn('guide-link', tx('Help and the guide…'), () => help.open()), btn('set-keys', tx('Keys…'), () => keysSheet())),
    ];
    if (sheet) sheet.body.replaceChildren(...body); else { sheet = openSheet({ title: tx('Settings'), body, onClose: () => { satDraft = null; satFound = null; } }); sheet.el.classList.add('roomy'); if (at) requestAnimationFrame(() => go(at)); }
  };
  draw();
}
/** The keys that work on a computer. */
function keysSheet() {
  openSheet({ title: tx('Keys'), body: h('table', { class: 'keys' }, h('tbody', {}, KEYS.map(([k, what]) => h('tr', {}, h('td', {}, ...k.split(', ').flatMap((x, i) => [i ? tx(' or ') : '', h('kbd', {}, x)])), h('td', {}, what))))) });
}

// ---- events and start -----------------------------------------------------------------------------------------------------

// a long press with a finger is a right click: the same menus on a phone
let pressTimer = 0, pressAt = null, nativeMenu = 0;
document.addEventListener('contextmenu', (e) => { if (e.isTrusted) { nativeMenu = Date.now(); clearTimeout(pressTimer); } }, true);
document.addEventListener('touchstart', (e) => {
  clearTimeout(pressTimer);
  const t = e.touches.length === 1 ? e.touches[0] : null, el = t && e.target.closest?.('.prow, #map');
  if (!el || e.target.closest('.draghandle, input, .switch')) return;
  pressAt = [t.clientX, t.clientY];
  pressTimer = setTimeout(() => {
    if (Date.now() - nativeMenu < 900) return;       // the browser made a right click of it itself
    swallowClick = true;                             // lifting the finger must not also press what lies under it
    e.target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: pressAt[0], clientY: pressAt[1] }));
  }, 650);
}, { passive: true });
let swallowClick = false;
document.addEventListener('click', (e) => { if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); } }, true);
document.addEventListener('touchmove', (e) => { const t = e.touches[0]; if (pressAt && t && Math.hypot(t.clientX - pressAt[0], t.clientY - pressAt[1]) > 10) clearTimeout(pressTimer); }, { passive: true });
for (const type of ['touchend', 'touchcancel']) document.addEventListener(type, () => { clearTimeout(pressTimer); if (swallowClick) setTimeout(() => { swallowClick = false; }, 400); }, { passive: true });

$('#panel').addEventListener('click', panelAction);
$('#panel').addEventListener('dblclick', orthoDouble);
$('#panel').addEventListener('contextmenu', panelContext);
$('#panel').addEventListener('input', panelInput);
$('#btn-add').addEventListener('click', addSheet);
$('#btn-add2').addEventListener('click', addSheet);
$('#btn-newtrial').addEventListener('click', () => { noteAction('new-trial'); trials.openBuilder(); });
if (TEST_PAGE) $('#test-tag').hidden = false;
// on a phone, Help and Settings sit behind one button
$('#btn-more').addEventListener('click', async () => {
  const key = await ask(tx('Help and settings'), [{ key: 'help', icon: 'help', label: tx('Help'), sub: tx('The guide, the tour and what is new') }, { key: 'settings', icon: 'settings', label: tx('Settings'), sub: tx('Look, your name and sharing, images, data, tools') },
    { key: 'language', icon: 'names', label: otherLanguage.label, sub: tx('Change the language of the app') }]);
  if (key === 'help') help.open(); else if (key === 'settings') settingsSheet(); else if (key === 'language') switchLanguage(otherLanguage.key);
});
// Measure: one button on the map opens the three ways to measure; the last one used is first in mind
{
  const btn = $('#btn-measure'), fly = $('#measure-bar');
  const openFly = (on) => { fly.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  btn.addEventListener('click', () => {
    if (btn.classList.contains('on')) { mapTools.stop(); return; }      // a tool is running: the button stops it
    openFly(fly.hidden);
  });
  fly.addEventListener('click', (e) => { if (e.target.closest('button')) openFly(false); });
  document.addEventListener('pointerdown', (e) => { if (!fly.hidden && !e.target.closest?.('.measurewrap')) openFly(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !fly.hidden) openFly(false); });
  // the button shows when one of the three is on
  new MutationObserver(() => { const on = [...fly.querySelectorAll('[aria-pressed="true"]')]; btn.classList.toggle('on', on.length > 0); btn.setAttribute('aria-pressed', String(on.length > 0)); btn.title = on.length ? tx`${on[0].getAttribute('aria-label')}: tap to stop` : tx('Measure: a distance, an area, or the coordinates of a point'); })
    .observe(fly, { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
}
for (const id of ['#btn-lang', '#btn-lang2']) { $(id).textContent = id === '#btn-lang' ? otherLanguage.short : otherLanguage.label; $(id).lang = otherLanguage.key; $(id).title = otherLanguage.label; $(id).setAttribute('aria-label', otherLanguage.label); $(id).addEventListener('click', () => switchLanguage(otherLanguage.key)); }
$('#btn-sample').addEventListener('click', addSample);
$('#btn-help').href = GUIDE_FILE;
$('#btn-help').addEventListener('click', (e) => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); help.open(); });   // with a key held, the guide opens in its own tab as any link does
$('#btn-tour').addEventListener('click', () => help.tour());
$('#btn-layers').addEventListener('click', openLayerSheet);
$('#btn-settings').addEventListener('click', () => settingsSheet());
$('#btn-fit').addEventListener('click', () => { mapview.fit(mapview.allExtent()); tellLeftOut(); });
$('#file-layers').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; importLayerFiles(f); });
$('#file-tractor').addEventListener('change', (e) => { const f = [...e.target.files]; e.target.value = ''; importTractorFiles(f); });
$('#file-workspace').addEventListener('change', async (e) => {
  const files = [...e.target.files]; e.target.value = '';
  if (files.some((x) => /\.zip$/i.test(x.name))) { await backup.restoreChosen(files); return; }     // a workspace saved with its orthomosaics
  const f = files.find((x) => /\.(json|planner)$/i.test(x.name)) || files.find((x) => !/\.tiff?$/i.test(x.name));
  if (!f) { if (files.length) toast(tx('Choose the workspace or backup file (.json or .zip), with its pictures if you like.'), 'warn'); return; }
  try {
    const text = await f.text();
    // a backup (with its pictures, when they were chosen too) is restored like from Backup and restore
    if (text.includes('"planner-backup"')) { await backup.restore(files.map((x) => ({ name: x.name, size: x.size, getFile: async () => x }))); return; }
    await openWorkspaceText(text);
  } catch (ex) { toast(`${f.name}: ${ex.message}`, 'bad'); }
});
$('#file-images').addEventListener('change', (e) => images.fromInput(e));

document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  // where the browser can, the place of a dropped image is remembered, so it need not be chosen again on a later visit
  const dropped = [...(e.dataTransfer?.items || [])].filter((it) => it.kind === 'file')
    .map((it) => ({ file: it.getAsFile(), handle: it.getAsFileSystemHandle ? it.getAsFileSystemHandle().then((x) => (x?.kind === 'file' ? x : null), () => null) : null })).filter((d) => d.file);
  const isImage = (d) => /\.tiff?$/i.test(d.file.name);
  const pictures = dropped.filter(isImage), layers = dropped.filter((d) => !isImage(d)).map((d) => d.file);
  (async () => { if (layers.length) await importLayerFiles(layers); if (pictures.length) await images.add(pictures); })();
});

installGestures({ topSheet, listEl: document.createElement('div'), groupOpen: () => false, back: () => {}, tab: () => {}, longPress: () => {},
  motion: () => S().motion === 'full' || (S().motion === 'device' && !matchMedia('(prefers-reduced-motion: reduce)').matches) });
matchMedia('(min-width: 1000px)').addEventListener('change', () => { if (wide()) closeLayerSheet(); mapview.map.updateSize(); });

/**
 * Set up this browser: whose changes these are (the history of changes names them), where the work is kept (a shared folder
 * or this browser only), and full or light orthomosaics. Shown at the start until a name is given; Settings opens it again.
 */
async function setupSheet({ atStart = false } = {}) {
  const input = h('input', { class: 'textfield', id: 'setup-name', type: 'text', maxlength: '40', value: myName(), placeholder: tx('For example Kari or "Field team"'), autocomplete: 'name' });
  const err = h('p', { class: 'pwerr', id: 'setup-err' });
  const syncBox = h('div', { class: 'field', id: 'setup-sync' });
  const say = (t) => toast(t, '', false, 'setup');
  const busy = (fn) => async () => { try { await fn(); } catch (ex) { toast(tx`That did not work: ${ex.message}`, 'bad'); } paintSync(); };
  async function paintSync() {
    const sh = await backup.shared(), folders = typeof window.showDirectoryPicker === 'function';
    const where = !sh?.handle ? null : backup.mode() === 'edit' ? tx('you edit the master') : sh.view === 'copy' ? tx('you plan in your own copy') : tx('you view the master');
    syncBox.replaceChildren(h('div', { class: 'lab' }, tx('Working with colleagues')),
      sh?.handle ? h('p', { id: 'setup-sync-state' }, tx`Shared folder "${sh.name}" is set up: ${where}. Every change is saved there by itself; the label at the top says how.`)
        : h('p', { class: 'muted', id: 'setup-sync-state' }, folders ? tx('No shared folder yet: your work is kept in this browser only. Open the folder a colleague shared in your synced OneDrive or Teams files, or share yours into one.')
          : tx('This browser cannot open folders (use Chrome or Edge on a computer for a shared folder). Your work is kept in this browser; save a workspace file to carry it.')),
      folders ? h('div', { class: 'row' },
        h('button', { class: 'btn', id: 'setup-open-shared', onclick: busy(async () => { await backup.openShared(say); }) }, sh?.handle ? tx('Open another shared folder…') : tx('Open a shared folder…')),
        sh?.handle ? null : h('button', { class: 'btn', id: 'setup-share', onclick: busy(async () => { await backup.publish(say); }) }, tx('Share to a folder…'))) : null);
  }
  await paintSync();
  return new Promise((resolve) => {
    const done = () => {
      const name = input.value.trim();
      if (!name) { err.textContent = tx('Give a name, so colleagues see who changed what. "Later" asks again next time.'); input.focus(); return; }
      savePref('me', name); sheet.close();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } });
    const sheet = openSheet({ title: atStart ? tx('Before you start') : tx('Name and shared folder'), onClose: () => resolve(myName()),
      body: h('div', { class: 'setup', id: 'setup' },
        h('div', { class: 'field' }, h('label', { for: 'setup-name' }, tx('Your name')), input, err,
          h('p', { class: 'muted' }, tx('It goes beside every change you make in the history of changes, which travels with the shared folder. Without it your changes show as "Someone". Kept on this device.'))),
        syncBox, backup.qualityRow()),
      foot: [h('button', { class: 'btn', id: 'setup-later', onclick: () => sheet.close() }, atStart ? tx('Later') : tx('Close')), h('button', { class: 'btn primary', id: 'setup-done', onclick: done }, tx('Done'))] });
    if (!myName()) input.focus();
  });
}

async function start() {
  let backgrounds = DEFAULT_BACKGROUNDS;
  try { backgrounds = (await (await fetch('config.json')).json()).backgrounds || []; } catch { toast(tx('The list of background maps could not be loaded; only "None" is offered.'), 'warn'); }
  let ws = M.emptyWorkspace();
  try {
    const saved = await dbGet('kv', 'workspace');
    if (saved?.value) ws = { ...ws, ...saved.value };
    for (const rec of await dbAll('fields')) shapes[rec.id] = rec.layers;
    addTrialShapes(ws);
    for (const g of ws.groups) g.fields = g.fields.filter((f) => ws.fields[f] && shapes[f]);
    await trials.load();
  } catch { toast(tx('This browser does not let the app keep data. What you add is gone when the page closes.'), 'warn', true); }
  await openTeamKeys(ws.sharedKeys);
  backgrounds = withSatellite(backgrounds, satPrefNow());
  if (!backgrounds.some((b) => b.id === ws.background)) ws.background = backgrounds.length && ws.background !== 'none' ? backgrounds[0].id : 'none';
  const loaded = await images.load();
  ws = trials.withLegacy(ws);
  store.set({ ws, images: loaded, backgrounds, ready: true });
  timeline = TL.startTimeline(snapshot(), logged('The workspace as the page opened'));
  paintUndo();
  if (ws.groups.length || loaded.length) setTimeout(() => mapview.fit(mapview.allExtent(), false), 80);
  await takeHandedOver();
  backup.checkShared();
  backup.checkReconnect();
  backup.paintWhere();
  backup.refreshFolder();
  // one status chip at the top: where the work is kept, unsaved changes, and how saving into a shared folder goes
  { const g = $('#status-group'), w = document.getElementById('where-pill'), c = document.getElementById('save-chip'); if (w) g.append(w); g.append(unsavedPill); if (c) g.append(c); }
  paintUnsaved();
  // no question at the start: the name is asked for when the first change is written down (askNameSoon)
  greetAfterUpdate(ws.groups.length > 0 || loaded.length > 0);
  // newer Sentinel-2 pictures of the kept areas: fetched in the background, a word when there are new ones
  if (kept.areas().length) setTimeout(async () => {
    for (const r of await kept.updateAll()) if (r.added) toast(tx`${r.added} new Sentinel-2 picture${r.added === 1 ? '' : 's'} of "${r.area.name}" kept.`);
  }, 1500);
  setTimeout(checkForUpdate, 5000);
}

// A project sent from MGIS2X Manager with its "On map" button is added as a season.
async function takeHandedOver() {
  const params = new URLSearchParams(location.search);
  if (!params.has(HANDOFF_PARAM)) return;
  params.delete(HANDOFF_PARAM);
  history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
  let item = null;
  try { item = await takeHandoff(Date.now()); } catch { /* no storage: handled below */ }
  if (!item) { toast(tx('The project from MGIS2X Manager did not arrive. Add the file here with "Add".'), 'warn'); return; }
  await importLayerFiles([new File([item.bytes], item.name)]);
}

const guides = setupGuides({ S, setWs, mapview, toast, ask, confirmSheet, nameSheet, closeLayerSheet, snapSheet });
mapview.setSnap(loadPref('snap', null));
const draw = setupDraw({ S, setWs, store, mapview, toast, ask, shapes: () => shapes, updateLayer, addDrawnField, closeLayerSheet, snapSheet });
const table = setupTable({ S, toast, ask, nameSheet, confirmSheet, shapes: () => shapes, mapview, updateLayer, setLayerStyle, moveShapes, edit: () => edit, blockOf: editBlockOf });
const edit = setupFeatureEdit({ S, store, toast, ask, confirmSheet, mapview, shapes: () => shapes, updateLayer, changeLayers, moveShapes, undo, blockOf: editBlockOf, tellBlock: tellEditBlock,
  table: () => table, openTable: (fieldId, n, start) => { closeLayerSheet(); openTable(fieldId, n, start); }, featureSheet: (hit) => featureSheet(hit), stopDrawing: () => draw.stop(),
  layerMenu: (fieldId) => (S().ws.fields[fieldId]?.trial ? trials.trialMenu(fieldId) : fieldMenu(fieldId)) });
const exporter = setupExport({ S, toast, farmsSheet: () => farmsSheet(), shapes: () => shapes, background: () => S().backgrounds.find((b) => b.id === S().ws.background) || null });   // open(null, {fields, name}) exports fields of several seasons as one set
const images = setupImages({ S, store, setWs, mapview, toast, ask, confirmSheet, supportedEpsg, closeLayerSheet, fmtInt, fmtBytes, sw, shiftImage: (id) => mapTools.shiftImage(id), unshiftImage: (id) => mapTools.unshiftImage(id) });
// which orthomosaic is under the pointer: its date, place and drone from the name, and the field there
{
  const here = h('div', { class: 'orthohere', id: 'ortho-here', hidden: true, role: 'status' });
  $('#map').parentElement.append(here);
  let last = 0, hideAt = null;
  const showHere = (coord, sticky) => {
    const r = S().images.length ? images.topAt(coord) : null;
    if (!r) { here.hidden = true; return; }
    const d = images.describe(r, coord);
    here.replaceChildren(...[h('b', {}, d.facts), d.field ? h('span', { class: 'muted' }, ` · ${d.field}`) : null].filter(Boolean));
    here.title = d.name; here.hidden = false;
    clearTimeout(hideAt);
    if (sticky) hideAt = setTimeout(() => { here.hidden = true; }, 4000);
  };
  mapview.map.on('pointermove', (e) => { if (e.dragging || e.originalEvent.pointerType !== 'mouse') return; const t = performance.now(); if (t - last < 80) return; last = t; showHere(e.coordinate); });
  mapview.map.getViewport().addEventListener('mouseleave', () => { here.hidden = true; });
  mapview.map.on('singleclick', (e) => { if (e.originalEvent.pointerType !== 'mouse') showHere(e.coordinate, true); });
}
const mapTools = setupTools({ S, store, mapview, toast, ask, closeLayerSheet, snapSheet, patchImage: (id, patch) => images.patch(id, patch), zoneShapes, outlineRing, keepArea, moreTools: () => [...notes.menuItems(), { head: tx('Paper') }, { key: 'print', label: tx('Print a map…'), sub: tx('A4 or A3 at a fixed scale such as 1:500, with scale bar, north arrow and legend; or save as PDF') }],
  runTool: (key) => (key === 'print' ? printer.open() : notes.run(key)) });
// the three measure buttons: a tap turns that tool on, a tap on the one that is on turns it off
for (const [id, key, fn] of [['btn-distance', 'distance', () => mapTools.measure(false)], ['btn-area', 'area', () => mapTools.measure(true)], ['btn-coords', 'coordinates', () => mapTools.coordinates()]]) {
  $(`#${id}`).addEventListener('click', () => { if ($(`#${id}`).getAttribute('aria-pressed') === 'true') mapTools.stop(); else fn(); });
}
$('#btn-plan').addEventListener('click', () => mapTools.planMenu());
$('#btn-undo').addEventListener('click', undo);
$('#btn-redo').addEventListener('click', redo);
$('#btn-timeline').addEventListener('click', timelineSheet);
const printer = setupPrint({ S, mapview, toast });
const notes = setupNotes({ S, setWs, mapview, toast, ask, confirmSheet, tools: mapTools, latestSeasonId: () => M.latestSeason(S().ws)?.id });
const shapeTools = setupShapeTools({ S, mapview, toast, ask, confirmSheet, tools: mapTools, shapes: () => shapes, updateLayer, toZone, fromZone });
images.bind($('#panel'));
const backup = setupBackup({ replaceFields, askPassword: passwordSheet, onSaved: () => markSaved(), onRole: () => { document.body.dataset.role = roleNow(); }, S, toast, confirmSheet, myName, askName: async () => { const n = await nameSheet(tx('Your name, for your own copy'), myName()); if (!n) return null; savePref('me', n.trim()); return n.trim(); }, ask, takeFields, shapes: () => shapes, images, fmtBytes, version: APP_VERSION, restoreWorkspace: applyWorkspace,
  prefs: () => { const sat = loadPref('satellite', null); return { theme: S().theme, size: S().size, motion: S().motion, ...(chosenLanguage() ? { lang: chosenLanguage(), langBy: myName() } : {}), ...(sat ? { satellite: withoutKeys(sat) } : {}) }; },
  applyPrefs: (p, shared = false) => {
    takeLanguage(p, shared);
    for (const k of ['theme', 'size', 'motion']) if (typeof p?.[k] === 'string') { store.set({ [k]: p[k] }); savePref(k, p[k]); }
    if (p?.satellite && !loadPref('satellite', null)) savePref('satellite', withoutKeys(p.satellite));
  } });
roleNow = () => backup.role();
onSharedChange = () => backup.changed();
{ let shownImages = null; store.subscribe(() => { const im = S().images; if (S().ready && shownImages && im !== shownImages && im.length !== shownImages.length) backup.changed(true); shownImages = im; }); }
const trials = setupTrials({ forNow, beforeStake: () => window.planner?.here?.stop(), protectedName, tellProtected, openTiles: async (id) => { const t = images.tiles.get(id); if (!t) throw new Error(tx('The picture is not open: choose its file in the list of images first.')); if (t.preview) throw new Error(tx('Only a light preview of this picture is on this device. Choose its full file in the list of images first.')); return t; }, exportPage: (groupId, start) => exporter.open(groupId, start),  S, store, setWs, shapes: () => shapes, mapview, toast, ask, confirmSheet, nameSheet, addFieldsToGroup, copyFieldsAsk, moveFieldAsk, pickCategory, closeLayerSheet, dbGet, dbPut, pickLine: (text, opts) => guides.pickLine(text, opts), pickPoint: (text, snap) => guides.pickPoint(text, snap) });
store.subscribe(render);
const inspector = setupInspector({ S, store, trials, openTable, styleSheet, fieldMenu, zoomToField, groupOf: (id) => M.groupOfField(S().ws, id), clearSelection,
  selectionText: (id) => { const s = edit.selection(); return s && s.fieldId === id ? tx`${FE.countText(s.rows.length, s.kind)} selected` : ''; }, selectionMenu: () => edit.menuSelected(), readOnly });
edit.onChange(inspector.paint);
store.subscribe(inspector.paint);
// what was just added is in sight: new orthomosaics switch the panel to Images, new layers to Layers
{ let seen = null; store.subscribe(() => { const s = S(); if (!s.ready) return; const now = { images: s.images.length, fields: Object.keys(s.ws.fields).length };
  if (seen && now.images > seen.images && s.panelTab !== 'images') store.set({ panelTab: 'images' });
  else if (seen && now.fields > seen.fields && s.panelTab !== 'layers') store.set({ panelTab: 'layers' });
  seen = now; }); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S().selField && !document.querySelector('#sheets .backdrop') && !document.querySelector('.modebar:not([hidden])') && !e.defaultPrevented) clearSelection(); });
// every menu and sheet: an icon tile beside each choice, the title in bold, the line under it quieter
new MutationObserver(() => decorateChoices(document.getElementById('sheets'))).observe(document.getElementById('sheets'), { childList: true, subtree: true });
render();
const help = setupHelp({ toast, addSample, closeLayerSheet, select: (id) => selectField(id), whatsNew: () => whatsNewSheet(RELEASES, tx('What is new, release by release')),
  sampleTrialId: () => Object.values(S().ws.fields).find((f) => f.trial && f.name === SAMPLE_TRIAL)?.id || null });
const here = setupHere({ mapview, toast, S, shapes: () => shapes, beforeStart: () => trials.stopStake() });
$('#btn-here').addEventListener('click', () => here.toggle());
const satPrefNow = () => withTeamKey(loadPref('satellite', EMPTY_SATELLITE), team.keys);
let satAreasPaint = null;      // redraws the list of kept areas while Settings shows it
const kept = setupSatKeep({ satPref: satPrefNow, fetchPasses, onChange: () => { if (document.getElementById('sat-areas')) satAreasPaint?.(); timebar?.refresh(); } });
const timebar = setupTimebar({ S, store, mapview, satPref: satPrefNow, fetchPasses, kept });
window.planner = { edit, kept, toast, setupSheet, farmBoundaryFrom, here, timebar, farmsSheet, undo, redo, timeline: () => timeline, timelineSheet, help, store, setWs, M, mapview, shapes: () => shapes, version: APP_VERSION, importLayerFiles, addImageFiles: (files) => images.addFiles([...files]), images, trials, guides, copyFields, exporter, importTractorFiles, applyNamesCsv, table, openTable, updateLayer, featureSheet, selectFeature, selectField, draw, backup, snapSheet, tools: mapTools, notes, printer, duplicatesSheet, straysSheet, straysOf };
start();

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* the app works without it */ });
}
