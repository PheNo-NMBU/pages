// The table of a layer: every shape a row, the label and every column a cell that can be typed in.
// A click on a row's number marks the shape on the map and brings it into view. The ticked rows are the
// selected shapes on the map, and back: while the table is open only this layer's shapes can be tapped there.
// What changes the layer (typing, columns, moving, deleting) first asks to open it for changes (ui/featedit.js);
// in a read-only view none of that is offered.

import { tx, logged } from '../../mgis2x/i18n.js';
import { dock } from './dock.js';
import { h } from '../../mgis2x/ui/dom.js';
import { chooseFrom, openSheet } from '../../mgis2x/ui/sheet.js';
import * as A from '../attrs.js';
import * as R from '../rules.js';
import { shapesText } from '../featedit.js';
import * as U from '../measure.js';
import { epsgInfo } from '../../mgis2x/utm.js';
import { transformer } from '../crs.js';

const PAGE = 200;
const lastRules = new Map();      // layer -> the rule used last, so it can be changed and used again

/**
 * @param app {S, toast, ask, nameSheet, confirmSheet, shapes, mapview, updateLayer, setLayerStyle, moveShapes, edit, blockOf}
 */
export function setupTable(app) {
  const { S, toast, ask, nameSheet, confirmSheet, mapview } = app;

  /** @param {string} fieldId @param {number} n which layer of the field @param {{row?: number}} start a row to mark at once */
  let current = null;        // one layer table at a time: a new one takes the place of the open one
  function open(fieldId, n = 0, start = {}) {
    const field0 = S().ws.fields[fieldId];
    if (!field0 || !field0.layers[n]) return null;
    if (current && document.contains(current.el)) current.close();
    const trial = !!field0.trial;
    let filter = '', shown = PAGE, marked = start.row ?? null;
    const fe = app.edit();
    const ticked = fe.rowsOf(fieldId, n);       // the selection of this layer: shapes selected on the map come ticked
    const viewOnly = () => app.blockOf(fieldId) === 'view';
    /** What changes the layer needs it open for changes: asks when it is not, and keeps the ticks. */
    const allow = async (what) => !!(await fe.need(fieldId, n, { what }));
    const now = () => { const f = S().ws.fields[fieldId], l = f?.layers[n], feats = app.shapes()[fieldId]?.[n]?.features || []; return { f, l, feats, cols: l ? A.columnsOf(l.columns, feats) : [] }; };
    const wrap = h('div', { class: 'tablewrap at-wrap', id: 'at-wrap', 'data-own-touch': true }), count = h('span', { class: 'muted grow', id: 'at-count' });
    const search = h('input', { class: 'textfield', type: 'search', id: 'at-filter', placeholder: tx('Find in the table'), autocomplete: 'off', 'aria-label': tx('Find in the table'), oninput: (e) => { filter = e.target.value; shown = PAGE; draw(); } });
    const addBtn = h('button', { class: 'btn small', id: 'at-add', onclick: addColumn }, tx('New column'));
    const editBtn = h('button', { class: 'chip', id: 'at-edit', 'aria-pressed': 'false', title: tx('Open this layer for changes: move, delete and type. One layer at a time; it is locked again when you turn to other work'), onclick: async () => { await fe.toggle(fieldId, n); draw(); } }, tx('Change this layer'));
    const moveBtn = h('button', { class: 'btn small', id: 'at-move', hidden: true, onclick: () => moveTicked(false) }, tx('Move to a layer…'));
    const delBtn = h('button', { class: 'btn small', id: 'at-delete', hidden: true, onclick: async () => { if (await fe.remove()) { marked = null; draw(); } } }, tx('Delete…'));
    const copyBtn = h('button', { class: 'btn small', id: 'at-copy', hidden: true, onclick: () => moveTicked(true) }, tx('Copy to a layer…'));
    const fillBtn = h('button', { class: 'btn small', id: 'at-fill', hidden: true, onclick: fillTicked }, tx('Set a value…'));
    const ruleBtn = h('button', { class: 'btn small', id: 'at-rule', title: tx('Tick the rows that meet a rule, such as yield more than 4.5'), onclick: ruleSheet }, tx('Select by rule…'));
    const showBtn = h('button', { class: 'btn small', id: 'at-show', hidden: true, onclick: () => markTicked(true) }, tx('Zoom to the ticked'));
    // on a touch screen there is no Ctrl: this makes a tap on the map tick its row instead of marking it alone
    let tapTicks = false;
    const tapBtn = h('button', { class: 'chip', id: 'at-taptick', 'aria-pressed': 'false', title: tx('A tap on a shape on the map ticks or unticks its row (Ctrl or Shift click does it too)'), onclick: () => { tapTicks = !tapTicks; tapBtn.setAttribute('aria-pressed', String(tapTicks)); } }, tx('Map taps tick rows'));
    const info = h('div', { class: 'at-info', id: 'at-info', hidden: true });
    const sheet = openSheet({ title: `${field0.name}: ${field0.layers[n].name}`, body: h('div', { class: 'at' },
      h('div', { class: 'at-bar' }, search, ruleBtn, trial ? null : editBtn, trial ? null : addBtn, tapBtn, showBtn, fillBtn, moveBtn, copyBtn, delBtn, count), info,
      trial ? h('p', { class: 'muted' }, tx('A trial\'s table is worked out from its design. Labels and plot data are changed under "Labels and kinds of plot" and "Change the design" in the trial\'s menu.')) : null,
      wrap), onClose: () => { if (current === sheet) current = null; fe.tableChanged(null); } });
    current = sheet;
    // docked along the bottom, so the map above stays in view and can be used while the table is open;
    // turning to the side bar or the buttons around the map closes it
    dock(sheet, { leaveOnWork: true });

    /** Where the marked shape lies and how big it is, to read and copy. */
    function drawInfo() {
      const { f, l, feats } = now(), ft = feats[marked];
      if (marked === null || !ft?.coords?.length) { info.hidden = true; return; }
      const zone = S().ws.zone, toZone = zone && zone !== f.epsg ? transformer(f.epsg, zone) : null, metric = epsgInfo(zone || f.epsg)?.kind !== 'lonlat';
      const pts = ft.coords.map((p) => (toZone ? toZone(p.slice()) : p.slice()));
      const c = pts.length === 1 ? pts[0] : [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
      const toLL = transformer(zone || f.epsg, 4326), ll = toLL ? toLL(c.slice()) : null;
      const m = pts.length > 1 && metric ? U.measure(pts, l.kind === 'plots') : null;
      const size = m ? (l.kind === 'plots' ? tx`${U.areaText(m.area)}, ${U.lengthText(m.around)} around` : tx`${U.lengthText(m.length)} long`) : '';
      const lines = [`${pts.length === 1 ? tx('At') : tx('Middle')}: ${ll ? `${U.degreesText(ll[1], ll[0])} · ` : ''}${metric ? U.metresText(c[0], c[1]) : ''}`, size, pts.length > 1 ? `${pts.length} ${l.kind === 'plots' ? 'corners' : 'points'}` : ''].filter(Boolean);
      const text = tx`Row ${marked + 1} (${A.cellText(ft, A.LABEL) || tx('no label')})\n${lines.join('\n')}`;
      const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast(tx('Copied.')); } catch { toast(tx('This browser did not allow copying.'), 'warn'); } };
      info.replaceChildren(h('b', {}, tx`Row ${marked + 1}`), h('span', { class: 'grow' }, lines.join(' · ')),
        h('button', { class: 'btn small', id: 'at-info-copy', onclick: () => copy(text) }, tx('Copy')),
        pts.length > 1 ? h('button', { class: 'btn small', id: 'at-info-points', onclick: () => copy(pts.map((p) => (metric ? U.metresText(p[0], p[1]) : `${p[1]}, ${p[0]}`)).join('\n')) }, tx('Copy the points')) : null);
      info.hidden = false;
    }
    const mark = (i, show = true) => {
      const { f, l, feats } = now();
      marked = i;
      drawInfo();
      if (feats[i]) mapview.setPicked([{ kind: l.kind, coords: feats[i].coords, epsg: f.epsg }], show, [0, 0, Math.max(0, sheet.el.offsetHeight - (window.innerHeight - (document.querySelector('#map')?.getBoundingClientRect().bottom ?? window.innerHeight))), 0]);
      // with rows ticked, what is marked on the map stays the ticked rows (they are the selection): the row gone to flashes
      if (ticked.size && feats[i]) { markTicked(false); if (show && !ticked.has(i)) mapview.flash([{ kind: l.kind, coords: feats[i].coords, epsg: f.epsg }]); }
      fe.touched();
      for (const tr of wrap.querySelectorAll('tr[data-row]')) tr.classList.toggle('marked', Number(tr.dataset.row) === i);
    };
    const colText = (col) => (col === A.LABEL ? logged('the label') : col), inHere = () => logged` in "${now().f.name}"`;
    const setText = (feats, rows, col) => logged`Set ${colText(col)} of ${shapesText(feats, rows, now().l.kind)}${inHere()}`;
    const save = (features, columns, what) => { const { l } = now(); return app.updateLayer(fieldId, n, { features, columns: columns || l.columns }, what); };

    async function edit(td, i, col) {
      if (trial || viewOnly() || td.querySelector('input')) return;
      if (!(await allow(tx('change a value')))) return;
      // the table was drawn again when the layer opened: the same cell is found again, so one click is enough
      if (!td.isConnected) td = [...wrap.querySelectorAll(`tr[data-row="${i}"] td[data-col]`)].find((x) => x.dataset.col === col);
      if (!td || td.querySelector('input')) return;
      const { feats, cols } = now(), old = A.cellText(feats[i], col);
      const input = h('input', { class: 'at-input', type: 'text', value: old, 'aria-label': tx`${col}, row ${i + 1}` });
      let done = false;
      const end = (keep) => {
        if (done) return; done = true;
        const v = input.value;
        if (keep && v !== old) { save(A.setCells(now().feats, [i], col, v), cols, setText(now().feats, [i], col)); draw(); } else td.textContent = old;
      };
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } e.stopPropagation(); };
      input.onblur = () => end(true);
      td.replaceChildren(input);
      input.focus(); input.select();
    }

    async function addColumn() {
      if (!(await allow(tx('add a column')))) return;
      const name = await nameSheet(tx('Name of the new column'), '', tx('Add'));
      if (!name) return;
      const { feats, cols } = now();
      try { save(feats, A.addColumn(cols, name), logged`Added the column ${name.trim()}${inHere()}`); draw(); wrap.scrollLeft = wrap.scrollWidth; } catch (e) { toast(e.message, 'bad'); }
    }

    async function columnMenu(col) {
      const { f, feats, cols } = now(), st = f.style || {};
      const opts = [];
      const change = !trial && !viewOnly();
      if (col !== A.LABEL && change) opts.push({ key: 'rename', label: tx('Rename…') }, { key: 'fill', label: tx('Set one value in every row shown…') });
      if (!viewOnly()) opts.push({ key: 'label', label: st.label === src(col) ? tx('Stop showing it on the map') : tx('Show it on the map as the text of each shape') });
      if (col !== A.LABEL && !viewOnly()) opts.push({ key: 'colour', label: st.colorBy === `attr:${col}` ? tx('Stop colouring by it') : tx('Colour this layer by it'), sub: tx('One colour per value; many numbers in five steps') });
      if (col !== A.LABEL && !trial) opts.push({ key: 'values', label: tx('Its values…'), sub: tx('How many rows have each') });
      if (col !== A.LABEL && change) opts.push({ key: 'remove', label: tx('Remove the column…'), danger: true });
      if (!opts.length) return;
      const key = await ask(col === A.LABEL ? tx('Label') : tx`Column ${col}`, opts);
      if (['rename', 'fill', 'remove'].includes(key) && !(await allow(key === 'rename' ? tx('rename a column') : key === 'fill' ? tx('set a value in many rows') : tx('remove a column')))) return;
      if (key === 'rename') {
        const to = await nameSheet(tx`Rename column ${col}`, col);
        if (!to) return;
        try { const r = A.renameColumn(cols, feats, col, to); save(r.features, r.columns, logged`Renamed the column ${col} to ${to.trim()}${inHere()}`); if (st.colorBy === `attr:${col}` || st.label === `attr:${col}`) app.setLayerStyle(fieldId, { ...(st.colorBy === `attr:${col}` ? { colorBy: `attr:${to.trim()}` } : {}), ...(st.label === `attr:${col}` ? { label: `attr:${to.trim()}` } : {}) }); draw(); } catch (e) { toast(e.message, 'bad'); }
      } else if (key === 'fill') {
        const rows = A.filterRows(feats, cols, filter), v = await nameSheet(tx`Value of ${col} in ${rows.length} row${rows.length === 1 ? '' : 's'}`, '', tx('Set'), true);
        if (v === null) return;
        save(A.setCells(feats, rows, col, v), cols, setText(feats, rows, col)); draw();
      } else if (key === 'label') { app.setLayerStyle(fieldId, { label: st.label === src(col) ? '' : src(col) }); draw(); }
      else if (key === 'colour') { app.setLayerStyle(fieldId, { colorBy: st.colorBy === `attr:${col}` ? '' : `attr:${col}` }); draw(); }
      else if (key === 'values') {
        const vals = A.valuesOf(feats, col);
        const pick = await ask(tx`Values of ${col}`, vals.slice(0, 60).map((v) => ({ key: `v:${v.value}`, label: v.value === '' ? tx('(no value)') : v.value, sub: tx`${v.count} row${v.count === 1 ? '' : 's'}: tap to tick them` })));
        if (pick) { const want = pick.slice(2); ticked.clear(); feats.forEach((ft, i) => { if (A.cellText(ft, col) === want) ticked.add(i); }); draw(); }
      } else if (key === 'remove') {
        if (!(await confirmSheet(tx`Remove column ${col}?`, tx`Its values in ${feats.length} row${feats.length === 1 ? '' : 's'} are removed too.`, tx('Remove')))) return;
        const r = A.removeColumn(cols, feats, col); save(r.features, r.columns, logged`Removed the column ${col}${inHere()}`);
        if (st.colorBy === `attr:${col}` || st.label === `attr:${col}`) app.setLayerStyle(fieldId, { ...(st.colorBy === `attr:${col}` ? { colorBy: '' } : {}), ...(st.label === `attr:${col}` ? { label: '' } : {}) });
        draw();
      }
    }
    const src = (col) => (col === A.LABEL ? 'label' : `attr:${col}`);

    /** Mark every ticked shape on the map. */
    function markTicked(show) {
      const { f, l, feats } = now();
      const list = (ticked.size ? [...ticked] : marked !== null ? [marked] : []).filter((i) => feats[i]).map((i) => ({ kind: l.kind, coords: feats[i].coords, epsg: f.epsg }));
      mapview.setPicked(list.length ? list : null, show && list.length > 0, [0, 0, Math.max(0, sheet.el.offsetHeight - (window.innerHeight - (document.querySelector('#map')?.getBoundingClientRect().bottom ?? window.innerHeight))), 0]);
    }

    /** Tick rows by a rule: one or more conditions on the columns. */
    function ruleSheet() {
      const { feats, cols } = now(), all = [A.LABEL, ...cols], key = `${fieldId}:${n}`;
      const rule = structuredClone(lastRules.get(key) || { all: true, conditions: [{ column: cols[0] || A.LABEL, op: 'eq', value: '', value2: '' }] });
      const list = h('div', { id: 'rule-list' }), result = h('p', { class: 'muted', id: 'rule-count' }), foot = h('div', { class: 'row', id: 'rule-foot' });
      const colName = (c) => (c === A.LABEL ? 'label' : c);
      const valuesHint = (c) => R.OPS.find((o) => o.key === c.op)?.number ? '' : A.valuesOf(now().feats, c.column).filter((v) => v.value !== '').slice(0, 30).map((v) => v.value);
      function drawRule() {
        list.replaceChildren(
          rule.conditions.length > 1 ? h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('How the conditions add up') },
            h('button', { class: 'chip', role: 'radio', id: 'rule-all', 'aria-checked': String(rule.all !== false), onclick: () => { rule.all = true; drawRule(); } }, tx('Every condition holds')),
            h('button', { class: 'chip', role: 'radio', id: 'rule-any', 'aria-checked': String(rule.all === false), onclick: () => { rule.all = false; drawRule(); } }, tx('Any one holds'))) : null,
          ...rule.conditions.map((c, k) => {
            const op = R.OPS.find((o) => o.key === c.op) || R.OPS[0], dl = `rule-values-${k}`, hints = valuesHint(c);
            return h('div', { class: 'rulerow', 'data-k': k },
              h('select', { class: 'textfield', 'aria-label': tx('Column'), 'data-part': 'column', onchange: (e) => { c.column = e.target.value; drawRule(); } }, all.map((x) => h('option', { value: x, selected: x === c.column }, colName(x)))),
              h('select', { class: 'textfield', 'aria-label': tx('How to compare'), 'data-part': 'op', onchange: (e) => { c.op = e.target.value; drawRule(); } }, R.OPS.map((o) => h('option', { value: o.key, selected: o.key === c.op }, o.label))),
              op.needs >= 1 ? h('input', { class: 'textfield', type: 'text', 'data-part': 'value', value: c.value || '', list: hints.length ? dl : null, inputmode: op.number ? 'decimal' : 'text', placeholder: op.key === 'in' ? 'A, B, C' : op.number ? tx('a number') : tx('a value'), 'aria-label': tx('Value'), oninput: (e) => { c.value = e.target.value; count(); } }) : null,
              op.needs === 2 ? h('span', { class: 'muted' }, tx('and')) : null,
              op.needs === 2 ? h('input', { class: 'textfield', type: 'text', 'data-part': 'value2', value: c.value2 || '', inputmode: 'decimal', placeholder: tx('a number'), 'aria-label': tx('Other end'), oninput: (e) => { c.value2 = e.target.value; count(); } }) : null,
              hints.length ? h('datalist', { id: dl }, hints.map((v) => h('option', { value: v }))) : null,
              rule.conditions.length > 1 ? h('button', { class: 'btn icon small', 'aria-label': tx('Take this condition away'), onclick: () => { rule.conditions.splice(k, 1); drawRule(); } }, '✕') : null);
          }),
          h('button', { class: 'btn small', id: 'rule-more', onclick: () => { rule.conditions.push({ column: all[Math.min(1, all.length - 1)], op: 'eq', value: '', value2: '' }); drawRule(); } }, tx('Another condition')));
        count();
      }
      function count() {
        const fs = now().feats, picked = R.rowsMatching(fs, rule), bad = rule.conditions.map(R.conditionProblem).find(Boolean);
        result.textContent = bad && !picked.length ? bad : tx`${picked.length} of ${fs.length} row${fs.length === 1 ? '' : 's'} meet${picked.length === 1 ? 's' : ''} this${bad ? tx` (one condition is not finished: ${bad})` : ''}.`;
        result.classList.toggle('warnline', !!bad && !picked.length);
        const use = (how, label, id, primary = false) => h('button', { class: `btn${primary ? ' primary' : ''}`, id, disabled: !picked.length && how !== 'within' && how !== 'remove', onclick: () => apply(how) }, label);
        foot.replaceChildren(...[use('new', tx('Tick these'), 'rule-tick', true), ticked.size ? use('add', tx('Add to the ticked'), 'rule-add') : null, ticked.size ? use('remove', tx('Untick these'), 'rule-remove') : null, ticked.size ? use('within', tx('Keep only these ticked'), 'rule-within') : null].filter(Boolean));
      }
      function apply(how) {
        const picked = R.rowsMatching(now().feats, rule), next = R.combine([...ticked], picked, how);
        lastRules.set(key, structuredClone(rule));
        ticked.clear(); for (const i of next) ticked.add(i);
        filter = ''; search.value = '';
        sheet2.close(); draw(); markTicked(true);
        toast(tx`${next.length} row${next.length === 1 ? '' : 's'} ticked (${R.ruleText(rule)}). They are marked on the map.`);
      }
      const sheet2 = openSheet({ title: tx('Select by rule'), body: [h('p', { class: 'muted' }, tx('Tick the rows that meet a rule. Text is compared without case; 4,5 and 4.5 are the same number.')), list, result], foot });
      drawRule();
      if (!feats.length) result.textContent = tx('This layer has no rows.');
    }

    async function fillTicked() {
      if (!(await allow(tx`set a value in ${ticked.size} row${ticked.size === 1 ? '' : 's'}`))) return;
      const { feats, cols } = now();
      if (!cols.length) { toast(tx('Make a column first.')); return; }
      const col = await ask(tx('Which column'), cols.map((c) => ({ key: c, label: c })));
      if (!col) return;
      const v = await nameSheet(tx`Value of ${col} in ${ticked.size} row${ticked.size === 1 ? '' : 's'}`, '', tx('Set'), true);
      if (v === null) return;
      save(A.setCells(feats, [...ticked], col, v), cols, setText(feats, ticked, col)); draw();
    }

    async function moveTicked(copy) {
      if (await fe.toLayer(copy)) { marked = null; if (!S().ws.fields[fieldId]) sheet.close(); else { draw(); markTicked(false); } }
    }

    function draw() {
      const { f, l, feats, cols } = now();
      if (!f || !l) { sheet.close(); return; }
      const st = f.style || {}, rows = A.filterRows(feats, cols, filter), all = [A.LABEL, ...cols];
      for (const i of [...ticked]) if (i >= feats.length) ticked.delete(i);
      // in a read-only view nothing that changes the layer is offered
      const change = !trial && !viewOnly(), on = fe.isEditing(fieldId, n);
      editBtn.hidden = addBtn.hidden = !change;
      editBtn.setAttribute('aria-pressed', String(on));
      moveBtn.hidden = delBtn.hidden = fillBtn.hidden = !(change && ticked.size); copyBtn.hidden = !(change && ticked.size); showBtn.hidden = !ticked.size;
      wrap.classList.toggle('at-open', on);
      count.textContent = tx`${rows.length === feats.length ? feats.length : tx`${rows.length} of ${feats.length}`} row${feats.length === 1 ? '' : 's'}${ticked.size ? tx` · ${ticked.size} ticked` : ''}`;
      const allTicked = rows.length > 0 && rows.every((i) => ticked.has(i));
      const head = h('tr', {}, h('th', { class: 'at-n' }, h('input', { type: 'checkbox', id: 'at-all', checked: allTicked, 'aria-label': tx('Tick every row shown'), onchange: (e) => { for (const i of rows) e.target.checked ? ticked.add(i) : ticked.delete(i); markTicked(false); draw(); } })), h('th', { class: 'at-n' }, '#'),
        all.map((c) => h('th', {}, h('button', { class: 'at-col', 'data-col': c, title: tx('Rename, fill, show on the map, colour by it'), onclick: () => columnMenu(c) }, c === A.LABEL ? tx('label') : c,
          st.label === src(c) ? h('span', { class: 'tag' }, tx('text')) : null, st.colorBy === `attr:${c}` ? h('span', { class: 'tag' }, tx('colour')) : null))));
      const body = rows.slice(0, shown).map((i) => h('tr', { 'data-row': i, class: i === marked ? 'marked' : '' },
        h('td', { class: 'at-n' }, h('input', { type: 'checkbox', checked: ticked.has(i), 'aria-label': tx`Tick row ${i + 1}`, onchange: (e) => { e.target.checked ? ticked.add(i) : ticked.delete(i); draw(); markTicked(false); } })),
        h('td', { class: 'at-n' }, h('button', { class: 'at-go', title: tx('Show this shape on the map'), onclick: () => mark(i) }, String(i + 1))),
        all.map((c) => h('td', { 'data-col': c, onclick: (e) => edit(e.currentTarget, i, c) }, A.cellText(feats[i], c)))));
      const top = wrap.scrollTop, left = wrap.scrollLeft;
      wrap.replaceChildren(h('table', { class: 'at-table' }, h('thead', {}, head), h('tbody', {}, body)),
        rows.length > shown ? h('button', { class: 'btn small at-more', id: 'at-more', onclick: () => { shown += PAGE * 2; draw(); } }, tx`Show ${Math.min(PAGE * 2, rows.length - shown)} more of ${rows.length - shown}`) : '');
      wrap.scrollTop = top; wrap.scrollLeft = left;
      fe.touched();
    }
    fe.tableChanged({ fieldId, n }, (show) => { draw(); markTicked(show); });
    draw();
    if (ticked.size && marked === null) markTicked(false);
    if (marked !== null) setTimeout(() => { mark(marked, false); wrap.querySelector('tr.marked')?.scrollIntoView({ block: 'center' }); }, 60);
    /** A shape of this layer tapped on the map: its row is marked (and with Ctrl, Shift or "Map taps tick rows", ticked or unticked). */
    sheet.pick = (hit, multi) => {
      if (hit.fieldId !== fieldId || hit.layer !== n) return false;
      const i = hit.index;
      // a plain tap selects that shape alone; with Ctrl, Shift or "Map taps tick rows" it joins the ticked rows or leaves them
      if (multi || tapTicks) { ticked.has(i) ? ticked.delete(i) : ticked.add(i); } else { ticked.clear(); ticked.add(i); }
      marked = i;
      const at = A.filterRows(now().feats, now().cols, filter).indexOf(i);
      if (at < 0) { filter = ''; search.value = ''; }
      if (at >= shown) shown = at + PAGE;
      draw(); drawInfo(); markTicked(false);
      wrap.querySelector(`tr[data-row="${i}"]`)?.scrollIntoView({ block: 'nearest' });
      return true;
    };
    /** Shapes of this layer inside a box drawn on the map (Shift and drag): they are the ticked rows; with "Map taps tick rows" they are added. */
    sheet.box = (o) => {
      if (o.fieldId !== fieldId || o.layer !== n) return false;
      if (!tapTicks) ticked.clear();
      for (const i of o.rows) ticked.add(i);
      filter = ''; search.value = '';
      draw(); markTicked(false);
      toast(tx`${ticked.size} row${ticked.size === 1 ? '' : 's'} ticked.`);
      return true;
    };
    return sheet;
  }
  /** A tap on the map while a table is open: its row there, or the table of that layer in its place. @returns true when a table took it */
  function mapPick(hit, multi = false) {
    if (!hit || !current || !document.contains(current.el)) return false;
    if (current.pick?.(hit, multi)) return true;
    const f = S().ws.fields[hit.fieldId], l = f?.layers[hit.layer];
    if (!l || l.kind === 'labels') return false;
    open(hit.fieldId, hit.layer, { row: hit.index });
    return true;
  }
  const isOpen = () => !!current && document.contains(current.el);
  return { open, mapPick, isOpen, mapBox: (o) => (isOpen() ? !!current.box?.(o) : false), close: () => { if (isOpen()) current.close(); } };
}
