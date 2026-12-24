// Drawing areas, lines and points by hand, into a layer of their own or one that is there already.
import { $, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import * as M from '../model.js';
import * as A from '../attrs.js';
import * as D from '../drawing.js';
import { shapesText } from '../featedit.js';
import { transformer } from '../crs.js';
import { SNAP_NAMES } from '../snapping.js';

/** @param app {{S, setWs, store, mapview, toast, ask, shapes, updateLayer, addDrawnField, closeLayerSheet}} */
export function setupDraw(app) {
  const { S, setWs, store, mapview, toast, ask, updateLayer } = app;
  const bar = h('div', { class: 'modebar drawbar', id: 'drawbar', hidden: true, role: 'status' });
  document.body.append(bar);
  let kind = null;        // what is being drawn now
  let edit = null;        // {fieldId, n}: the layer the shapes go to without asking
  let hint = null;        // {groupId}: where a new layer should go
  let count = 0;          // points of the shape so far
  let asking = false;     // the sheet about a finished shape is open
  let caught = '';        // what the last point caught on

  const layerOf = () => (edit ? S().ws.fields[edit.fieldId]?.layers[edit.n] : null);
  const editName = () => { const f = edit && S().ws.fields[edit.fieldId]; return f ? (f.layers.length > 1 ? `${f.name}: ${f.layers[edit.n].name}` : f.name) : ''; };

  function showBar() {
    const k = D.kindOf(kind), where = edit ? `Adding to "${editName()}". ` : '';
    const text = kind === 'points' ? `${where}Tap where the point is.`
      : count === 0 ? `${where}Tap the first ${kind === 'plots' ? 'corner of the area' : 'point of the line'}. It catches on corners, ends, midpoints and lines.`
        : count < k.need ? `${count} point${count === 1 ? '' : 's'}. Tap the next ${kind === 'plots' ? 'corner' : 'point'}.`
          : `${count} points. Tap on, or ${kind === 'plots' ? 'tap the first corner' : 'tap the last point again'} to finish.`;
    bar.replaceChildren(...[h('span', { id: 'drawbar-text' }, count && SNAP_NAMES[caught] ? `Caught: ${SNAP_NAMES[caught]}. ${text}` : text),
      app.snapSheet ? h('button', { class: 'btn small', id: 'draw-snap', title: 'What the point catches on', onclick: () => app.snapSheet() }, 'Snap…') : null,
      count ? h('button', { class: 'btn small', id: 'draw-undo', onclick: () => mapview.shapeUndo() }, 'Undo') : null,
      kind !== 'points' && count >= k.need ? h('button', { class: 'btn small primary', id: 'draw-finish', onclick: () => mapview.shapeFinish() }, 'Finish') : null,
      h('button', { class: 'btn small', id: 'draw-done', onclick: () => stop() }, edit ? 'Done' : 'Cancel')].filter(Boolean));
    bar.hidden = false;
    $('#empty')?.setAttribute('hidden', '');
  }

  function begin() {
    count = 0; caught = '';
    mapview.startShape({ kind, onChange: (n, _s, k) => { count = n; caught = k || ''; showBar(); }, onDone: finished, onCancel: () => { if (!asking) stop(true, true); } });
    showBar();
  }

  /** Stop drawing. `tell` says so when a layer was being added to. */
  function stop(tell = false, fromMap = false) {
    const name = editName(), was = !bar.hidden;
    kind = null; edit = null; hint = null; count = 0; bar.hidden = true;
    if (!fromMap) mapview.stopMode();
    if (was && tell && name) toast(`Stopped adding to "${name}".`);
  }

  /** Start a new shape; the layer is asked for when it is finished. */
  async function start(k = null, where = null) {
    if (!k) k = await ask('Draw on the map', D.DRAW_KINDS.map((x) => ({ key: x.key, label: x.label, sub: x.sub })));
    if (!k) return;
    app.closeLayerSheet();
    stop();
    kind = k; hint = where;
    begin();
  }

  /** Add shapes to a layer that is there: its kind decides what is drawn. */
  async function editLayer(fieldId, n = null) {
    const f = S().ws.fields[fieldId];
    if (!f || f.trial) return;
    const able = f.layers.map((l, i) => ({ l, i })).filter((x) => D.DRAW_KINDS.some((k) => k.key === x.l.kind));
    if (!able.length) { toast('AB lines come from the tractor; shapes cannot be drawn into them.', 'warn'); return; }
    if (n === null && able.length > 1) { const key = await ask(`Add to which layer of "${f.name}"`, able.map((x) => ({ key: String(x.i), label: x.l.name, sub: D.kindOf(x.l.kind).label }))); if (!key) return; n = Number(key); }
    n ??= able[0].i;
    app.closeLayerSheet();
    stop();
    kind = f.layers[n].kind; edit = { fieldId, n };
    begin();
  }

  /** The shape is on the map: ask where it belongs and what it is called. */
  function finished(mapCoords) {
    const ws = S().ws, zone = ws.zone || mapview.getZone(), k = D.kindOf(kind), myKind = kind;
    const problem = D.shapeProblem(myKind, mapCoords);
    if (problem) { toast(problem, 'warn'); begin(); return; }
    asking = true; bar.style.display = 'none';
    mapview.setPicked([{ kind: myKind, coords: D.cleanCoords(myKind, mapCoords), epsg: zone }], false);
    const targets = D.drawTargets(ws, myKind), fixed = edit ? targets.find((t) => t.fieldId === edit.fieldId && t.n === edit.n) : null;
    let saved = false;
    const groups = [...ws.groups.filter((g) => g.permanent), ...ws.groups.filter((g) => !g.permanent)];
    const sel = S().selField && M.groupOfField(ws, S().selField);
    const layerSel = h('select', { class: 'textfield', id: 'dr-layer', 'aria-label': 'Layer' },
      h('option', { value: '+new' }, 'A new layer'), targets.map((t) => h('option', { value: t.key }, `${t.label} (${t.group})`)));
    const nameIn = h('input', { class: 'textfield', id: 'dr-name', type: 'text', maxlength: '60', placeholder: `Name of the new layer, such as ${myKind === 'plots' ? 'Buildings' : myKind === 'lines' ? 'Drains' : 'Sensors'}`, 'aria-label': 'Name of the new layer' });
    const groupSel = h('select', { class: 'textfield', id: 'dr-group', 'aria-label': 'Group of the new layer' },
      groups.map((g) => h('option', { value: g.id, selected: g.id === (hint?.groupId || sel?.id || groups[0]?.id) }, g.permanent ? `${g.name} (not tied to a season)` : g.name)),
      h('option', { value: '+group', selected: !groups.length }, 'A new group that is not tied to a season'));
    const labelIn = h('input', { class: 'textfield', id: 'dr-label', type: 'text', maxlength: '120', 'aria-label': 'Name of the shape' });
    const colsEl = h('div', { id: 'dr-cols' }), newEl = h('div', { id: 'dr-new' }, h('div', { class: 'drlab' }, 'Its name'), nameIn, h('div', { class: 'drlab' }, 'In the group'), groupSel);
    const target = () => (fixed || targets.find((t) => t.key === layerSel.value) || null);
    const sync = () => {
      const t = target();
      newEl.hidden = !!t;
      const cols = t ? A.columnsOf(t.columns, app.shapes()[t.fieldId]?.[t.n]?.features || []) : [];
      colsEl.replaceChildren(...cols.flatMap((c) => [h('div', { class: 'drlab' }, c), h('input', { class: 'textfield dr-col', type: 'text', 'data-col': c, maxlength: '250', 'aria-label': c })]));
      labelIn.placeholder = D.nextLabel(myKind, t ? app.shapes()[t.fieldId]?.[t.n]?.features : []);
    };
    layerSel.onchange = sync;
    const save = async () => {
      const t = target(), attrs = {};
      for (const el of colsEl.querySelectorAll('.dr-col')) attrs[el.dataset.col] = el.value;
      const label = labelIn.value.trim() || labelIn.placeholder;
      if (t) {
        const tf = transformer(zone, t.epsg);
        if (!tf) { toast('This layer has a coordinate system the map cannot convert to.', 'bad'); return; }
        const feat = D.newFeature(myKind, mapCoords.map((p) => tf(p.slice())), label, attrs);
        updateLayer(t.fieldId, t.n, { features: [...(app.shapes()[t.fieldId]?.[t.n]?.features || []), feat] }, `Drew ${shapesText([feat], [0], myKind)} in "${S().ws.fields[t.fieldId].name}"`);
        edit = { fieldId: t.fieldId, n: t.n };
      } else {
        const name = nameIn.value.trim();
        if (!name) { nameIn.focus(); toast('Give the new layer a name.', 'warn'); return; }
        let groupId = groupSel.value;
        if (groupId === '+group') { const id = M.newId('g'); setWs(M.addGroup(S().ws, 'Own layers', id, true)); groupId = id; }
        const id = await app.addDrawnField(groupId, name, myKind, zone, D.newFeature(myKind, mapCoords, label, attrs));
        if (!id) return;
        edit = { fieldId: id, n: 0 };
        store.set({ expanded: new Set([...S().expanded, groupId]), selField: id });
      }
      saved = true;
      sheet.close();
    };
    for (const el of [nameIn, labelIn]) el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
    const sheet = openSheet({ title: fixed ? `New ${k.noun} in "${fixed.label}"` : `Keep this ${k.noun}`, onClose: () => {
      asking = false; bar.style.display = '';
      mapview.setPicked(null);
      if (!saved && !edit) { stop(); return; }
      if (kind !== myKind) return;           // drawing was stopped or changed meanwhile
      if (saved) toast(`Kept in "${editName()}". Tap the map for the next ${k.noun}, or press Done.`);
      begin();
    }, body: h('div', { class: 'drform' },
      h('p', { class: 'muted', id: 'dr-measure' }, D.measureText(myKind, mapCoords) || 'One point'),
      fixed ? null : h('div', { class: 'drlab' }, 'Layer'), fixed ? null : layerSel, fixed ? null : newEl,
      h('div', { class: 'drlab' }, `Name of the ${k.noun}`), labelIn, colsEl),
    foot: [h('button', { class: 'btn', id: 'dr-drop', onclick: () => sheet.close() }, 'Throw away'), h('button', { class: 'btn primary', id: 'dr-save', onclick: save }, 'Keep')] });
    sync();
    (fixed || targets.length ? labelIn : nameIn).focus();
  }

  // Escape takes the last point away, then ends the drawing
  document.addEventListener('keydown', (e) => {
    if (bar.hidden || asking || document.body.classList.contains('bars-away')) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (count) mapview.shapeUndo(); else stop(true); }
    else if (e.key === 'Enter' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName || '')) mapview.shapeFinish();
  }, true);
  // the layer being added to can vanish: removed, or another workspace opened
  store.subscribe(() => { if (edit && !bar.hidden && !asking && !layerOf()) stop(); });

  /** Something else was started: adding to a layer ends when that is other work, not when it is looking around. */
  function noteAction(act) { if (!bar.hidden && !asking && !D.keepsEditing(act)) stop(true); }

  return { start, editLayer, stop, noteAction, busy: () => !bar.hidden, editing: () => (edit ? { ...edit } : null) };
}
