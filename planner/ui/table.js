// The table of a layer: every shape a row, the label and every column a cell that can be typed in.
// A click on a row's number marks the shape on the map and brings it into view; ticked rows of a
// line or point layer can go to another layer of the same group.

import { h } from '../../mgis2x/ui/dom.js';
import { chooseFrom, openSheet } from '../../mgis2x/ui/sheet.js';
import * as A from '../attrs.js';

const PAGE = 200;

/**
 * @param app {S, toast, ask, nameSheet, confirmSheet, shapes, mapview, updateLayer, setLayerStyle, layerTargets, moveShapes}
 */
export function setupTable(app) {
  const { S, toast, ask, nameSheet, confirmSheet, mapview } = app;

  /** @param {string} fieldId @param {number} n which layer of the field @param {{row?: number}} start a row to mark at once */
  function open(fieldId, n = 0, start = {}) {
    const field0 = S().ws.fields[fieldId];
    if (!field0 || !field0.layers[n]) return null;
    const trial = !!field0.trial;
    let filter = '', shown = PAGE, marked = start.row ?? null;
    const ticked = new Set();
    const now = () => { const f = S().ws.fields[fieldId], l = f?.layers[n], feats = app.shapes()[fieldId]?.[n]?.features || []; return { f, l, feats, cols: l ? A.columnsOf(l.columns, feats) : [] }; };
    const wrap = h('div', { class: 'tablewrap at-wrap', id: 'at-wrap', 'data-own-touch': true }), count = h('span', { class: 'muted grow', id: 'at-count' });
    const search = h('input', { class: 'textfield', type: 'search', id: 'at-filter', placeholder: 'Find in the table', autocomplete: 'off', 'aria-label': 'Find in the table', oninput: (e) => { filter = e.target.value; shown = PAGE; draw(); } });
    const addBtn = h('button', { class: 'btn small', id: 'at-add', onclick: addColumn }, 'New column');
    const moveBtn = h('button', { class: 'btn small', id: 'at-move', hidden: true, onclick: () => moveTicked(false) }, 'Move to a layer…');
    const copyBtn = h('button', { class: 'btn small', id: 'at-copy', hidden: true, onclick: () => moveTicked(true) }, 'Copy to a layer…');
    const fillBtn = h('button', { class: 'btn small', id: 'at-fill', hidden: true, onclick: fillTicked }, 'Set a value…');
    const sheet = openSheet({ title: `${field0.name}: ${field0.layers[n].name}`, body: h('div', { class: 'at' },
      h('div', { class: 'at-bar' }, search, trial ? null : addBtn, fillBtn, moveBtn, copyBtn, count),
      trial ? h('p', { class: 'muted' }, 'A trial\'s table is worked out from its design. Labels and plot data are changed under "Labels and kinds of plot" and "Change the design" in the trial\'s menu.') : null,
      wrap), onClose: () => mapview.setPicked(null) });
    // docked along the bottom, so the map above stays in view and can be used while the table is open
    sheet.el.classList.add('dock');
    sheet.el.parentElement.classList.add('dockwrap');

    const mark = (i, show = true) => {
      const { f, l, feats } = now();
      marked = i;
      if (feats[i]) mapview.setPicked([{ kind: l.kind, coords: feats[i].coords, epsg: f.epsg }], show, [0, 0, Math.max(0, sheet.el.offsetHeight - (window.innerHeight - (document.querySelector('#map')?.getBoundingClientRect().bottom ?? window.innerHeight))), 0]);
      for (const tr of wrap.querySelectorAll('tr[data-row]')) tr.classList.toggle('marked', Number(tr.dataset.row) === i);
    };
    const save = (features, columns, what) => { const { l } = now(); return app.updateLayer(fieldId, n, { features, columns: columns || l.columns }, what); };

    function edit(td, i, col) {
      if (trial || td.querySelector('input')) return;
      const { feats, cols } = now(), old = A.cellText(feats[i], col);
      const input = h('input', { class: 'at-input', type: 'text', value: old, 'aria-label': `${col}, row ${i + 1}` });
      let done = false;
      const end = (keep) => {
        if (done) return; done = true;
        const v = input.value;
        if (keep && v !== old) { save(A.setCells(now().feats, [i], col, v), cols); draw(); } else td.textContent = old;
      };
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } e.stopPropagation(); };
      input.onblur = () => end(true);
      td.replaceChildren(input);
      input.focus(); input.select();
    }

    async function addColumn() {
      const name = await nameSheet('Name of the new column', '', 'Add');
      if (!name) return;
      const { feats, cols } = now();
      try { save(feats, A.addColumn(cols, name)); draw(); wrap.scrollLeft = wrap.scrollWidth; } catch (e) { toast(e.message, 'bad'); }
    }

    async function columnMenu(col) {
      const { f, feats, cols } = now(), st = f.style || {};
      const opts = [];
      if (col !== A.LABEL && !trial) opts.push({ key: 'rename', label: 'Rename…' }, { key: 'fill', label: 'Set one value in every row shown…' });
      opts.push({ key: 'label', label: st.label === src(col) ? 'Stop showing it on the map' : 'Show it on the map as the text of each shape' });
      if (col !== A.LABEL) opts.push({ key: 'colour', label: st.colorBy === `attr:${col}` ? 'Stop colouring by it' : 'Colour this layer by it', sub: 'One colour per value; many numbers in five steps' });
      if (col !== A.LABEL && !trial) opts.push({ key: 'values', label: 'Its values…', sub: 'How many rows have each' }, { key: 'remove', label: 'Remove the column…', danger: true });
      const key = await ask(col === A.LABEL ? 'Label' : `Column ${col}`, opts);
      if (key === 'rename') {
        const to = await nameSheet(`Rename column ${col}`, col);
        if (!to) return;
        try { const r = A.renameColumn(cols, feats, col, to); save(r.features, r.columns); if (st.colorBy === `attr:${col}` || st.label === `attr:${col}`) app.setLayerStyle(fieldId, { ...(st.colorBy === `attr:${col}` ? { colorBy: `attr:${to.trim()}` } : {}), ...(st.label === `attr:${col}` ? { label: `attr:${to.trim()}` } : {}) }); draw(); } catch (e) { toast(e.message, 'bad'); }
      } else if (key === 'fill') {
        const rows = A.filterRows(feats, cols, filter), v = await nameSheet(`Value of ${col} in ${rows.length} row${rows.length === 1 ? '' : 's'}`, '', 'Set', true);
        if (v === null) return;
        save(A.setCells(feats, rows, col, v), cols); draw();
      } else if (key === 'label') { app.setLayerStyle(fieldId, { label: st.label === src(col) ? '' : src(col) }); draw(); }
      else if (key === 'colour') { app.setLayerStyle(fieldId, { colorBy: st.colorBy === `attr:${col}` ? '' : `attr:${col}` }); draw(); }
      else if (key === 'values') {
        const vals = A.valuesOf(feats, col);
        const pick = await ask(`Values of ${col}`, vals.slice(0, 60).map((v) => ({ key: `v:${v.value}`, label: v.value === '' ? '(no value)' : v.value, sub: `${v.count} row${v.count === 1 ? '' : 's'}: tap to tick them` })));
        if (pick) { const want = pick.slice(2); ticked.clear(); feats.forEach((ft, i) => { if (A.cellText(ft, col) === want) ticked.add(i); }); draw(); }
      } else if (key === 'remove') {
        if (!(await confirmSheet(`Remove column ${col}?`, `Its values in ${feats.length} row${feats.length === 1 ? '' : 's'} are removed too.`, 'Remove'))) return;
        const r = A.removeColumn(cols, feats, col); save(r.features, r.columns);
        if (st.colorBy === `attr:${col}` || st.label === `attr:${col}`) app.setLayerStyle(fieldId, { ...(st.colorBy === `attr:${col}` ? { colorBy: '' } : {}), ...(st.label === `attr:${col}` ? { label: '' } : {}) });
        draw();
      }
    }
    const src = (col) => (col === A.LABEL ? 'label' : `attr:${col}`);

    async function fillTicked() {
      const { feats, cols } = now();
      if (!cols.length) { toast('Make a column first.'); return; }
      const col = await ask('Which column', cols.map((c) => ({ key: c, label: c })));
      if (!col) return;
      const v = await nameSheet(`Value of ${col} in ${ticked.size} row${ticked.size === 1 ? '' : 's'}`, '', 'Set', true);
      if (v === null) return;
      save(A.setCells(feats, [...ticked], col, v), cols); draw();
    }

    async function moveTicked(copy) {
      const rows = [...ticked].sort((a, b) => a - b);
      const done = await app.moveShapes(fieldId, n, rows, copy);
      if (done) { ticked.clear(); marked = null; mapview.setPicked(null); if (!S().ws.fields[fieldId]) sheet.close(); else draw(); }
    }

    function draw() {
      const { f, l, feats, cols } = now();
      if (!f || !l) { sheet.close(); return; }
      const st = f.style || {}, rows = A.filterRows(feats, cols, filter), all = [A.LABEL, ...cols];
      for (const i of [...ticked]) if (i >= feats.length) ticked.delete(i);
      const movable = !trial && l.kind !== 'plots';
      moveBtn.hidden = copyBtn.hidden = !(movable && ticked.size); fillBtn.hidden = trial || !ticked.size;
      count.textContent = `${rows.length === feats.length ? feats.length : `${rows.length} of ${feats.length}`} row${feats.length === 1 ? '' : 's'}${ticked.size ? ` · ${ticked.size} ticked` : ''}`;
      const allTicked = rows.length > 0 && rows.every((i) => ticked.has(i));
      const head = h('tr', {}, h('th', { class: 'at-n' }, h('input', { type: 'checkbox', id: 'at-all', checked: allTicked, 'aria-label': 'Tick every row shown', onchange: (e) => { for (const i of rows) e.target.checked ? ticked.add(i) : ticked.delete(i); draw(); } })), h('th', { class: 'at-n' }, '#'),
        all.map((c) => h('th', {}, h('button', { class: 'at-col', 'data-col': c, title: 'Rename, fill, show on the map, colour by it', onclick: () => columnMenu(c) }, c === A.LABEL ? 'label' : c,
          st.label === src(c) ? h('span', { class: 'tag' }, 'text') : null, st.colorBy === `attr:${c}` ? h('span', { class: 'tag' }, 'colour') : null))));
      const body = rows.slice(0, shown).map((i) => h('tr', { 'data-row': i, class: i === marked ? 'marked' : '' },
        h('td', { class: 'at-n' }, h('input', { type: 'checkbox', checked: ticked.has(i), 'aria-label': `Tick row ${i + 1}`, onchange: (e) => { e.target.checked ? ticked.add(i) : ticked.delete(i); draw(); } })),
        h('td', { class: 'at-n' }, h('button', { class: 'at-go', title: 'Show this shape on the map', onclick: () => mark(i) }, String(i + 1))),
        all.map((c) => h('td', { 'data-col': c, onclick: (e) => edit(e.currentTarget, i, c) }, A.cellText(feats[i], c)))));
      const top = wrap.scrollTop, left = wrap.scrollLeft;
      wrap.replaceChildren(h('table', { class: 'at-table' }, h('thead', {}, head), h('tbody', {}, body)),
        rows.length > shown ? h('button', { class: 'btn small at-more', id: 'at-more', onclick: () => { shown += PAGE * 2; draw(); } }, `Show ${Math.min(PAGE * 2, rows.length - shown)} more of ${rows.length - shown}`) : '');
      wrap.scrollTop = top; wrap.scrollLeft = left;
    }
    draw();
    if (marked !== null) setTimeout(() => { mark(marked, false); wrap.querySelector('tr.marked')?.scrollIntoView({ block: 'center' }); }, 60);
    return sheet;
  }
  return { open };
}
