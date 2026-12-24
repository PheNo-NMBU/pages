// The selected shapes of one layer, and changing them. One layer at a time can be changed, and only after
// the user allowed it; it is locked again on Done, when another layer is opened for changes, or when the
// user turns to other work. Looking and copying never need it. The rules are in ../featedit.js.

import { tx, logged } from '../../mgis2x/i18n.js';
import { h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { epsgInfo } from '../../mgis2x/utm.js';
import { transformer } from '../crs.js';
import * as F from '../featedit.js';
import * as D from '../drawing.js';

/**
 * @param app {{S, store, toast, ask, confirmSheet, mapview, shapes, updateLayer, changeLayers, moveShapes, blockOf, tellBlock,
 *   table, openTable, featureSheet, layerMenu, stopDrawing, askAt}}
 */
export function setupFeatureEdit(app) {
  const { S, toast, confirmSheet, mapview } = app;
  let sel = null;          // {fieldId, n, rows: Set<number>}: the selected shapes, always of one layer
  let editing = null;      // {fieldId, n}: the one layer open for changes
  let many = false;        // "Select many": a tap adds to the selection (for a finger or a pen, which have no Ctrl)
  let tableAt = null;      // {fieldId, n}: the layer whose table is open
  let watch = null;        // the open table draws itself again when the selection changes from outside it
  const listeners = [];    // told when the selection or the lock changes (the bar of the selected layer)
  const bar = h('div', { class: 'modebar drawbar editbar', id: 'editbar', hidden: true, role: 'status' });
  document.body.append(bar);

  const same = (a, fieldId, n) => !!a && a.fieldId === fieldId && a.n === n;
  const fieldOf = (ref) => (ref ? S().ws.fields[ref.fieldId] : null);
  const layerOf = (ref) => fieldOf(ref)?.layers[ref.n] || null;
  const featsOf = (ref) => app.shapes()[ref.fieldId]?.[ref.n]?.features || [];
  const nameOf = (ref) => { const f = fieldOf(ref), l = layerOf(ref); return f && l ? (f.layers.length > 1 ? (l.name.startsWith(f.name) ? l.name : `${f.name}: ${l.name}`) : f.name) : ''; };
  const zoneOf = (ref) => S().ws.zone || fieldOf(ref)?.epsg;
  const metric = (ref) => epsgInfo(zoneOf(ref))?.kind !== 'lonlat';

  /** The selection now: {fieldId, layer, n, rows (ascending), kind}, or null when nothing is selected. */
  function selection() {
    if (!sel || !sel.rows.size || !layerOf(sel)) return null;
    const feats = featsOf(sel), rows = [...sel.rows].filter((i) => feats[i]).sort((a, b) => a - b);
    return rows.length ? { fieldId: sel.fieldId, layer: sel.n, n: sel.n, rows, kind: layerOf(sel).kind } : null;
  }
  const has = (hit) => same(sel, hit.fieldId, hit.layer) && sel.rows.has(hit.index);

  /** The set of selected rows of a layer. Asking for another layer's starts an empty selection there. */
  function rowsOf(fieldId, n) {
    if (same(sel, fieldId, n)) return sel.rows;
    if (tableAt && !same(tableAt, fieldId, n)) return new Set();      // the open table keeps the selection in its own layer
    sel = { fieldId, n, rows: new Set() };
    return sel.rows;
  }

  /** Only shapes of this layer can be tapped on the map: the layer whose table is open, else the one open for changes. */
  const scope = () => tableAt || editing;
  /** A shape of another layer was tapped: say which layer answers now, and how to get out (not at every tap). */
  let scopeTold = 0;
  function tellScope() {
    const s = scope();
    if (!s || !layerOf(s) || Date.now() - scopeTold < 4000) return;
    scopeTold = Date.now();
    toast(editing ? tx`Only "${nameOf(editing)}" is open for changes: shapes of other layers do not answer. Press Done to pick them again.` : tx`While this table is open, only shapes of "${nameOf(s)}" can be picked. Close the table to pick others.`);
  }
  function refreshScope() { const s = scope(); mapview.setScope(s ? { fieldId: s.fieldId, n: s.n } : null); }

  function pickedList() {
    const s = selection();
    if (!s) return null;
    const f = S().ws.fields[s.fieldId], feats = featsOf(sel);
    return s.rows.slice(0, 3000).filter((i) => !feats[i].removed && feats[i].coords?.length).map((i) => ({ kind: s.kind, coords: feats[i].coords, epsg: f.epsg }));
  }

  /** The selection or the layer open for changes is different now: mark it on the map, and draw the bar. */
  function touched() {
    const s = selection();
    mapview.setMovable(!!editing && !!s && same(editing, s.fieldId, s.n));
    document.body.toggleAttribute('data-editing', !!editing);
    drawBar();
    for (const fn of listeners) fn();
  }
  function changed(show = false) {
    if (watch && tableAt && same(sel, tableAt.fieldId, tableAt.n)) watch(show);      // the table marks its ticked rows itself
    else mapview.setPicked(pickedList(), show);
    touched();
  }

  // ---- selecting -------------------------------------------------------------------------------

  /** A tap on a shape on the map (no table open). */
  function tap(hit, multi = false) {
    const add = multi || many;
    const next = F.tapRows(same(sel, hit.fieldId, hit.layer) ? sel.rows : [], hit.index, add);
    const rows = rowsOf(hit.fieldId, hit.layer);
    rows.clear(); for (const i of next) rows.add(i);
    changed();
  }
  /** Select these rows of a layer (replacing what was selected), or add them. */
  function setRows(fieldId, n, list, add = false) {
    const rows = rowsOf(fieldId, n);
    if (!add) rows.clear();
    for (const i of list) rows.add(i);
    changed();
  }
  /** Nothing is selected any more. */
  function clear(paint = true) {
    if (sel) sel.rows.clear();
    if (!tableAt) sel = null;
    if (paint) changed(); else touched();
  }

  // ---- the lock --------------------------------------------------------------------------------

  /**
   * Make sure this layer is open for changes; asks the user when it is not.
   * @param o {{what?: string, yes?: string}} what the user asked for ("delete 3 lines"), and the word on the button
   * @returns {Promise<false|'on'|'fresh'>} false: not allowed; 'on': it was open already; 'fresh': the user just allowed it
   */
  async function need(fieldId, n, o = {}) {
    if (same(editing, fieldId, n)) return 'on';
    const ref = { fieldId, n };
    if (!layerOf(ref)) return false;
    if (app.blockOf(fieldId)) { app.tellBlock(fieldId); return false; }
    const f = fieldOf(ref), other = editing && layerOf(editing) ? tx` "${nameOf(editing)}" is locked again.` : '';
    const ok = await confirmSheet(tx`Allow changes to "${nameOf(ref)}"?`,
      tx`${o.what ? tx`You asked to ${o.what}. ` : ''}Only this layer can be changed then, until you press Done or turn to other work; after that it is locked again.${other}${f.source && f.source !== D.DRAWN_SOURCE ? tx(' The file it came from is not touched.') : ''} Undo (Ctrl+Z) takes a change back.`,
      o.yes || tx('Allow changes'));
    if (!ok || !layerOf(ref)) return false;
    if (app.blockOf(fieldId)) { app.tellBlock(fieldId); return false; }
    start(fieldId, n);
    return 'fresh';
  }
  function start(fieldId, n) {
    app.stopDrawing();
    editing = { fieldId, n };
    many = false;
    if (tableAt && !same(tableAt, fieldId, n)) app.table().close();
    if (sel && !same(sel, fieldId, n)) sel = null;       // what was selected in another layer is let go; this layer's selection stays
    refreshScope();
    changed();
  }
  /** Lock the layer again. `tell`: say so (the user did not press Done). Rows ticked in an open table stay ticked; on the map alone nothing stays selected. */
  function stop(tell = false) {
    if (!editing) return;
    const name = layerOf(editing) ? nameOf(editing) : '';
    // only the locked layer's own selection goes: a table that opens for another layer has started its own already
    if (!tableAt && same(sel, editing.fieldId, editing.n)) sel = null;
    editing = null; many = false;
    mapview.cancelShapeDrag?.();
    refreshScope();
    changed();
    if (tell && name) toast(tx`"${name}" is locked again.`);
  }
  /** The user started something else: other work locks the layer; looking around does not. */
  function noteAction(act) { if (editing && !D.keepsEditing(act)) stop(true); }
  /** A layer was picked in the list, or a table was opened: another layer than the one open for changes locks it. */
  function noteLayer(fieldId, n = null) { if (editing && (editing.fieldId !== fieldId || (n !== null && editing.n !== n))) stop(true); }

  /** The table of a layer opened (ref) or closed (null). `onChange(show)`: called when the selection changes from outside the table. */
  function tableChanged(ref, onChange = null) {
    if (ref) noteLayer(ref.fieldId, ref.n);
    const was = tableAt;
    tableAt = ref; watch = ref ? onChange : null;
    refreshScope();
    // a closed table takes its ticks along, unless its layer is open for changes: then they stay selected on the map
    if (!ref) { if (was && sel && !same(editing, was.fieldId, was.n)) sel = null; changed(); }
  }

  // ---- changing --------------------------------------------------------------------------------

  const what = (s) => F.countText(s.rows.length, s.kind);

  async function remove() {
    let s = selection();
    if (!s) return false;
    if (S().ws.fields[s.fieldId].trial) { toast(tx('A trial\'s plots are taken out under "Labels and kinds of plot" in its menu.'), 'warn'); return false; }
    const ref = { fieldId: s.fieldId, n: s.n }, name = nameOf(ref);
    const ok = await need(s.fieldId, s.n, { what: tx`delete ${what(s)}`, yes: tx('Allow and delete') });
    if (!ok) return false;
    if (ok === 'on' && !(await confirmSheet(tx`Delete ${what(s)}?`, tx`${s.rows.length === 1 ? 'It leaves' : 'They leave'} "${name}" in this app. Undo (Ctrl+Z) brings ${s.rows.length === 1 ? 'it' : 'them'} back.`, tx('Delete')))) return false;
    s = selection();
    if (!s || !same(editing, s.fieldId, s.n)) return false;
    const gone = new Set(s.rows), text = what(s);
    // the field outline follows in the same step, so one Undo takes all of it back
    if (!app.changeLayers([{ fieldId: s.fieldId, n: s.n, features: featsOf(ref).filter((_, i) => !gone.has(i)) }], logged`Deleted ${F.shapesText(featsOf(ref), s.rows, s.kind)} from "${fieldOf(ref).name}"`, (ws) => ({ ...ws, outline: F.outlineAfterRemove(ws.outline, s.fieldId, s.n, gone) }))) return false;
    sel.rows.clear();
    changed();
    toast(tx`Deleted ${text} from "${name}". Undo brings ${gone.size === 1 ? 'it' : 'them'} back.`);
    return true;
  }

  /** Move the selected shapes to another layer, or copy them there. Copying leaves this layer as it is, so it asks nothing. */
  async function toLayer(copy) {
    let s = selection();
    if (!s) return false;
    if (!copy && !(await need(s.fieldId, s.n, { what: tx`move ${what(s)} to another layer`, yes: tx('Allow and choose the layer') }))) return false;
    s = selection();
    if (!s) return false;
    if (!(await app.moveShapes(s.fieldId, s.n, s.rows, copy))) return false;
    if (sel) sel.rows.clear();       // done with them: the next action starts from a new selection
    changed();
    return true;
  }

  /** Move the selected shapes by (dx, dy) in the map's units. The layer must be open for changes. */
  function shift(dx, dy) {
    const s = selection();
    if (!s || !same(editing, s.fieldId, s.n)) { changed(); return false; }
    const ref = { fieldId: s.fieldId, n: s.n }, f = fieldOf(ref), zone = zoneOf(ref);
    const toMap = transformer(f.epsg, zone), fromMap = transformer(zone, f.epsg);
    if (!toMap || !fromMap) { toast(tx('This layer has a coordinate system the map cannot convert to.'), 'bad'); changed(); return false; }
    const features = F.shiftFeatures(featsOf(ref), s.rows, toMap, fromMap, dx, dy);
    const far = F.moveText(dx, dy, metric(ref));
    if (features === featsOf(ref) || !app.updateLayer(s.fieldId, s.n, { features }, logged`Moved ${F.shapesText(featsOf(ref), s.rows, s.kind)} of "${f.name}"${far ? logged` by ${far}` : ''}`)) { changed(); return false; }
    changed();
    const t = toast(tx`Moved ${what(s)}${far ? ` ${far}` : ''}.`);
    t.querySelector('span')?.after(h('button', { class: 'btn small', id: 'edit-undo-move', onclick: () => { t.remove(); app.undo(); } }, tx('Undo')));
    return true;
  }

  async function moveBySheet() {
    const s = selection();
    if (!s) return;
    if (!metric({ fieldId: s.fieldId, n: s.n })) { toast(tx('The map is in degrees: choose a zone in metres under Settings first, or drag the shapes.'), 'warn'); return; }
    if (!(await need(s.fieldId, s.n, { what: tx`move ${what(s)}` }))) return;
    const num = (el) => Number(String(el.value || '0').replace(',', '.'));
    const east = h('input', { class: 'textfield', id: 'mv-east', type: 'text', inputmode: 'decimal', value: '0', 'aria-label': tx('Metres east') });
    const north = h('input', { class: 'textfield', id: 'mv-north', type: 'text', inputmode: 'decimal', value: '0', 'aria-label': tx('Metres north') });
    const go = () => {
      const dx = num(east), dy = num(north);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) { toast(tx('Give the distances as numbers, in metres.'), 'warn'); return; }
      if (!dx && !dy) { sheet.close(); return; }
      sheet.close();
      shift(dx, dy);
    };
    for (const el of [east, north]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    const sheet = openSheet({ title: tx`Move ${what(selection() || s)}`, body: h('div', { class: 'drform' },
      h('p', { class: 'muted' }, tx('How far to move, in metres. A minus sign goes west or south.')),
      h('div', { class: 'drlab' }, tx('East')), east, h('div', { class: 'drlab' }, tx('North')), north),
    foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'mv-go', onclick: go }, tx('Move'))] });
    east.focus(); east.select();
  }

  /** Open a layer for changes from its menu or the table, or lock it again. */
  async function toggle(fieldId, n) {
    if (same(editing, fieldId, n)) { stop(); return false; }
    return !!(await need(fieldId, n));
  }

  // ---- the menu of the selected shapes (a right click on the map) -------------------------------

  async function menu(hit) {
    if (!has(hit)) { const rows = rowsOf(hit.fieldId, hit.layer); rows.clear(); rows.add(hit.index); changed(); }
    const s = selection();
    if (!s) return;
    const ref = { fieldId: s.fieldId, n: s.n }, f = fieldOf(ref);
    const key = await app.ask(tx`${what(s)} of "${nameOf(ref)}"`, F.menuOptions({ count: s.rows.length, kind: s.kind, layerName: f.name, block: app.blockOf(s.fieldId), editing: same(editing, s.fieldId, s.n) }));
    if (!key) return;
    if (key === 'details') app.featureSheet({ fieldId: s.fieldId, layer: s.n, index: s.rows[0] });
    else if (key === 'zoom') mapview.setPicked(pickedList(), true);
    else if (key === 'table') app.openTable(s.fieldId, s.n, { row: s.rows[0] });
    else if (key === 'copy') toLayer(true);
    else if (key === 'drag') { if (await need(s.fieldId, s.n, { what: tx`move ${what(s)}` })) toast(tx`Drag ${s.rows.length === 1 ? tx('the marked shape') : tx('one of the marked shapes')} to its new place. Press Done when you are finished.`); }
    else if (key === 'moveby') moveBySheet();
    else if (key === 'move') toLayer(false);
    else if (key === 'delete') remove();
    else if (key === 'clear') clear();
    else if (key === 'layer') app.layerMenu(s.fieldId);
  }

  // ---- the bar while a layer is open for changes ------------------------------------------------

  function drawBar() {
    if (!editing || !layerOf(editing)) { bar.hidden = true; return; }
    const s = selection(), mine = s && same(editing, s.fieldId, s.n) ? s : null;
    const text = mine ? tx`Changing "${nameOf(editing)}": ${what(mine)} selected. Drag ${mine.rows.length === 1 ? 'it' : tx('one of them')} to move.`
      : tx`Changing "${nameOf(editing)}". Tap a shape of it to select it${tableAt ? tx(', or tick rows in the table') : ''}; Shift and drag selects all in a box.`;
    const btn = (id, label, fn, cls = '') => h('button', { class: `btn small${cls}`, id, onclick: fn }, label);
    // with the layer's table open, the table has the buttons: the bar only says what is open, and closes it
    if (tableAt && same(tableAt, editing.fieldId, editing.n)) {
      bar.replaceChildren(h('span', { id: 'editbar-text' }, mine ? tx`Changing "${nameOf(editing)}": ${what(mine)} selected. Drag ${mine.rows.length === 1 ? 'it' : tx('one of them')} to move, or use the table's buttons.` : tx`Changing "${nameOf(editing)}". Tick rows in the table or tap its shapes on the map.`), btn('edit-done', tx('Done'), () => stop(), ' primary'));
      bar.hidden = false;
      return;
    }
    bar.replaceChildren(...[h('span', { id: 'editbar-text' }, text),
      h('button', { class: 'chip', id: 'edit-many', 'aria-pressed': String(many), title: tx('A tap on a shape adds it to the selection, or takes it out (Ctrl or Shift with a click does it too)'), onclick: () => { many = !many; drawBar(); } }, tx('Select many')),
      mine ? btn('edit-moveby', tx('Move by…'), moveBySheet) : null,
      mine ? btn('edit-move', tx('To a layer…'), () => toLayer(false)) : null,
      mine ? btn('edit-copy', tx('Copy to a layer…'), () => toLayer(true)) : null,
      mine ? btn('edit-delete', tx('Delete…'), remove) : null,
      btn('edit-done', tx('Done'), () => stop(), ' primary')].filter(Boolean));
    bar.hidden = false;
  }

  // Escape ends the changing (after the selection is let go)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !editing || bar.hidden || e.defaultPrevented) return;
    if (document.querySelector('.sheet:not(.dock), #ctx-menu') || e.target.closest?.('input, textarea, select')) return;
    e.preventDefault();
    if (selection()) clear(); else stop();
  });
  // work in the top bar (a new trial, export, settings, the folder) is other work; undo and redo are not in it
  document.addEventListener('pointerdown', (e) => {
    if (editing && e.target instanceof Element && e.target.closest('header.top')) stop(true);
  }, true);
  // the layer can vanish or become read only: another workspace, a view of the master, a lock
  app.store.subscribe(() => {
    if (editing && (!layerOf(editing) || app.blockOf(editing.fieldId))) stop(!!layerOf(editing));
    if (sel && !layerOf(sel)) { sel = null; touched(); }
  });

  return {
    selection, has, rowsOf, tellScope, tap, setRows, clear, touched, changed, need, toggle, stop, noteAction, noteLayer, tableChanged, remove, toLayer, shift, moveBySheet, menu,
    /** The menu of the selected shapes, without a place on the map (from the bar of the selected layer). */
    menuSelected() { const s = selection(); if (s) menu({ fieldId: s.fieldId, layer: s.n, index: s.rows[0] }); },
    onChange(fn) { listeners.push(fn); },
    editing: () => (editing ? { ...editing } : null), isEditing: (fieldId, n) => same(editing, fieldId, n), many: () => many, scope,
    /** After undo or redo the rows may be other shapes: nothing stays selected; the layer stays open for changes. */
    forget() { if (sel) sel.rows.clear(); changed(); },
  };
}
