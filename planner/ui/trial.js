// The trial builder and the sheets around a placed trial (position, history, bin).
// All rules live in ../trial/*.js and ../trials.js; this file reads controls and shows results.

import { tx, logged, shownText, locale } from '../../mgis2x/i18n.js';
import { $, download, h } from '../../mgis2x/ui/dom.js';
import { chooseFrom, openSheet, topSheet } from '../../mgis2x/ui/sheet.js';
import { timeStamp } from '../../mgis2x/exporter.js';
import { normalizeTractors, tractorForm, tractorProblem } from '../tractors.js';
import { TrialError, machineWidthMismatch, parseDesigns, serializeDesigns, valuesToText } from '../trial/design.js';
import { designFromForm, formFromDesign } from '../trial/form.js';
import { trialGcps, trialSummary, trialSvg, turnsBetter } from '../trial/preview.js';
import { CORNERS, EDGES, alignToLine, alignToTwoLines, axesOf, corners, turnParallel, turnPoint } from '../trial/place.js';
import { foundText, trialFromShapes } from '../trial/fromshapes.js';
import { MAX_PLOTS, designProblems, effectivePattern, makeRecord, normalizeDesign, recordAtCorner, trialFromRecord } from '../trial/record.js';
import { STARTER_DESIGNS } from '../trial/starter.js';
import { LAYOUTS, OWN_DEFAULT, readPlotData, sizesText } from '../trial/import.js';
import * as T from '../trials.js';
import { machineFit } from '../machinefit.js';
import { accuracyNote, guidance, nearest, plotCorners, trialCorners } from '../stakeout.js';
import { fillField, fillFieldBest, longestSideBearing } from '../fillfield.js';
import { categoryOf } from '../layers.js';
import { compareFindings, compareWithPlan, tileSampler, tilesFor } from '../emergence.js';

const COVER_COLUMN = 'GREEN_PCT';
import * as M from '../model.js';
import { setFieldCategory } from '../layers.js';
import { transformer, zoneName } from '../crs.js';
import { epsgInfo } from '../../mgis2x/utm.js';
import { CATEGORY_NAMES } from '../colorby.js';
import { FORMATS, buildTrialExport, packExport } from '../trial/export.js';
import { exportPlots } from '../trial/record.js';
import { aggpsFiles, wintersteigerFiles } from '../trial/machines.js';
import { makeZip } from '../../mgis2x/zip.js';
import { build } from '../trial/design.js';

// corners by row and column, not by left and right: a turned trial has no left and right of its own
const ANCHOR_NAMES = { bl: tx('row 1, column 1'), br: tx('row 1, last column'), tr: tx('last row, last column'), tl: tx('last row, column 1') };
const CORNER_NAMES = { bl: tx('Row 1, column 1 (start)'), br: tx('Row 1, last column'), tr: tx('Last row, last column'), tl: tx('Last row, column 1') };
const MY_DESIGNS = 'My designs';      // kept in the design; shown in the language of the page
const SIZE_HELP = tx('One number for all, or a sequence that repeats: "8 4" alternates 8 m and 4 m; "3x1.5 6" is three of 1.5 m, then one of 6 m.');

/**
 * @param app {{S, store, setWs, shapes: () => object, mapview, toast, ask, confirmSheet, nameSheet, addFieldsToGroup, closeLayerSheet, dbGet, dbPut}}
 */
export function setupTrials(app) {
  const { S, store, setWs, mapview, toast, ask, confirmSheet, nameSheet } = app;
  // the saved designs live in the workspace (ws.designs), so everyone who shares it has them; a deleted one goes to ws.designBin
  // [{category, description, pattern, rows_per_block, block_gap, numbering}]
  let legacy = [];       // designs an older version kept in this browser only; they move into the workspace once
  async function load() {
    try { const kv = await app.dbGet('kv', 'designs'); legacy = kv?.moved ? [] : kv?.value || []; } catch { legacy = []; }
  }
  /** At the start: designs kept in this browser by an older version join the workspace's. */
  function withLegacy(ws) {
    if (!legacy.length) return ws;
    const have = new Set((ws.designs || []).map((d) => d.pattern.name));
    const add = legacy.filter((d) => !have.has(d.pattern.name));
    app.dbPut('kv', { id: 'designs', value: legacy, moved: true }).catch(() => {});
    legacy = [];
    return add.length ? { ...ws, designs: [...(ws.designs || []), ...add] } : ws;
  }
  const mine = () => S().ws.designs || [];
  const setMine = (list, extra = {}) => setWs({ ...S().ws, designs: list, ...extra });
  /** Delete one of the saved designs: it goes to the bin of designs, from where it can come back. */
  function deleteDesign(d) {
    setMine(mine().filter((x) => x.pattern.name !== d.pattern.name), { designBin: [{ ...d, deleted: new Date().toISOString() }, ...(S().ws.designBin || []).filter((x) => x.pattern.name !== d.pattern.name)].slice(0, 200) });
  }
  function restoreDesign(name) {
    const d = (S().ws.designBin || []).find((x) => x.pattern.name === name);
    if (!d) return;
    const { deleted, ...back } = d;
    setMine([...mine().filter((x) => x.pattern.name !== name), back], { designBin: S().ws.designBin.filter((x) => x !== d) });
  }
  /** A starter design is known by its English name; what is shown, and the trial made from it, are in the language of the page. */
  const shownName = (d) => (d.builtin ? tx(d.pattern.name) : d.pattern.name);
  const allDesigns = () => [...STARTER_DESIGNS.map((d) => ({ ...d, builtin: true })), ...mine()];

  /** Put a changed workspace and a trial's new shapes on the map. */
  function commit(ws, fieldId, shapes) {
    if (shapes) { app.shapes()[fieldId] = shapes; mapview.dropField(fieldId); }
    store.set({ shapesVersion: S().shapesVersion + 1 });
    setWs(ws);
  }
  /** Run a change of a trial; problems are shown, not thrown. Returns true when it was made. */
  function change(fieldId, fn) {
    if (app.protectedName?.(fieldId)) { app.tellProtected(app.protectedName(fieldId)); return false; }
    try {
      const res = fn(S().ws);
      if (!res) return false;
      commit(res[0], fieldId, res[1]);
      return true;
    } catch (e) { toast(e.message, 'bad'); return false; }
  }

  // ---- the builder ----------------------------------------------------------------------------------------

  /** @param {string|null} fieldId a placed trial whose design is changed, or null for a new trial */
  /** The tractors everyone who shares the workspace uses: add, change and remove. Resolves when closed. */
  function tractorsSheet() {
    return new Promise((resolve) => {
      let list = normalizeTractors(S().ws.tractors).map((t) => ({ ...t, way: t.way ?? '' }));
      const box = h('div', { id: 'tr-list', class: 'trlist' }), err = h('p', { class: 'pwerr', id: 'tr-error', role: 'alert' });
      const cell = (t, key, label, mode = 'decimal') => h('label', { class: 'trcell' }, h('span', { class: 'trlab' }, label),
        h('input', { class: 'textfield', type: 'text', inputmode: mode, value: String(t[key] ?? ''), 'aria-label': label, placeholder: label, 'data-key': key, oninput: (e) => { t[key] = e.target.value; err.textContent = ''; } }));
      const paint = () => box.replaceChildren(
        h('div', { class: 'trrow trhead' }, h('span', {}, tx('Name')), h('span', {}, tx('Working width (m)')), h('span', {}, tx('Sections')), h('span', {}, tx('Way between rows (m)')), h('span', {})),
        ...list.map((t, i) => h('div', { class: 'trrow', 'data-i': String(i) }, cell(t, 'name', tx('Name'), 'text'), cell(t, 'width', tx('Working width (m)')), cell(t, 'sections', tx('Sections'), 'numeric'), cell(t, 'way', tx('Way between rows (m)')),
          h('button', { class: 'iconbtn', 'aria-label': tx`Remove ${t.name || tx('this tractor')}`, onclick: () => { list.splice(i, 1); paint(); } }, '✕'))));
      paint();
      const save = () => {
        for (let i = 0; i < list.length; i++) { const p = tractorProblem(list[i], list.slice(0, i).map((x) => ({ name: String(x.name).trim() }))); if (p) { err.textContent = `${list[i].name || tx`Row ${i + 1}`}: ${p}`; return; } }
        const clean = normalizeTractors(list);
        if (JSON.stringify(clean) !== JSON.stringify(normalizeTractors(S().ws.tractors))) setWs({ ...S().ws, tractors: clean });
        sheet.close();
      };
      const sheet = openSheet({ title: tx('Tractors'), onClose: () => resolve(),
        body: [h('p', { class: 'muted' }, tx('Kept with the seasons, so everyone who shares them has the same list. The way between rows is set from the tractor when it is given, for example its track.')), box, err,
          h('button', { class: 'btn', id: 'tr-add', onclick: () => { list.push({ name: '', width: '', sections: '1', way: '' }); paint(); box.querySelector('.trrow:last-child input')?.focus(); } }, tx('Add a tractor'))],
        foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'tr-save', onclick: save }, tx('Save'))] });
    });
  }

  function openBuilder(fieldId = null, where = {}) {
    const editing = fieldId ? S().ws.fields[fieldId] : null;
    // the season a new trial goes to: chosen here, shown all the time, so placing asks nothing
    const NEW_SEASON = tx`Season ${new Date().getFullYear()}`;
    const seasonChoices = () => { const g = S().ws.groups.filter((x) => !x.protected); return [...g.filter((x) => !x.permanent), ...g.filter((x) => x.permanent)]; };
    const ownGroup = (id) => S().ws.groups.find((g) => g.fields.includes(id));
    // usually a new trial is for the latest season; a season whose menu was used wins
    const startSeason = () => { const list = seasonChoices(), has = (id) => id && list.some((g) => g.id === id); return has(where.groupId) ? where.groupId : M.latestSeason(S().ws) || '+new'; };
    const seasonSel = editing ? null : h('select', { class: 'textfield', id: 'tb-season', 'aria-label': tx('Season the trial goes to') },
      seasonChoices().map((g) => h('option', { value: g.id }, g.permanent ? tx`${g.name} (not tied to a season)` : g.name)), h('option', { value: '+new' }, tx`New season: ${NEW_SEASON}`));
    if (seasonSel) seasonSel.value = startSeason();
    const seasonEl = h('label', { class: 'field tb-f wide', id: 'tb-season-field' }, h('span', { class: 'lab' }, editing ? tx('Season') : tx('Goes to the season')),
      editing ? h('div', { id: 'tb-season-now' }, ownGroup(fieldId)?.name || '-') : seasonSel);
    // a new trial starts from the values of the last one made or typed here, not from the first starter design
    const LAST_KEY = 'planner-trial-last';
    let last = null;
    if (!editing) { try { last = JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { last = null; } }
    let form = formFromDesign(editing ? editing.trial.design : last?.pattern ? last : { pattern: STARTER_DESIGNS[0].pattern });
    if (editing) form.name = editing.name;
    let design = null, problem = null, current = editing || last?.pattern ? '' : STARTER_DESIGNS[0].pattern.name;
    const keepLast = () => { if (!editing && design) { try { const { sizes: _s, ...d } = design; localStorage.setItem(LAST_KEY, JSON.stringify(d)); } catch { /* full storage: the starter is used */ } } };
    const els = {};
    // plot data: {columns, plots, rows, cols, source, layout} or null; sizes: lists a file gave, or null
    let plotData = editing && Object.keys(editing.trial.data?.plots || {}).length ? editing.trial.data : null, sizes = editing ? editing.trial.design.sizes : null;

    const input = (key, label, { unit = '', help = '', width = '', mode = 'decimal' } = {}) => {
      const el = h('input', { class: 'textfield', type: 'text', inputmode: mode, value: form[key], id: `tb-${key}`, 'aria-label': label, title: help || null, autocomplete: 'off',
        oninput: (e) => { form[key] = e.target.value; update(); } });
      const err = h('div', { class: 'tb-err', id: `tb-${key}-err`, hidden: true });
      els[key] = { el, err };
      return h('label', { class: `field tb-f ${width}` }, h('span', { class: 'lab' }, unit ? `${label} (${unit})` : label), el, err);
    };
    const toggle = (key, label, onChange) => {
      const b = h('button', { class: 'chip', 'aria-pressed': String(!!form[key]), id: `tb-${key}`, onclick: () => { form[key] = !form[key]; b.setAttribute('aria-pressed', String(form[key])); onChange?.(); update(); } }, label);
      return b;
    };
    const segs = (label, options, get, set, id) => {
      const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id });
      const draw = () => wrap.replaceChildren(...options.map((o) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(o.key === get()), 'data-key': o.key, onclick: () => { set(o.key); draw(); update(); } }, o.label)));
      draw();
      return h('div', { class: 'field' }, h('div', { class: 'lab' }, label), wrap);
    };
    const section = (title, note, ...kids) => h('section', { class: 'tb-sec' }, h('h3', {}, title), note ? h('p', { class: 'muted' }, note) : null, ...kids);

    const machineBox = h('div', { class: 'tb-grid' }), maintBox = h('div', { class: 'tb-grid' }), gcpBox = h('div', { class: 'tb-grid' }), sprayBox = section(tx('Spray lane'), tx('The lane the sprayer drives in, beside the plots.')), blockBox = h('div', { class: 'tb-grid' });
    const fitBtn = h('button', { class: 'btn small', id: 'tb-fit', hidden: true, onclick: () => { const need = machineWidthMismatch(design.pattern); if (need !== null) { form.width = valuesToText(need); els.width.el.value = form.width; update(); } } }, tx('Set the plot width to fit'));
    const machineNote = h('div', { class: 'pwarn', id: 'tb-machine-note' });
    const drawing = h('div', { class: 'tb-draw', id: 'tb-drawing' }), preview = h('div', { class: 'tb-prev', id: 'tb-preview' }, drawing), summary = h('div', { class: 'tb-sum', id: 'tb-summary' }), message = h('div', { class: 'note bad', id: 'tb-message', hidden: true });
    const legend = h('div', { class: 'tb-legend', id: 'tb-legend' });
    const gallery = h('div', { class: 'tb-designs', id: 'tb-designs' });

    const dataStatus = h('div', { class: 'tb-sum', id: 'tb-data-status' });
    const dataBtn = h('button', { class: 'btn', id: 'tb-data-open', onclick: () => dataSheet() }, tx('Add plot data…'));
    const dataOff = h('button', { class: 'btn', id: 'tb-data-remove', hidden: true, onclick: () => { plotData = null; sizes = null; lock(); update(); } }, tx('Remove the plot data'));

    /** Plot data fixes the number of rows and columns, and the sizes its file gave. */
    function lock() {
      const fixed = !!plotData?.rows;
      if (fixed) { form.rows = String(plotData.rows); form.cols = String(plotData.cols); els.rows.el.value = form.rows; els.cols.el.value = form.cols; }
      els.rows.el.disabled = els.cols.el.disabled = fixed;
      els.width.el.disabled = els.base.el.disabled = !!sizes?.parcel_widths;
      els.length.el.disabled = !!sizes?.parcel_lengths;
      els.way.el.disabled = els.blockGap.el.disabled = !!sizes?.way_widths;
      dataOff.hidden = !plotData;
      dataBtn.textContent = plotData ? tx('Replace the plot data…') : tx('Add plot data…');
      if (!plotData) { dataStatus.textContent = tx('No plot data. Plots get their number as label.'); return; }
      const all = Object.values(plotData.plots), n = all.filter((d) => !d.removed).length, gone = all.length - n, from = sizesText(sizes);
      dataStatus.textContent = [tx`${n} plot${n === 1 ? '' : 's'} from ${shownText(plotData.source || 'plot data')}`, fixed ? tx`${plotData.rows} rows x ${plotData.cols} columns, set by the data` : null,
        gone ? tx`${gone} place${gone === 1 ? '' : 's'} without a plot` : null, plotData.columns?.length ? tx`attributes: ${plotData.columns.join(', ')}` : null,
        from ? tx`${from} come from the file` : null].filter(Boolean).join(' · ');
    }

    function dataSheet() {
      let key = 'auto', own = { ...OWN_DEFAULT }, source = logged('pasted text');
      const area = h('textarea', { class: 'textfield tb-area', id: 'data-text', rows: 8, 'aria-label': tx('Plot data'), spellcheck: 'false', placeholder: tx('Paste cells copied from a spreadsheet, or the lines of a file') });
      const help = h('p', { class: 'muted', id: 'data-help' }), err = h('div', { class: 'note bad', id: 'data-err', hidden: true });
      const pick = (id, label, options, value, set) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
        h('select', { class: 'textfield', id, onchange: (e) => { set(e.target.value); draw(); } }, options.map(([k, text]) => h('option', { value: k, selected: k === value }, text))));
      const col = (k, label) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label), h('input', { class: 'textfield', type: 'text', id: `data-own-${k}`, value: own[k], autocomplete: 'off', oninput: (e) => { own[k] = e.target.value; } }));
      const headBtn = h('button', { class: 'chip', id: 'data-own-header', 'aria-pressed': 'true', onclick: () => { own.header = !own.header; headBtn.setAttribute('aria-pressed', String(own.header)); } }, tx('First line is a header'));
      const ownBox = h('div', { id: 'data-own', hidden: true }, h('p', { class: 'muted' }, tx('For each column type its header name, or its position counted from 1. Row and column are needed; leave the rest empty when the file does not have it.')),
        h('div', { class: 'tb-grid' }, pick('data-own-sep', tx('Separator'), [['semicolon', tx('Semicolon')], ['comma', tx('Comma')], ['tab', tx('Tab')], ['space', tx('Space')]], own.separator, (v) => { own.separator = v; }),
          h('div', { class: 'seg' }, headBtn), col('row', tx('Row number')), col('col', tx('Column number')), col('label', tx('Plot label')),
          pick('data-own-unit', tx('Sizes are in'), Object.keys({ m: 1, cm: 1, dm: 1, mm: 1 }).map((u) => [u, u]), own.unit, (v) => { own.unit = v; }),
          col('width', tx('Plot width')), col('length', tx('Plot length')), col('way', tx('Way between rows')), col('base', tx('Path between columns'))));
      const draw = () => { help.textContent = LAYOUTS.find((l) => l.key === key).help; ownBox.hidden = key !== 'own'; };
      const fileIn = h('input', { type: 'file', accept: '.csv,.txt,.tsv,.dat,text/*', hidden: true, id: 'data-file', onchange: async (e) => {
        const file = e.target.files[0]; e.target.value = '';
        if (!file) return;
        const bytes = await file.arrayBuffer();
        try { area.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { area.value = new TextDecoder('windows-1252').decode(bytes); }   // old seeder programs write Windows text
        source = file.name; err.hidden = true;
      } });
      const use = () => {
        try {
          const d = readPlotData(area.value, key, own);
          plotData = { columns: d.columns, plots: d.plots, rows: d.rows, cols: d.cols, source, layout: d.layout };
          sizes = d.sizes;
          lock(); update(); s.close();
          toast(tx`${d.count} plot${d.count === 1 ? '' : 's'} read: ${d.rows} rows x ${d.cols} columns.`);
        } catch (e) { err.textContent = e.message; err.hidden = false; }
      };
      const s = openSheet({ title: tx('Plot data'), body: [
        pick('data-layout', tx('Layout'), LAYOUTS.map((l) => [l.key, l.name]), key, (v) => { key = v; }), help, ownBox, area, err, fileIn,
        h('p', { class: 'muted' }, tx('In copied cells the bottom line is row 1 and the first column is column 1: the top line is the far end of the field.')) ],
      foot: [h('button', { class: 'btn', id: 'data-choose', onclick: () => fileIn.click() }, tx('Choose a file…')), h('button', { class: 'btn primary', id: 'data-use', onclick: use }, tx('Use this data'))] });
      draw();
      return s;
    }

    const formEl = h('div', { class: 'tb-form' },
      section(tx('Trial'), null, h('div', { class: 'tb-grid' }, input('name', tx('Name'), { mode: 'text', width: 'wide' }), seasonEl),
        segs(tx('Type'), [{ key: 'plot', label: tx('Plot trial') }, { key: 'spray', label: tx('Spray trial') }], () => form.kind, (k) => { form.kind = k; }, 'tb-kind'),
        h('div', { class: 'tb-grid' }, input('rows', tx('Rows'), { mode: 'numeric' }), input('cols', tx('Columns'), { mode: 'numeric' }))),
      section(tx('Sizes'), tx('Metres. One number, or a sequence that repeats, such as "8 4".'),
        h('div', { class: 'tb-grid' }, input('width', tx('Plot width'), { unit: 'm', help: SIZE_HELP }), input('length', tx('Plot length'), { unit: 'm', help: SIZE_HELP }),
          input('way', tx('Way between rows'), { unit: 'm', help: SIZE_HELP }), input('base', tx('Path between columns'), { unit: 'm', help: SIZE_HELP }),
          input('firstWay', tx('First line offset'), { unit: 'm', help: tx('Optional. Width of the way before row 1; it only moves where the guidance lines start.') }))),
      section(tx('Blocks and numbering'), tx('Rows per block adds a wider gap after each block. Numbers are shown in the drawing.'),
        h('div', { class: 'tb-grid' }, input('rowsPerBlock', tx('Rows per block'), { mode: 'numeric' }), input('blockGap', tx('Extra gap between blocks'), { unit: 'm' })),
        segs(tx('Numbering starts'), ['bl', 'br', 'tl', 'tr'].map((key) => ({ key, label: key === 'bl' ? tx('Row 1, column 1') : CORNER_NAMES[key] })), () => form.numbering.start, (k) => { form.numbering.start = k; }, 'tb-num-start'),
        segs(tx('Numbers run'), [{ key: 'rows', label: tx('Along rows') }, { key: 'columns', label: tx('Along columns') }], () => form.numbering.by, (k) => { form.numbering.by = k; }, 'tb-num-by'),
        segs(tx('Direction'), [{ key: 'no', label: tx('Always the same way') }, { key: 'yes', label: tx('Back and forth') }], () => (form.numbering.serpentine ? 'yes' : 'no'), (k) => { form.numbering.serpentine = k === 'yes'; }, 'tb-num-serp'),
        (() => {
          const first = h('input', { class: 'textfield', type: 'text', inputmode: 'numeric', value: form.numbering.first, id: 'tb-num-first', 'aria-label': tx('First number'), oninput: (e) => { form.numbering.first = e.target.value; update(); } });
          const stepEl = h('input', { class: 'textfield', type: 'text', inputmode: 'numeric', value: form.numbering.step, id: 'tb-num-step', 'aria-label': tx('Step'), oninput: (e) => { form.numbering.step = e.target.value; update(); } });
          return h('div', { class: 'tb-grid' }, h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, tx('First number')), first), h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, tx('Step')), stepEl));
        })()),
      section(tx('Machine'), tx('Guidance lines follow the passes of the machine.'), h('div', { class: 'seg' }, toggle('machine', tx('Plots follow a machine'))), machineBox, machineNote, fitBtn),
      section(tx('Maintenance lines'), tx('Extra lines beside the rows and columns, for mowing or spraying the ways.'), h('div', { class: 'seg' }, toggle('maint', tx('Maintenance lines'))), maintBox),
      sprayBox,
      section(tx('Ground control points'), tx('Points for the drone: one outside each corner, as far from both sides as set, and more along a side longer than the spacing.'), h('div', { class: 'seg' }, toggle('gcp', tx('GCPs around the plots'))), gcpBox),
      section(tx('Plot data'), tx('Optional. Labels and attributes for the plots, from a spreadsheet or a seeder file.'), dataStatus,
        h('div', { class: 'row' }, dataBtn, dataOff)));
    // a tractor from the list fills in the machine, and the way between rows when it has one
    const tractorSel = h('select', { class: 'textfield', id: 'tb-tractor', 'aria-label': tx('Tractor'), onchange: (e) => {
      const v = e.target.value;
      e.target.value = '';
      if (v === '+manage') { tractorsSheet().then(paintTractors); return; }
      const t = normalizeTractors(S().ws.tractors).find((x) => x.name === v);
      if (!t) return;
      const set = tractorForm(t);
      Object.assign(form, set);
      for (const [k, val] of Object.entries(set)) if (els[k]) els[k].el.value = val;
      $('#tb-machine', formEl)?.setAttribute('aria-pressed', 'true');
      update();
      toast(tx`${t.name}: working width ${t.width} m, ${t.sections} section${t.sections === 1 ? '' : 's'}${t.way != null ? tx`, way between rows ${t.way} m` : ''}.`);
    } });
    const paintTractors = () => {
      const list = normalizeTractors(S().ws.tractors);
      tractorSel.replaceChildren(h('option', { value: '' }, list.length ? tx('Fill in from a tractor…') : tx('No tractors yet')), ...list.map((t) => h('option', { value: t.name }, `${t.name} (${t.width} m${t.way != null ? tx`, way ${t.way} m` : ''})`)), h('option', { value: '+manage' }, tx('Manage tractors…')));
      tractorSel.value = '';
    };
    paintTractors();
    machineBox.before(h('label', { class: 'field tb-f wide', id: 'tb-tractor-field' }, h('span', { class: 'lab' }, tx('Tractor')), tractorSel));
    machineBox.append(input('machineName', tx('Machine name'), { mode: 'text', width: 'wide' }), input('machineWidth', tx('Working width'), { unit: 'm' }), input('sections', tx('Sections'), { mode: 'numeric' }));
    maintBox.append(input('maintDistance', tx('Distance to plots'), { unit: 'm' }), h('div', { class: 'seg wide' }, toggle('maintInside', tx('Also where the gap is narrower'))));
    gcpBox.append(input('gcpDistance', tx('Distance from the plots'), { unit: 'm' }), input('gcpSpacing', tx('Most between two GCPs'), { unit: 'm', help: tx('Empty or 0: the corners only') }));
    sprayBox.append(h('div', { class: 'tb-grid' }, input('runIn', tx('Run-in before row 1'), { unit: 'm' }), input('runOut', tx('Run-out after the last row'), { unit: 'm' }), input('lane', tx('Lane to plots'), { unit: 'm' })));

    // ---- the drawing: fills its box, and zooms and pans ----
    let lastBuilt = null, box = [600, 440];
    const view = { k: 1, x: 0, y: 0 };      // zoom factor and the top-left corner shown, in drawing units
    function showView() {
      const [w, hh] = box;
      view.k = Math.min(40, Math.max(1, view.k));
      view.x = Math.min(w - w / view.k, Math.max(0, view.x)); view.y = Math.min(hh - hh / view.k, Math.max(0, view.y));
      if (!waiting) waiting = requestAnimationFrame(paint);
      preview.style.touchAction = view.k > 1 ? 'none' : 'pan-y';
      preview.classList.toggle('zoomed', view.k > 1);
      fitView.disabled = view.k === 1;
      preview.dataset.zoom = view.k.toFixed(2);
    }
    // what the legend has switched off in the drawing; the design, the layers and the files do not know of it
    const shown = { guides: true, maint: true, gcps: true };
    let waiting = 0, zoomBox = [0, 0];
    let turned = false, turnedByHand = false;      // the drawing lies a quarter turn round: when that uses the space better, or as the button says
    /** Draw what the view shows: once a frame at most, so that a wheel or a pinch stays smooth. */
    function paint() {
      waiting = 0;
      if (lastBuilt) drawing.innerHTML = trialSvg(lastBuilt, { anchor: 'bl', width: box[0], height: box[1], keep: zoomBox, turned, view, ...shown });
    }
    function redraw() {
      if (!lastBuilt) return;
      const r = drawing.getBoundingClientRect();
      const z = $('.tb-zoom', preview)?.getBoundingClientRect();
      zoomBox = z?.width ? [z.width + 14, z.height + 14] : [0, 0];
      box = [Math.max(240, Math.round(r.width) || 600), Math.max(180, Math.round(r.height) || 440)];
      if (!turnedByHand) setTurned(turnsBetter(lastBuilt, ...box, turned));
      showView();
      cancelAnimationFrame(waiting);
      paint();
    }
    function setTurned(on) {
      if (on !== turned) { view.k = 1; view.x = 0; view.y = 0; }
      turned = on;
      turnView.setAttribute('aria-pressed', String(turned));
      preview.dataset.turned = String(turned);
    }
    /** Zoom by a factor, keeping the point at (px, py) of the box where it is. */
    function zoomBy(f, px = box[0] / 2, py = box[1] / 2) {
      const k = Math.min(40, Math.max(1, view.k * f)), ux = view.x + px / view.k, uy = view.y + py / view.k;
      view.k = k; view.x = ux - px / k; view.y = uy - py / k;
      showView();
    }
    const fitView = h('button', { class: 'btn small', id: 'tb-zoom-fit', 'aria-label': tx('Show the whole trial'), onclick: () => { view.k = 1; view.x = 0; view.y = 0; showView(); } }, tx('Fit'));
    const turnView = h('button', { class: 'btn small', id: 'tb-turn', 'aria-pressed': 'false', 'aria-label': tx('Turn the drawing a quarter turn'), title: tx('Turn the drawing a quarter turn. The trial itself does not turn.'), onclick: () => { turnedByHand = true; setTurned(!turned); redraw(); }, html: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>' });
    preview.append(h('div', { class: 'tb-zoom' }, turnView, h('button', { class: 'btn small', id: 'tb-zoom-in', 'aria-label': tx('Zoom in'), onclick: () => zoomBy(1.5) }, '+'),
      h('button', { class: 'btn small', id: 'tb-zoom-out', 'aria-label': tx('Zoom out'), onclick: () => zoomBy(1 / 1.5) }, '−'), fitView));
    const fingers = new Map();
    const at = (e) => { const r = drawing.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    drawing.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015)), ...at(e)); }, { passive: false });
    drawing.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, at(e)); if (view.k > 1 || fingers.size > 1) drawing.setPointerCapture(e.pointerId); });
    drawing.addEventListener('pointermove', (e) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const now = at(e);
      if (fingers.size === 1) { view.x -= (now[0] - was[0]) / view.k; view.y -= (now[1] - was[1]) / view.k; fingers.set(e.pointerId, now); showView(); return; }
      const other = [...fingers.entries()].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(was[0] - other[0], was[1] - other[1]), d1 = Math.hypot(now[0] - other[0], now[1] - other[1]);
      fingers.set(e.pointerId, now);
      if (d0 > 0 && d1 > 0) zoomBy(d1 / d0, (now[0] + other[0]) / 2, (now[1] + other[1]) / 2);
    });
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) drawing.addEventListener(type, (e) => fingers.delete(e.pointerId));
    drawing.addEventListener('dblclick', (e) => zoomBy(2, ...at(e)));
    const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { const r = drawing.getBoundingClientRect(); if (Math.abs(r.width - box[0]) > 2 || Math.abs(r.height - box[1]) > 2) redraw(); }) : null;

    function setForm(next, name) {
      form = next;
      view.k = 1;
      turnedByHand = false;
      current = name;
      for (const [key, { el }] of Object.entries(els)) el.value = form[key] ?? '';
      for (const key of ['machine', 'maint', 'maintInside', 'gcp']) $(`#tb-${key}`, formEl)?.setAttribute('aria-pressed', String(!!form[key]));
      $('#tb-num-first', formEl).value = form.numbering.first; $('#tb-num-step', formEl).value = form.numbering.step;
      for (const id of ['tb-kind', 'tb-num-start', 'tb-num-by', 'tb-num-serp']) {
        const value = { 'tb-kind': form.kind, 'tb-num-start': form.numbering.start, 'tb-num-by': form.numbering.by, 'tb-num-serp': form.numbering.serpentine ? 'yes' : 'no' }[id];
        for (const b of $(`#${id}`, formEl).children) b.setAttribute('aria-checked', String(b.dataset.key === value));
      }
      lock();
      update();
      drawGallery();
    }

    function drawGallery() {
      const list = allDesigns(), cats = [...new Set(list.map((d) => d.category || MY_DESIGNS))];
      gallery.replaceChildren(...(!editing && plotFields().length ? [h('button', { class: 'btn', id: 'tb-from-field', onclick: () => { sheet.close(); pickField(); } }, tx('From an imported field…'))] : []), ...cats.flatMap((cat) => [h('div', { class: 'tb-cat' }, tx(cat)), ...list.filter((d) => (d.category || MY_DESIGNS) === cat).map((d) =>
        h('div', { class: 'tb-card', 'aria-current': String(d.pattern.name === current) },
          h('button', { class: 'tb-pick', 'data-design': d.pattern.name, onclick: () => setForm({ ...formFromDesign(d), name: editing ? form.name : shownName(d) }, d.pattern.name) },
            h('div', { class: 'pname' }, shownName(d)), h('div', { class: 'psub' }, tx(d.description || '') || tx`${d.pattern.rows} x ${d.pattern.cols} plots`)),
          d.builtin ? null : h('button', { class: 'iconbtn', 'aria-label': tx`Delete the design ${d.pattern.name}`, onclick: async () => {
            if (!(await confirmSheet(tx('Delete this design?'), tx`"${d.pattern.name}" goes to the deleted designs, from where it can come back under Design files. Trials already placed keep theirs.`, tx('Delete')))) return;
            deleteDesign(d); drawGallery();
          } }, '✕')))]));
    }

    function update() {
      for (const { el, err } of Object.values(els)) { el.removeAttribute('aria-invalid'); err.hidden = true; }
      machineBox.hidden = !form.machine; maintBox.hidden = !form.maint; gcpBox.hidden = !form.gcp; sprayBox.hidden = form.kind !== 'spray';
      design = null; problem = null;
      let built = null;
      try {
        const d = { ...designFromForm(form), sizes };
        const problems = designProblems(d);
        if (problems.length) throw new TrialError(problems.join(' '));
        const p = effectivePattern(d);
        if (p.rows * p.cols > MAX_PLOTS) throw new TrialError(tx`A trial can have at most ${MAX_PLOTS.toLocaleString(locale('en-GB'))} plots.`);
        built = trialFromRecord(d, makeRecord({ zone: 25832, position: [500000, 6600000], ground: false }), { data: plotData });
        design = d;
        keepLast();
      } catch (e) {
        problem = e.message;
        if (e.field && els[e.field]) { els[e.field].el.setAttribute('aria-invalid', 'true'); els[e.field].err.textContent = e.message; els[e.field].err.hidden = false; }
      }
      message.hidden = !problem; message.textContent = problem || '';
      const need = design ? machineWidthMismatch(design.pattern) : null;
      machineNote.textContent = need === null ? '' : tx`The plot width does not fit the machine: ${valuesToText(design.pattern.machine_pattern.working_width)} m in ${design.pattern.machine_pattern.section_count} section(s) needs ${valuesToText(need)} m plots.`;
      fitBtn.hidden = need === null;
      if (built) {
        lastBuilt = built;
        redraw();
        const nGcp = trialGcps(built).length;
        summary.textContent = trialSummary(built) + (nGcp ? ' · ' + tx`${nGcp} GCP${nGcp === 1 ? '' : 's'}` : '');
        const maint = built.lineTypes.some((k) => k.startsWith('maintenance'));
        legend.replaceChildren(...[['tp-plot' + (built.spray ? ' tp-spray' : ''), tx('Plots')], built.lines.length ? ['tp-guide', tx('Guidance lines'), 'guides'] : null, maint ? ['tp-maint', tx('Maintenance lines'), 'maint'] : null, built.points.length ? ['tp-point', tx('Lane points')] : null, nGcp ? ['tp-gcp', tx('Ground control points, 50 × 50 cm'), 'gcps'] : null, ['tp-anchor', tx('Row 1, column 1')]]
          .filter(Boolean).map(([cls, label, key]) => h(key ? 'button' : 'span', { class: 'tb-key', ...(key ? { 'data-shows': key, 'aria-pressed': String(shown[key]), title: tx('Show or hide in this drawing only'), onclick: (e) => { shown[key] = !shown[key]; e.currentTarget.setAttribute('aria-pressed', String(shown[key])); paint(); } } : {}) }, h('span', { html: `<svg viewBox="0 0 22 14" width="22" height="14" aria-hidden="true">${cls.startsWith('tp-plot') ? `<rect class="${cls}" x="2" y="1" width="18" height="12"/>` : cls === 'tp-point' ? '<circle class="tp-point" cx="11" cy="7" r="3.5"/>' : cls === 'tp-gcp' ? '<g class="tp-gcp"><path class="tp-gcpwhite" d="M6 2H16V12H6Z"/><path class="tp-gcpdark" d="M6 2H11V7H6ZM11 7H16V12H11Z"/></g>' : cls === 'tp-anchor' ? '<circle class="tp-anchor" cx="11" cy="7" r="5"/>' : `<line class="${cls}" x1="1" y1="7" x2="21" y2="7"/>`}</svg>` }), label)));
      }
      for (const b of [placeBtn, saveBtn]) b.disabled = !design;
    }

    async function saveDesign() {
      if (!design) return;
      const name = await nameSheet(tx('Save this design as'), form.name || design.pattern.name);
      if (!name) return;
      const cats = [...new Set(mine().map((d) => d.category || MY_DESIGNS))];
      let category = MY_DESIGNS;
      if (cats.length) {
        const key = await ask(tx('Category'), [...new Set([MY_DESIGNS, ...cats])].map((c) => ({ key: c, label: tx(c) })).concat([{ key: '+new', label: tx('New category…') }]));
        if (!key) return;
        category = key === '+new' ? (await nameSheet(tx('New category'), '')) || MY_DESIGNS : key;
      } else {
        category = (await nameSheet(tx('Category'), tx(MY_DESIGNS))) || MY_DESIGNS;
      }
      const entry = { ...design, sizes: null, pattern: { ...design.pattern, name }, category, description: '' };
      setMine([...mine().filter((d) => d.pattern.name !== name), entry]);
      current = name;
      drawGallery();
      toast(tx`Saved the design "${name}".`);
    }

    /** A name no other layer has: the name of the first starter design ("Default") becomes "Trial 1", a name that is taken gets the next number. */
    function newTrialName(typed) {
      const taken = new Set(Object.values(S().ws.fields).map((x) => x.name));
      const starter = typed === STARTER_DESIGNS[0].pattern.name || typed === tx(STARTER_DESIGNS[0].pattern.name);
      if (!starter && !taken.has(typed)) return typed;
      const base = starter ? tx('Trial') : typed;
      for (let n = starter ? 1 : 2; ; n++) if (!taken.has(`${base} ${n}`)) return `${base} ${n}`;
    }

    async function place() {
      if (!design) return;
      if (editing) {
        const name = form.name.trim() || editing.name;
        if (change(fieldId, (ws) => T.editTrial(name !== editing.name ? T.renameTrial(ws, fieldId, name) : ws, fieldId, { design, data: plotData || { columns: [], plots: {} } }, logged('Design changed')))) { sheet.close(); toast(tx`"${name}" was changed and stays at its anchor corner (${ANCHOR_NAMES[editing.trial.record.corner]}). Undo brings the earlier design back.`); }
        return;
      }
      const name = newTrialName(form.name.trim() || design.pattern.name), zone = S().ws.zone || 25832;
      let made;
      // a new trial lies the way the last one placed in this zone does: fields of a farm mostly share a direction
      const like = T.pastBearings(S().ws, zone)[0];
      try { made = T.newTrialField(name, { design, data: plotData, record: T.recordAtCenter(design, zone, mapview.viewCenter(), true, like ? like.bearing : 90) }); } catch (e) { toast(e.message, 'bad'); return; }
      sheet.close();
      const to = seasonSel.value !== '+new' && S().ws.groups.some((x) => x.id === seasonSel.value) ? seasonSel.value : null;
      const g = await app.addFieldsToGroup([made], NEW_SEASON, false, to);
      if (!g) return;
      toast(tx`"${name}" is on the map in "${g.name}"${like ? tx`, turned like "${like.name}" (${like.bearing}°)` : ''}. Drag it into place, or type its position.`);
      positionSheet(made.field.id, true);
    }

    const fileIn = h('input', { type: 'file', accept: '.json', hidden: true, id: 'tb-file', onchange: async (e) => {
      const file = e.target.files[0]; e.target.value = '';
      if (!file) return;
      try {
        const got = parseDesigns(await file.text());
        setMine([...mine().filter((d) => !got.some((x) => x.pattern.name === d.pattern.name)), ...got.map((d) => ({ ...normalizeDesign(d), category: d.category || MY_DESIGNS, description: d.description }))]);
        drawGallery();
        toast(tx`${got.length} design${got.length === 1 ? '' : 's'} read from ${file.name}.`);
      } catch (ex) { toast(`${file.name}: ${ex.message}`, 'bad'); }
    } });
    const placeLabel = () => (editing ? tx('Apply to the trial') : tx`Place in ${seasonSel.value === '+new' ? tx`new "${NEW_SEASON}"` : tx`"${S().ws.groups.find((g) => g.id === seasonSel.value)?.name || NEW_SEASON}"`}`);
    const placeBtn = h('button', { class: 'btn primary', id: 'tb-place', onclick: place }, placeLabel());
    if (seasonSel) seasonSel.onchange = () => { placeBtn.textContent = placeLabel(); };
    const saveBtn = h('button', { class: 'btn', id: 'tb-save', onclick: saveDesign }, tx('Save design…'));
    const moreBtn = h('button', { class: 'btn', id: 'tb-more', onclick: async () => {
      const key = await ask(tx('Design files'), [{ key: 'open', label: tx('Read designs from a file…'), sub: tx('A trial design file from this app or from MGIS2X Manager') },
        ...(mine().length ? [{ key: 'save', label: tx('Save the designs as a file'), sub: tx`${mine().length} design${mine().length === 1 ? '' : 's'}` }] : []),
        ...(S().ws.designBin?.length ? [{ key: 'bin', label: tx`Deleted designs (${S().ws.designBin.length})…`, sub: tx('Bring a deleted design back') }] : [])]);
      if (key === 'open') fileIn.click();
      else if (key === 'save') download(`trial-designs_${timeStamp(new Date())}.json`, serializeDesigns(mine()), 'application/json');
      else if (key === 'bin') {
        const name = await ask(tx('Deleted designs'), S().ws.designBin.map((d) => ({ key: d.pattern.name, label: d.pattern.name, sub: tx`Deleted ${d.deleted ? d.deleted.slice(0, 16).replace('T', ' ') : ''}. ${tx(d.category || MY_DESIGNS)}` })));
        if (name) { restoreDesign(name); drawGallery(); toast(tx`"${name}" is back among the designs.`); }
      }
    } }, tx('Design files…'));
    const pickBtn = h('button', { class: 'btn tb-pickbtn', id: 'tb-pick', onclick: () => chooseFrom({ title: tx('Designs'), options: allDesigns().map((d) => ({ key: d.pattern.name, label: shownName(d), sub: `${tx(d.category || MY_DESIGNS)}. ${tx(d.description || '')}` })), value: current,
      onPick: (key) => { const d = allDesigns().find((x) => x.pattern.name === key); if (d) setForm({ ...formFromDesign(d), name: editing ? form.name : shownName(d) }, key); } }) }, tx('Start from a design…'));

    // the same button as on top of the designs, for a narrow screen where those are behind a button
    const fieldBtn = !editing && plotFields().length ? h('button', { class: 'btn tb-pickbtn', id: 'tb-from-field-small', onclick: () => { sheet.close(); pickField(); } }, tx('From an imported field…')) : null;

    const sheet = openSheet({ title: editing ? tx`Design of ${editing.name}` : tx('New trial'),
      body: h('div', { class: 'tb' }, gallery, h('div', { class: 'tb-mid' }, pickBtn, fieldBtn, preview, legend, summary, message), formEl, fileIn),
      foot: [moreBtn, saveBtn, placeBtn] });
    sheet.el.classList.add('wide');
    watcher?.observe(drawing);
    drawGallery();
    lock();
    update();
    return sheet;
  }

  // ---- position -------------------------------------------------------------------------------------------

  let active = null;     // the open position sheet: {moveBy, turnBy, setCorner, live, close}

  function positionSheet(fieldId, fresh = false) {
    active?.close();
    labelling?.close();
    let sheet = null, corner = S().ws.fields[fieldId]?.trial.record.corner || 'bl';
    const opened = S().ws.fields[fieldId]?.trial.record;
    const state = () => {
      const f = S().ws.fields[fieldId];
      if (!f) return null;
      const tr = f.trial, rec = corner === tr.record.corner ? tr.record : recordAtCorner(tr.design, tr.record, corner);
      return { f, tr, rec, final: tr.record.final };
    };
    const apply = (patch, what, merge = false) => {
      const st = state();
      if (!st || st.final) return;
      if (change(fieldId, (ws) => T.editTrial(ws, fieldId, { record: { ...st.rec, ...patch } }, what, new Date(), merge))) draw();
    };
    const moveBy = (dx, dy, what = logged('Moved'), merge = false) => { const st = state(); if (st) apply({ origin_e_mm: st.rec.origin_e_mm + Math.round(dx * 1000), origin_n_mm: st.rec.origin_n_mm + Math.round(dy * 1000) }, what, merge); };
    /** Turn clockwise by degrees around the chosen corner, which stays where it is. */
    const turnBy = (by, what = logged`Turned ${by > 0 ? '+' : ''}${Math.round(by * 1000) / 1000}° around the ${corner} corner`, merge = false) => {
      const st = state();
      if (st) apply({ bearing_udeg: (((st.rec.bearing_udeg + Math.round(by * 1e6)) % 360000000) + 360000000) % 360000000 }, what, merge);
    };
    // ---- move along the trial's own sides, turn around a corner, its middle or a tapped point ----
    let step = 1, turnStep = 1, around = 'corner';     // around: 'corner' | 'centre' | [e, n] tapped on the map
    const axes = () => { const st = state(); return st ? axesOf(corners(trialFromRecord(st.tr.design, st.rec, { lines: false }))) : null; };
    const moveOwn = (along, across, merge = false) => {
      const a = axes();
      if (a) moveBy(a.along[0] * along + a.across[0] * across, a.along[1] * along + a.across[1] * across, logged`Moved ${along ? logged`${along} m along the rows` : ''}${along && across ? ', ' : ''}${across ? logged`${across} m across` : ''}`, merge);
    };
    /** Turn clockwise by degrees around the chosen point: the marked corner, the middle, or a point tapped on the map. */
    const turnAround = (by, merge = false) => {
      if (around === 'corner') { turnBy(by, undefined, merge); return; }
      const st = state(), a = axes();
      if (!st || !a) return;
      const pv = around === 'centre' ? a.centre : around, now = [st.rec.origin_e_mm / 1000, st.rec.origin_n_mm / 1000], to = turnPoint(now, pv, by);
      apply({ origin_e_mm: Math.round(to[0] * 1000), origin_n_mm: Math.round(to[1] * 1000), bearing_udeg: (((st.rec.bearing_udeg + Math.round(by * 1e6)) % 360000000) + 360000000) % 360000000 },
        logged`Turned ${by > 0 ? '+' : ''}${Math.round(by * 1000) / 1000}° around ${around === 'centre' ? logged('the middle') : logged('a point on the map')}`, merge);
    };
    const number = (t) => { const v = Number(String(t).trim().replace(',', '.')); return String(t).trim() && Number.isFinite(v) ? v : null; };
    function moveTurnBox(st) {
      const off = st.final;
      const chips = (id, label, list, cur, set, unit) => h('div', { class: 'mt-steps' }, h('span', { class: 'lab' }, label), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id },
        list.map((v) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(v === cur), 'data-key': String(v), onclick: () => { set(v); draw(); } }, `${v} ${unit}`))));
      const arrow = (id, path, tip, along, across) => h('button', { class: 'btn mt-arrow', id, title: tip, 'aria-label': tip, disabled: off, onclick: () => moveOwn(along * step, across * step) },
        h('span', { class: 'mt-ico', 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24"><path d="${path}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>` }));
      const bearing = st.rec.bearing_udeg / 1e6;
      // the dial: the line points the way the rows run; drag the knob round to turn, let go to place
      const R = 52, C = 64, knob = (deg) => [C + R * Math.sin((deg * Math.PI) / 180), C - R * Math.cos((deg * Math.PI) / 180)];
      const [kx, ky] = knob(bearing);
      const ticks = Array.from({ length: 24 }, (_, i) => { const a = i * 15, [x1, y1] = [C + 46 * Math.sin((a * Math.PI) / 180), C - 46 * Math.cos((a * Math.PI) / 180)], [x2, y2] = [C + (i % 6 ? 50 : 42) * Math.sin((a * Math.PI) / 180), C - (i % 6 ? 50 : 42) * Math.cos((a * Math.PI) / 180)]; return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" />`; }).join('');
      const dial = h('div', { class: 'mt-dial', id: 'mt-dial', role: 'slider', tabindex: off ? '-1' : '0', 'aria-label': tx('Turn: drag the knob round'), 'aria-valuemin': '0', 'aria-valuemax': '360', 'aria-valuenow': bearing.toFixed(1),
        title: tx('Drag the knob round to turn the trial; let go to place it. Arrow keys turn by the step.'),
        html: `<svg viewBox="0 0 128 128" aria-hidden="true"><circle cx="${C}" cy="${C}" r="${R}" class="ring"/><g class="ticks">${ticks}</g><text x="${C}" y="14" class="north">N</text><line x1="${C}" y1="${C}" x2="${kx}" y2="${ky}" class="hand"/><circle cx="${kx}" cy="${ky}" r="9" class="knob"/><text x="${C}" y="${C + 28}" class="deg">${bearing.toFixed(1)}°</text></svg>` });
      if (!off) {
        let drag = null;
        const angleAt = (e) => { const r = dial.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2; return ((Math.atan2(x, -y) * 180) / Math.PI + 360) % 360; };
        const shown = (deg) => { const svg = dial.querySelector('svg'), [x, y] = knob(deg); svg.querySelector('.hand').setAttribute('x2', x); svg.querySelector('.hand').setAttribute('y2', y); svg.querySelector('.knob').setAttribute('cx', x); svg.querySelector('.knob').setAttribute('cy', y); svg.querySelector('.deg').textContent = `${deg.toFixed(1)}°`; };
        const snapTo = (deg) => (turnStep >= 1 ? Math.round(deg / turnStep) * turnStep : Math.round(deg * 10) / 10);
        dial.addEventListener('pointerdown', (e) => { e.preventDefault(); dial.setPointerCapture(e.pointerId); drag = { from: bearing, start: angleAt(e), to: bearing }; });
        dial.addEventListener('pointermove', (e) => { if (!drag) return; let d = angleAt(e) - drag.start; d = ((d + 540) % 360) - 180; drag.to = (drag.from + snapTo(d) + 360) % 360; shown(drag.to); live.hidden = false; live.textContent = tx`Turning ${Math.abs(snapTo(d)).toFixed(1)}° ${d < 0 ? 'anticlockwise' : 'clockwise'}; let go to place it`; });
        const end = () => { if (!drag) return; const d = ((drag.to - drag.from + 540) % 360) - 180; drag = null; live.hidden = true; if (Math.abs(d) > 1e-6) turnAround(d); };
        dial.addEventListener('pointerup', end);
        dial.addEventListener('pointercancel', () => { drag = null; shown(bearing); live.hidden = true; });
        dial.addEventListener('keydown', (e) => { const k = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]; if (k) { e.preventDefault(); e.stopPropagation(); turnAround(k * turnStep); } });
      }
      const typedMove = { along: '', across: '' }, typedTurn = { by: '' };
      const errMove = h('div', { class: 'tb-err', hidden: true, id: 'mt-move-err' }), errTurn = h('div', { class: 'tb-err', hidden: true, id: 'mt-turn-err' });
      const inp = (id, label, obj, key) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label), h('input', { class: 'textfield', type: 'text', inputmode: 'decimal', id, disabled: off, placeholder: '0', oninput: (e) => { obj[key] = e.target.value; } }));
      const pivotChoices = [['corner', tx('The pink corner')], ['centre', tx('The middle')], ['point', Array.isArray(around) ? tx('The point you tapped') : tx('A point on the map…')]];
      // the Move tab holds the pad, the dial and their steps; the typed moves and turns go to the Exact tab
      const main = h('div', { class: 'mt-box', id: 'mt-box' },
        h('div', { class: 'mt-row' },
          h('div', { class: 'mt-pad', role: 'group', 'aria-label': tx('Move along the trial\'s own sides') },
            h('span'), arrow('mt-up', 'M12 19V5M6 11l6-6 6 6', tx`Move ${step} m across the rows, away from row 1`, 0, 1), h('span'),
            arrow('mt-left', 'M19 12H5M11 6l-6 6 6 6', tx`Move ${step} m along the rows, back towards column 1`, -1, 0), h('div', { class: 'mt-mid', 'aria-hidden': 'true' }, `${step} m`), arrow('mt-right', 'M5 12h14M13 6l6 6-6 6', tx`Move ${step} m along the rows, forward`, 1, 0),
            h('span'), arrow('mt-down', 'M12 5v14M6 13l6 6 6-6', tx`Move ${step} m across the rows, towards row 1`, 0, -1), h('span')),
          dial),
        chips('mt-step', tx('Move step'), [0.1, 0.5, 1, 5, 10], step, (v) => { step = v; }, 'm'),
        chips('mt-turnstep', tx('Turn step'), [0.1, 1, 5, 15, 90], turnStep, (v) => { turnStep = v; }, '°'),
        h('div', { class: 'row mt-turns' },
          h('button', { class: 'btn', id: 'mt-ccw', disabled: off, title: tx`Turn ${turnStep}° anticlockwise`, onclick: () => turnAround(-turnStep) }, `⟲ ${turnStep}°`),
          h('button', { class: 'btn', id: 'mt-cw', disabled: off, title: tx`Turn ${turnStep}° clockwise`, onclick: () => turnAround(turnStep) }, `⟳ ${turnStep}°`)),
        h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Turn around')), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Turn around'), id: 'mt-around' },
          pivotChoices.map(([k, text]) => h('button', { class: 'chip', role: 'radio', 'data-key': k, 'aria-checked': String(k === 'point' ? Array.isArray(around) : around === k), disabled: off || (k === 'point' && st.rec.zone !== mapview.getZone()),
            onclick: async () => {
              if (k !== 'point') { around = k; draw(); return; }
              const at = await (app.pickPoint ? app.pickPoint(tx('Tap the point the trial should turn around.'), true) : null);
              if (at) around = at;
              draw();
            } }, text)))),
        h('p', { class: 'muted mt-note' }, tx('The arrows move the trial along its own rows and across them, whatever way it lies. The dial turns it.')));
      const typed = h('div', { class: 'mt-box', id: 'mt-typedbox' }, h('h3', {}, tx('Move or turn by a typed amount')),
        h('div', { class: 'tb-grid mt-typed' }, inp('mt-along', tx('Along the rows (m)'), typedMove, 'along'), inp('mt-across', tx('Across the rows (m)'), typedMove, 'across'),
          h('button', { class: 'btn', id: 'mt-move', disabled: off, onclick: () => {
            const a = number(typedMove.along || '0'), b = number(typedMove.across || '0');
            errMove.hidden = a !== null && b !== null;
            if (a === null || b === null) { errMove.textContent = tx('Type numbers of metres, such as 2 or -0.5.'); return; }
            if (a || b) moveOwn(a, b);
          } }, tx('Move')), errMove),
        h('div', { class: 'tb-grid mt-typed' }, inp('mt-by', tx('Turn by (°, + is clockwise)'), typedTurn, 'by'),
          h('button', { class: 'btn', id: 'mt-turn', disabled: off, onclick: () => {
            const v = number(typedTurn.by);
            errTurn.hidden = v !== null;
            if (v === null) { errTurn.textContent = tx('Type a number of degrees, such as 2.5 or -90.'); return; }
            if (v) turnAround(v);
          } }, tx('Turn')), errTurn));
      return { main, typed };
    }
    const live = h('p', { class: 'note', id: 'pos-live', hidden: true });
    /** How much of the map this sheet hides: [top, right, bottom, left] in pixels. */
    function cover() {
      const m = mapview.map.getTargetElement().getBoundingClientRect(), r = sheet.el.getBoundingClientRect();
      if (r.width >= m.width * 0.8) return [0, 0, Math.max(0, m.bottom - Math.max(r.top, m.top)), 0];        // across the bottom, as on a phone
      return [0, 0, 0, Math.max(0, r.right - m.left)];
    }
    const zoomTo = (animate = true) => mapview.fit(mapview.fieldExtent(fieldId), animate, cover());
    /** Bring the trial into the part of the map this sheet leaves free, when a corner is hidden or off the map. */
    function bringIntoView() {
      const f = mapview.debug().frame;
      if (!f) return;
      const m = mapview.map.getTargetElement().getBoundingClientRect(), [, , bottom, left] = cover();
      const hidden = Object.values(f.corners).some((c) => { const p = mapview.map.getPixelFromCoordinate(c); return !p || p[0] < left + 12 || p[0] > m.width - 12 || p[1] < 12 || p[1] > m.height - bottom - 12; });
      if (hidden) zoomTo();
    }
    /** Where the tractor starts, in the trial's own directions from its row 1, column 1 corner: the A end of the first AB line and a short way towards B. */
    function startOf(t) {
      const c = corners(t), u = axesOf(c), rel = (p) => [(p[0] - c.bl[0]) * u.along[0] + (p[1] - c.bl[1]) * u.along[1], (p[0] - c.bl[0]) * u.across[0] + (p[1] - c.bl[1]) * u.across[1]];
      const line = t.lines?.[0]?.coords;
      const [A, B] = line && line.length >= 2 ? [line[0], line.at(-1)] : [c.bl, c.tl];
      const a = rel(A), b = rel(B), k = 0.3;
      return { a, b: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] };
    }
    function showFrame(st) {
      if (!st || st.rec.zone !== mapview.getZone()) { mapview.setFrame(null); return; }
      try {
        const t = trialFromRecord(st.tr.design, st.tr.record);
        const turnAt = Array.isArray(around) ? { at: around, text: tx('Turns here') } : around === 'centre' ? { at: axesOf(corners(t)).centre, text: tx('Turns here') } : null;
        mapview.setFrame({ fieldId, corners: corners(t), pivot: corner, locked: st.final, start: startOf(t), turnAt });
      } catch { mapview.setFrame(null); }
    }
    // ---- along lines ----
    const placed = (res, what, merge) => {
      const st = state();
      if (!st || st.final) return;
      corner = res.corner;     // the corner that was placed is the marked one now
      const record = makeRecord({ zone: st.tr.record.zone, corner: res.corner, position: res.position, angle: res.angle, ground: st.tr.record.ground, note: st.tr.record.note });
      if (change(fieldId, (ws) => T.editTrial(ws, fieldId, { record }, what, new Date(), merge))) draw();
    };
    async function alignOne() {
      const line = await app.pickLine(tx('Tap the line, or the side of a field, the trial should lie along.'), { edges: true, except: fieldId });
      const st = state();
      if (!line || !st) return;
      const t0 = trialFromRecord(st.tr.design, st.tr.record, { lines: false }), was = corners(t0);
      const opt = { edge: 'bottom', flip: false, start: 'line', offset: '0' };
      const err = h('div', { class: 'tb-err', hidden: true });
      const run = (merge = true) => {
        const offset = Number(String(opt.offset).trim().replace(',', '.') || 0);
        err.hidden = Number.isFinite(offset);
        if (!Number.isFinite(offset)) { err.textContent = tx('Type a number of metres.'); return; }
        try { placed(alignToLine(t0, line, { edge: opt.edge, flip: opt.flip, offset, start: opt.start === 'here' ? was[EDGES[opt.edge][0]] : null }), logged('Laid along a line'), merge); } catch (e) { toast(e.message, 'bad'); }
      };
      const radio = (label, id, options, key) => {
        const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id });
        const paint = () => wrap.replaceChildren(...options.map(([k, text]) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(opt[key] === k), 'data-key': String(k), onclick: () => { opt[key] = k; paint(); run(); } }, text)));
        paint();
        return h('div', { class: 'field' }, h('div', { class: 'lab' }, label), wrap);
      };
      const s = openSheet({ title: tx('Along the line'), body: [
        radio(tx('Which edge of the trial lies on the line'), 'al-edge', [['bottom', tx('Bottom (row 1)')], ['left', tx('Left (column 1)')], ['top', tx('Top')], ['right', tx('Right')]], 'edge'),
        radio(tx('Side of the line'), 'al-flip', [[false, tx('This side')], [true, tx('The other side')]], 'flip'),
        radio(tx('Along the line, the trial starts'), 'al-start', [['line', tx('At the start of the line')], ['here', tx('Nearest to where it was')]], 'start'),
        h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, tx('Distance from the line (m)')), h('input', { class: 'textfield', type: 'text', inputmode: 'decimal', id: 'al-offset', value: opt.offset, oninput: (e) => { opt.offset = e.target.value; run(); } }), err),
        h('p', { class: 'muted' }, tx('The trial moves as you choose. Undo brings it back.')) ],
      foot: [h('button', { class: 'btn primary', id: 'al-done', onclick: () => s.close() }, tx('Done'))] });
      s.el.classList.add('side');
      run(false);
    }
    /** Turn the trial where it is until an edge runs parallel to a line or a side of a field, around the marked corner or its middle. */
    async function turnAlong() {
      const line = await app.pickLine(tx('Tap a line, or a side of a field: the trial turns where it is until it runs parallel to it.'), { edges: true, except: fieldId });
      const st = state();
      if (!line || !st) return;
      const t0 = trialFromRecord(st.tr.design, st.tr.record, { lines: false });
      const opt = { edge: 'bottom', pivot: 'corner', corner };
      const run = (merge = true) => { try { placed(turnParallel(t0, line, { edge: opt.edge, corner: opt.corner, pivot: opt.pivot }), logged('Turned parallel to a line'), merge); } catch (e) { toast(e.message, 'bad'); } };
      const radio = (label, id, options, key) => {
        const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id });
        const paint = () => wrap.replaceChildren(...options.map(([k, text]) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(opt[key] === k), 'data-key': String(k), onclick: () => { opt[key] = k; paint(); run(); } }, text)));
        paint();
        return h('div', { class: 'field' }, h('div', { class: 'lab' }, label), wrap);
      };
      const s = openSheet({ title: tx('Parallel, in place'), body: [
        radio(tx('Which edge runs parallel'), 'tp-edge', [['bottom', tx('The rows')], ['left', tx('The columns')]], 'edge'),
        radio(tx('Turns around'), 'tp-pivot', [['corner', tx('A corner')], ['middle', tx('Its middle')]], 'pivot'),
        radio(tx('The corner that stays put'), 'tp-corner', CORNERS.map((c) => [c, CORNER_NAMES[c]]), 'corner'),
        h('p', { class: 'muted' }, tx('The trial only turns; it does not move to the line. The pink corner on the map stays put, and the green Start shows where driving begins. Undo brings it back.')) ],
      foot: [h('button', { class: 'btn primary', id: 'tp-done', onclick: () => s.close() }, tx('Done'))] });
      s.el.classList.add('side');
      run(false);
    }
    /** Lay the trial into the corner of two lines or field sides, with the corner of the trial the user picks (the start, by default) where they meet. */
    async function alignTwo() {
      const first = await app.pickLine(tx('Tap the first line, or a side of a field.'), { edges: true, except: fieldId });
      if (!first) return;
      const second = await app.pickLine(tx('Tap the second line or side: a corner of the trial goes where the two meet.'), { edges: true, except: fieldId });
      const st = state();
      if (!second || !st) return;
      const t0 = trialFromRecord(st.tr.design, st.tr.record, { lines: false }), c = corners(t0), mid = [(c.bl[0] + c.tr[0]) / 2, (c.bl[1] + c.tr[1]) / 2];
      const opt = { corner: 'bl' };
      const note = h('p', { class: 'muted', id: 'a2-note', 'aria-live': 'polite' });
      const run = (merge = true) => {
        try {
          const res = alignToTwoLines(t0, first, second, mid, opt.corner);
          placed(res, logged('Laid into the corner of two lines'), merge);
          note.textContent = tx`The rows run along the ${res.rowsAlong === 1 ? 'first' : 'second'} line.${res.skew > 0.05 ? tx` The lines are ${res.skew.toFixed(2)}° off a right angle, so the trial follows that line.` : ''}`;
        } catch (e) { toast(e.message, 'bad'); }
      };
      const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Corner of the trial where the lines meet'), id: 'a2-corner' });
      const paint = () => wrap.replaceChildren(...CORNERS.map((k) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(opt.corner === k), 'data-key': k, onclick: () => { opt.corner = k; paint(); run(); } }, CORNER_NAMES[k])));
      paint();
      const s = openSheet({ title: tx('Into the corner'), body: [
        h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Which corner of the trial goes where the lines meet')), wrap),
        note,
        h('p', { class: 'muted' }, tx('Row 1, column 1 is where the tractor starts (the green Start on the map). Put it in the corner you can drive in from. Undo brings the trial back.')) ],
      foot: [h('button', { class: 'btn primary', id: 'a2-done', onclick: () => s.close() }, tx('Done'))] });
      s.el.classList.add('side');
      run(false);
    }

    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable], .mt-dial') || e.metaKey) return;
      if (e.key === 'Escape') { if (mapview.cancelDrag()) { e.preventDefault(); e.stopPropagation(); live.hidden = true; } return; }
      const st = state();
      if (!st || st.final || topSheet() !== sheet) return;
      const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      const turn = e.key === '[' || e.code === 'Comma' ? -1 : e.key === ']' || e.code === 'Period' ? 1 : 0;
      if (!arrow && !turn) return;
      if (e.ctrlKey && !(e.key === '[' || e.key === ']')) return;       // AltGr, which some keyboards need for a bracket, reads as Ctrl+Alt
      const step = e.shiftKey ? 10 : e.altKey && !e.ctrlKey ? 0.1 : 1;
      e.preventDefault(); e.stopPropagation();
      if (arrow) moveBy(arrow[0] * step, arrow[1] * step, logged('Nudged'), true); else turnBy(turn * step, tx('Nudged'), true);
    };
    /** The trial as it lies on the map, small: its four corners to tap, the marked one pink, the start green with A. */
    function cornerDiagram(t, marked, pick) {
      const c = corners(t), st = startOf(t), u = axesOf(c);
      const pts = CORNERS.map((k) => [c[k][0], -c[k][1]]), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const W = 150, H = 120, pad = 18, k = Math.min((W - 2 * pad) / (Math.max(...xs) - Math.min(...xs) || 1), (H - 2 * pad) / (Math.max(...ys) - Math.min(...ys) || 1));
      const ox = (W - k * (Math.max(...xs) - Math.min(...xs))) / 2 - k * Math.min(...xs), oy = (H - k * (Math.max(...ys) - Math.min(...ys))) / 2 - k * Math.min(...ys);
      const P = ([x, y]) => [ox + k * x, oy + k * -y].map((v) => Math.round(v * 10) / 10);
      const at = ([a, b]) => P([c.bl[0] + u.along[0] * a + u.across[0] * b, c.bl[1] + u.along[1] * a + u.across[1] * b]);
      const [ax, ay] = at(st.a), [bx, by] = at(st.b);
      const ring = CORNERS.map((q) => P(c[q]).join(',')).join(' ');
      const dots = CORNERS.map((q) => { const [x, y] = P(c[q]); return `<g class="cd-corner${q === marked ? ' on' : ''}" data-corner="${q}"><circle cx="${x}" cy="${y}" r="13" class="hit"/><circle cx="${x}" cy="${y}" r="${q === marked ? 8 : 6}" class="dot"/></g>`; }).join('');
      const el = h('div', { class: 'cornerdiagram', id: 'pos-diagram', title: tx('Tap a corner to mark it'), html: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${tx`The trial as it lies on the map; the pink corner is marked, the green A is the start`}"><text x="${W - 10}" y="14" class="cd-n">N</text><path d="M${W - 13} 22 L${W - 10} 17 L${W - 7} 22" class="cd-narrow"/><polygon points="${ring}" class="cd-shape"/><line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" class="cd-drive"/>${dots}<circle cx="${ax}" cy="${ay}" r="7" class="cd-start"/><text x="${ax}" y="${ay + 3.5}" class="cd-a">A</text></svg>` });
      el.addEventListener('click', (e) => { const g = e.target.closest?.('[data-corner]'); if (g) pick(g.dataset.corner); });
      return el;
    }
    let tab = 'move', showProblems = false, howOpen = !howtoSeen;
    howtoSeen = true;
    const footUndo = h('button', { class: 'btn', id: 'pos-undo', onclick: () => { if (change(fieldId, (ws) => T.undoTrial(ws, fieldId))) draw(); } }, tx('Undo'));
    const footRedo = h('button', { class: 'btn', id: 'pos-redo', onclick: () => { if (change(fieldId, (ws) => T.redoTrial(ws, fieldId))) draw(); } }, tx('Redo'));
    const footRevert = h('button', { class: 'btn', id: 'pos-revert', title: tx('Back to where the trial was when this sheet opened'), onclick: () => { if (change(fieldId, (ws) => T.editTrial(ws, fieldId, { record: { ...opened, final: false } }, logged('Back to the position before')))) { corner = opened.corner; draw(); } } }, tx('Cancel changes'));
    const footZoom = h('button', { class: 'btn', id: 'pos-zoom', onclick: () => zoomTo() }, tx('Zoom to'));
    const draw = () => {
      const st = state();
      if (!st) { sheet?.close(); return; }
      const { f, tr, rec, final } = st;
      const field = (id, label, value, parse, what) => {
        const err = h('div', { class: 'tb-err', hidden: true });
        const el = h('input', { class: 'textfield', type: 'text', inputmode: 'decimal', value, id, 'aria-label': label, disabled: final, onchange: (e) => {
          const t = e.target.value.trim().replace(',', '.');
          if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(t)) { err.textContent = tx('Type a number.'); err.hidden = false; el.setAttribute('aria-invalid', 'true'); return; }
          apply(parse(Number(t)), what);
        } });
        return h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label), el, err);
      };
      const turn = (by) => h('button', { class: 'btn', 'data-turn': by, disabled: final, title: tx`Turn ${Math.abs(by)}° ${by > 0 ? 'clockwise' : 'anticlockwise'} around the pink corner`, onclick: () => turnBy(by) }, `${Math.abs(by)}°`);
      const tNow = (() => { try { return trialFromRecord(tr.design, tr.record); } catch { return null; } })();
      const others = T.pastBearings(S().ws, rec.zone, fieldId);
      const bearingNow = Math.round(rec.bearing_udeg / 1e5) / 10;
      const undo = T.undoState(f), same = JSON.stringify(tr.record) === JSON.stringify(opened);
      const onMap = rec.zone === mapview.getZone();
      live.hidden = true;
      const box = moveTurnBox(st), problems = problemNote(fieldId, 'pos-problems');
      const tabBtn = (k, label) => h('button', { role: 'tab', id: `pos-tab-${k}`, 'aria-selected': String(tab === k), 'aria-controls': `pos-pane-${k}`, onclick: () => { tab = k; draw(); } }, label);
      const pane = (k, ...kids) => h('div', { class: 'pos-pane', id: `pos-pane-${k}`, role: 'tabpanel', 'aria-labelledby': `pos-tab-${k}`, hidden: tab !== k }, ...kids);
      const fmt = (v, d) => v.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/,/g, ' ');
      const nProblems = problems ? problems.children.length : 0;
      const body = [
        h('div', { class: 'pos-head' },
          h('div', { id: 'pos-readout', 'aria-live': 'polite', title: tx`${CORNER_NAMES[corner]} corner, ${zoneName(rec.zone)}` }, `E ${fmt(rec.origin_e_mm / 1000, 2)}   N ${fmt(rec.origin_n_mm / 1000, 2)}   ${fmt(rec.bearing_udeg / 1e6, 1)}°`),
          final ? h('p', { class: 'note warn', id: 'pos-final' }, tx('This trial is marked final and does not move. Reopen it to change it.')) : null,
          problems ? h('div', { class: 'pos-warnline', id: 'pos-warnline' }, h('span', { class: 'grow' }, nProblems === 1 ? problems.textContent : tx`${nProblems} things to look at`), h('button', { class: 'btn small', id: 'pos-showprob', 'aria-expanded': String(showProblems), onclick: () => { showProblems = !showProblems; draw(); } }, showProblems ? tx('Hide') : tx('Show'))) : null,
          problems && showProblems ? problems : (problems ? h('div', { hidden: true }, problems) : null),
          live,
          h('div', { class: 'pos-tabs', role: 'tablist', 'aria-label': tx('Ways to move it') }, tabBtn('move', tx('Move')), tabBtn('exact', tx('Exact')), tabBtn('align', tx('Align')))),
        pane('move',
          final ? null : h('details', { class: 'howto', id: 'pos-help', open: howOpen, ontoggle: (e) => { howOpen = e.target.open; } }, h('summary', {}, tx('How to move it on the map')),
            h('p', { class: 'muted' }, onMap
              ? tx('Drag inside the frame to move the trial. Drag a corner to turn it around the pink corner; tap a corner to make it the pink one. The green Start is where the tractor begins (row 1, column 1).')
              : tx('This trial is in another coordinate zone than the map, so it moves by typed numbers only.')),
            onMap && matchMedia('(pointer: fine)').matches ? h('p', { class: 'muted' }, tx('Keys: arrows move 1 m, comma and full stop turn 1°; with Alt 0.1, with Shift 10. Escape gives up a drag.')) : null),
          box.main),
        pane('exact',
          h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('The corner the numbers are for, and that stays put when turning')),
            h('div', { class: 'pos-cornerpick' },
              tNow ? cornerDiagram(tNow, corner, (c) => { corner = c; if (around !== 'corner' && !Array.isArray(around)) around = 'corner'; draw(); }) : null,
              h('div', { class: 'seg vertical', role: 'radiogroup', 'aria-label': tx('Corner'), id: 'pos-corner' }, CORNERS.map((c) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(c === corner), 'data-key': c, onclick: () => { corner = c; if (around !== 'corner' && !Array.isArray(around)) around = 'corner'; draw(); } }, CORNER_NAMES[c]))))),
          h('div', { class: 'tb-grid' },
            field('pos-e', tx('East (m)'), (rec.origin_e_mm / 1000).toFixed(3), (v) => ({ origin_e_mm: Math.round(v * 1000) }), logged('Moved')),
            field('pos-n', tx('North (m)'), (rec.origin_n_mm / 1000).toFixed(3), (v) => ({ origin_n_mm: Math.round(v * 1000) }), logged('Moved')),
            field('pos-bearing', tx('Bearing of the rows (°, clockwise from north)'), String(Math.round(rec.bearing_udeg / 1e3) / 1e3), (v) => ({ bearing_udeg: ((Math.round(v * 1e6) % 360000000) + 360000000) % 360000000 }), logged('Turned'))),
          h('div', { class: 'field' }, h('div', { class: 'lab' }, tx`Turn around the pink corner (${ANCHOR_NAMES[corner]})`),
            h('div', { class: 'turnrows', id: 'pos-turn' },
              h('div', { class: 'turnrow' }, h('span', { class: 'turnlab' }, `⟲ ${tx('Anticlockwise')}`), h('div', { class: 'turnbtns' }, [-90, -10, -1, -0.1].map(turn))),
              h('div', { class: 'turnrow' }, h('span', { class: 'turnlab' }, `⟳ ${tx('Clockwise')}`), h('div', { class: 'turnbtns' }, [0.1, 1, 10, 90].map(turn))))),
          final ? null : h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Same direction as')),
            h('div', { class: 'row wrap', id: 'pos-angles' },
              others.map((o) => h('button', { class: 'chip', 'data-bearing': String(o.bearing), 'aria-pressed': String(Math.abs(o.bearing - bearingNow) < 0.05), title: tx`Turn to ${o.bearing}° around the pink corner, as "${o.name}" lies`, onclick: () => apply({ bearing_udeg: Math.round(o.bearing * 1e6) % 360000000 }, logged`Turned like "${o.name}"`) }, `${o.name} · ${o.bearing}°`)),
              onMap ? h('button', { class: 'btn small', id: 'pos-angle-line', onclick: turnAlong }, tx('A line or field side…')) : null),
            others.length ? null : h('p', { class: 'muted' }, tx('No other trial is placed yet. A line or the side of a field gives the direction.'))),
          box.typed,
          h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Distances are')),
            h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Distances are'), id: 'pos-ground' }, [{ key: true, label: tx('On the ground') }, { key: false, label: tx('In the map grid (as MiniGIS)') }].map((o) =>
              h('button', { class: 'chip', role: 'radio', 'aria-checked': String(o.key === rec.ground), disabled: final, onclick: () => apply({ ground: o.key }, o.key ? logged('Sizes set to ground metres') : logged('Sizes set to grid metres')) }, o.label)))),
          h('p', { class: 'muted', id: 'pos-info' }, tx`${zoneName(rec.zone)} (EPSG ${rec.zone}). ${tr.versions.length} version${tr.versions.length === 1 ? '' : 's'} kept.`)),
        pane('align',
          final || !onMap ? h('p', { class: 'muted' }, final ? tx('A final trial does not move.') : tx('This trial is in another coordinate zone than the map: it cannot be laid along lines on this map.')) : h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Lay it along lines on the map')), h('div', { class: 'row' },
            h('button', { class: 'btn', id: 'pos-parallel', onclick: turnAlong }, tx('Parallel, in place…')), h('button', { class: 'btn', id: 'pos-align1', onclick: alignOne }, tx('Along one line…')), h('button', { class: 'btn', id: 'pos-align2', onclick: alignTwo }, tx('Into the corner of two lines…')))),
          final ? null : h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Fill a field')), h('div', { class: 'row' }, h('button', { class: 'btn', id: 'pos-fill', onclick: () => fillSheet(fieldId) }, tx('Fill the field…'))),
            h('p', { class: 'muted' }, tx('As many rows and columns as fit inside the field outline, with a headland.')))),
      ].filter(Boolean);
      // the footer: undo and redo on the left, Done on the right; the rest under them
      footUndo.disabled = !undo.undo || final; footRedo.disabled = !undo.redo || final; footRevert.disabled = same || final;
      if (sheet) sheet.body.replaceChildren(...body);
      else {
        sheet = openSheet({ title: tx`Place ${f.name}`, body, foot: [footUndo, footRedo, footRevert, footZoom, h('button', { class: 'btn primary donebtn', id: 'pos-done', onclick: () => sheet.close() }, tx('Done'))], onClose: () => { document.removeEventListener('keydown', onKey, true); mapview.setFrame(null); if (active === me) active = null; } });
        sheet.el.classList.add('side');
        document.addEventListener('keydown', onKey, true);
      }
      showFrame(state());
    };
    const me = { close: () => sheet?.close(),
      edit: (c) => { live.hidden = true; if (c.kind === 'move') moveBy(c.dx, c.dy); else turnBy(c.by); },
      pivot: (c) => { corner = c; draw(); },
      live: (c) => { live.hidden = false; live.textContent = c.kind === 'move' ? tx`Moving ${Math.abs(c.dx).toFixed(2)} m ${c.dx < 0 ? tx('west') : tx('east')}, ${Math.abs(c.dy).toFixed(2)} m ${c.dy < 0 ? tx('south') : tx('north')}${c.snapped ? tx('. A corner caught a point on the map.') : ''}` : tx`Turning ${Math.abs(c.by).toFixed(1)}° ${c.by < 0 ? 'anticlockwise' : 'clockwise'}`; } };
    active = me;
    draw();
    if (sheet) bringIntoView();
    // a trial placed just now: once more when the sheet has slid in, for only then is it known how much of the map it covers
    if (fresh) setTimeout(() => { if (active === me && sheet) bringIntoView(); }, 400);
    return sheet;
  }

  // ---- labels, kinds of plot, places without a plot, problems --------------------------------------------------

  /** The field outline the user marked, as a ring in `zone`; null when there is none. */
  function outlineIn(zone) {
    const o = S().ws.outline, f = o && S().ws.fields[o.fieldId], coords = f && app.shapes()[o.fieldId]?.[o.layer]?.features[o.index]?.coords;
    const tf = coords && transformer(f.epsg, zone);
    return tf ? coords.map((c) => tf(c.slice())) : null;
  }
  /** Problems of a placed trial as a note, or null when there are none. */
  function problemNote(fieldId, id) {
    let list = [];
    try { list = T.trialProblems(S().ws, fieldId, outlineIn(S().ws.fields[fieldId].trial.record.zone)); } catch { return null; }
    return list.length ? h('div', { class: 'note warn', id }, list.map((p) => h('div', { 'data-kind': p.kind }, p.message))) : null;
  }

  let labelling = null;     // the trial whose labels sheet is open: {fieldId, draw}
  let howtoSeen = false;    // the how-to of the position sheet opens the first time only, in this session
  function labelsSheet(fieldId) {
    active?.close();
    let sheet = null;
    const run = (fn, done) => { if (change(fieldId, fn)) { draw(); if (done) toast(done); } };
    const draw = () => {
      const f = S().ws.fields[fieldId];
      if (!f) { sheet?.close(); return; }
      const plots = app.shapes()[fieldId][0].features, gone = plots.filter((p) => p.removed).length, kinds = Object.keys(CATEGORY_NAMES).map((k) => [k, plots.filter((p) => !p.removed && (p.category || 'research') === k).length]);
      const outline = outlineIn(f.trial.record.zone), outside = outline ? T.plotsOutside(plots, outline).length : 0;
      const body = [
        h('p', { class: 'muted', id: 'lab-help' }, tx('Tap a plot on the map to set its label and its kind, or to take it out. Places without a plot show as dotted outlines while this sheet is open.')),
        h('p', { id: 'lab-counts' }, [...kinds.filter(([, n]) => n).map(([k, n]) => tx`${n} ${k} plot${n === 1 ? '' : 's'}`), gone ? tx`${gone} place${gone === 1 ? '' : 's'} without a plot` : null].filter(Boolean).join(' · ')),
        (() => { const n = problemNote(fieldId, 'lab-problems'); if (!n || n.children.length < 3) return n; const d = h('details', { class: 'probfold' }, h('summary', {}, tx`${n.children.length} things to look at`), n); return d; })(),
        h('div', { class: 'labacts' },
          h('button', { class: 'btn', id: 'lab-outer', onclick: () => run((ws) => T.markOuter(ws, fieldId), tx('The outer plots are border plots. They are drawn with lines across.')) }, tx('Outer plots are border plots')),
          h('button', { class: 'btn', id: 'lab-research', disabled: kinds[0][1] === plots.length - gone, onclick: () => run((ws) => T.setAllPlots(ws, fieldId, { category: 'research' })) }, tx('All are research plots')),
          outline ? h('button', { class: 'btn', id: 'lab-cut', disabled: !outside, onclick: async () => {
            if (!(await confirmSheet(tx('Take out the plots outside the outline?'), tx`${outside} plot${outside === 1 ? '' : 's'} not wholly inside the field outline become places without a plot. You can bring them back.`, tx('Take them out')))) return;
            run((ws) => T.cutOutside(ws, fieldId, app.shapes()[fieldId][0].features, outline).slice(0, 2));
          } }, outside ? tx`Take out the ${outside} outside the outline` : tx('No plot is outside the outline')) : null,
          h('button', { class: 'btn', id: 'lab-restore', disabled: !gone, onclick: () => run((ws) => T.setAllPlots(ws, fieldId, { removed: false })) }, gone ? tx`Put back ${gone} plot${gone === 1 ? '' : 's'} taken out` : tx('No plot is taken out'))),
        outline ? null : h('p', { class: 'muted' }, tx('To cut a trial on the field edge: tap the field outline on the map (a layer you added) and choose "Use as the field outline".')),
        h('p', { class: 'muted' }, tx('To colour plots by kind or by a column, open the season\'s colours.')),
      ].filter(Boolean);
      if (sheet) sheet.body.replaceChildren(...body);
      else {
        sheet = openSheet({ title: tx`Labels and plot kinds: ${f.name}`, body, foot: [h('button', { class: 'btn primary donebtn', id: 'lab-done', onclick: () => sheet.close() }, tx('Done'))], onClose: () => { if (labelling === me) { labelling = null; mapview.setLabelField(null); } } });
        sheet.el.classList.add('side');
      }
    };
    const me = { fieldId, draw, close: () => sheet?.close() };
    labelling?.close();
    labelling = me;
    mapview.setLabelField(fieldId);
    draw();
    return sheet;
  }

  /** One plot of the trial whose labels are being set. */
  function plotSheet(fieldId, index) {
    const plot = app.shapes()[fieldId]?.[0]?.features[index];
    if (!plot) return;
    const v = { label: S().ws.fields[fieldId].trial.data?.plots?.[plot.id]?.label || '', category: plot.category || 'research', removed: !!plot.removed };
    const kind = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Kind of plot'), id: 'plot-kind' });
    const paint = () => kind.replaceChildren(...Object.entries(CATEGORY_NAMES).map(([k, text]) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(v.category === k), 'data-key': k, onclick: () => { v.category = k; paint(); } }, { research: tx('Research'), border: tx('Border'), other: tx('Other') }[k] || text)));
    paint();
    const off = h('button', { class: 'chip', id: 'plot-removed', 'aria-pressed': String(v.removed), onclick: () => { v.removed = !v.removed; off.setAttribute('aria-pressed', String(v.removed)); } }, tx('No plot here'));
    const save = () => {
      if (v.label.trim().length > 40) { toast(tx('A label has at most 40 characters.'), 'bad'); return; }
      if (change(fieldId, (ws) => T.setPlots(ws, fieldId, { [plot.id]: v }))) { s.close(); labelling?.draw(); }
    };
    const rows = Object.entries(plot.attrs || {}).filter(([k]) => !['||', 'DATE', 'TIME', 'ID', 'NAME'].includes(k)).map(([k, val]) => [k, val === null || val === undefined ? '' : String(val)]);
    const s = openSheet({ title: tx`Plot ${plot.attrs.NUMBER} (row ${plot.attrs.ROW}, column ${plot.attrs.COL})`, body: [
      h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, tx('Label (empty: the plot number)')), h('input', { class: 'textfield', type: 'text', id: 'plot-label', value: v.label, maxlength: 40, autocomplete: 'off', oninput: (e) => { v.label = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') save(); } })),
      h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Kind of plot')), kind),
      h('div', { class: 'seg' }, off),
      h('div', { class: 'tablewrap', 'data-own-touch': true }, h('table', {}, rows.map(([k, val]) => h('tr', {}, h('th', {}, k), h('td', {}, val))))) ],
    foot: [h('button', { class: 'btn primary', id: 'plot-save', onclick: save }, tx('Save'))] });
    return s;
  }
  /** A tap on the map: true when it was a plot of the trial whose labels are being set. */
  function plotTap(hit) {
    if (!labelling || hit.fieldId !== labelling.fieldId || hit.layer !== 0) return false;
    plotSheet(hit.fieldId, hit.index);
    return true;
  }

  // ---- export: the export page (ui/export.js), opened for one trial -------------------------------------------

  const exportFor = (fieldId, tab) => { const g = M.groupOfField(S().ws, fieldId); return g ? app.exportPage(g.id, { fields: [fieldId], tab }) : null; };
  const exportSheet = (fieldId) => exportFor(fieldId, 'files');
  const machineSheet = (fieldId) => exportFor(fieldId, 'machine');

  // ---- does the trial suit the machine --------------------------------------------------------------------------

  let fitChoice = null;      // kept for the next trial: the same machine is usually checked again
  function fitSheet(fieldId) {
    const f = S().ws.fields[fieldId];
    if (!f) return null;
    let t;
    try { t = trialFromRecord(f.trial.design, f.trial.record, { data: f.trial.data }); } catch (e) { toast(e.message, 'bad'); return null; }
    const own = f.trial.design.pattern.use_machine_pattern ? f.trial.design.pattern.machine_pattern : null;
    const o = fitChoice || (fitChoice = { working_width: own ? String(own.working_width) : '', sections: own ? String(own.section_count) : '', lift: '', turning: '' });
    const list = h('ul', { class: 'fit-list', id: 'fit-list' });
    const draw = () => list.replaceChildren(...machineFit(t, o, outlineIn(f.trial.record.zone)).map((x) => h('li', { class: `fit-${x.level}`, 'data-level': x.level }, h('b', {}, x.level === 'ok' ? tx('Fits. ') : x.level === 'warn' ? tx('Check. ') : ''), x.text)));
    const input = (id, label, k, placeholder) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label), h('input', { class: 'textfield', type: 'text', inputmode: 'decimal', id, value: o[k], placeholder, autocomplete: 'off', oninput: (e) => { o[k] = e.target.value; draw(); } }));
    const sheet = openSheet({ title: tx`Does ${f.name} suit the machine?`, body: [
      h('div', { class: 'tb-grid' }, input('fit-width', tx('Working width (m)'), 'working_width', '1.5'), input('fit-sections', tx('Sections'), 'sections', '1'),
        input('fit-lift', tx('Distance to lift and lower (m)'), 'lift', '2'), input('fit-turning', tx('Turning radius (m)'), 'turning', '6')),
      list, h('p', { class: 'muted' }, tx('Measured on the trial as it lies on the map. This is advice: nothing here stops you. Headlands are measured along the plots, from the middle of the trial to the field outline.'))] });
    draw();
    return sheet;
  }

  // ---- stake out with GPS ------------------------------------------------------------------------------------

  let stake = null;
  function stopStake() {
    if (!stake) return;
    if (stake.watch !== null) navigator.geolocation.clearWatch(stake.watch);
    stake.panel.remove(); mapview.setPosition(null); stake = null;
  }
  function stakeOut(fieldId) {
    const f = S().ws.fields[fieldId];
    if (!f) return;
    if (!('geolocation' in navigator)) { toast(tx('This browser gives no position.'), 'bad'); return; }
    let t;
    try { t = trialFromRecord(f.trial.design, f.trial.record, { data: f.trial.data, lines: false }); } catch (e) { toast(e.message, 'bad'); return; }
    stopStake();
    app.beforeStake?.();
    const zone = f.trial.record.zone, toZone = transformer(4326, zone), toMap = transformer(zone, mapview.getZone() || zone);
    const outer = trialCorners(t), inner = plotCorners(t);
    const TARGETS = [{ key: 'near', label: tx('The nearest plot corner'), sub: tx('Changes as you walk') }, ...outer.map((c) => ({ key: c.key, label: c.name }))];
    const dist = h('div', { class: 'stake-dist', id: 'stake-dist' }, tx('Waiting for a position…')), way = h('div', { id: 'stake-way' }), acc = h('div', { class: 'stake-acc', id: 'stake-acc' }), name = h('div', { class: 'muted', id: 'stake-name' });
    const pick = h('button', { class: 'btn pick', id: 'stake-target' }, TARGETS[1].label);
    const panel = h('div', { class: 'stake', id: 'stake', role: 'status' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, tx`Setting out ${f.name}`), h('button', { class: 'btn', id: 'stake-stop', onclick: stopStake }, tx('Stop'))), pick, dist, way, name, acc);
    const st = stake = { panel, watch: null, choice: 'bl', last: null };
    const draw = () => {
      const p = st.last;
      const target = st.choice === 'near' ? (p ? nearest(inner, p.at) : null) : outer.find((c) => c.key === st.choice);
      name.textContent = st.choice === 'near' && target ? target.name : '';
      if (!p) { mapview.setPosition(target ? { target: toMap(target.at.slice()) } : null); return; }
      const g = guidance(p.at, target.at, p.accuracy), note = accuracyNote(p.accuracy);
      dist.textContent = g.text; dist.dataset.there = g.there ? '1' : '';
      way.textContent = g.there ? '' : g.parts;
      acc.textContent = note.text; acc.dataset.level = note.level;
      const here = toMap(p.at.slice()), goal = toMap(target.at.slice());
      mapview.setPosition({ at: here, accuracy: p.accuracy, target: goal });
      // the first position brings both ends of the way into view, below the panel; after that the map is the user's
      if (!st.shown) { st.shown = true; mapview.fit([Math.min(here[0], goal[0]) - 3, Math.min(here[1], goal[1]) - 3, Math.max(here[0], goal[0]) + 3, Math.max(here[1], goal[1]) + 3], true, [panel.offsetHeight + 12, 0, 0, 0]); }
    };
    pick.onclick = () => chooseFrom({ title: tx('Walk to'), options: TARGETS, value: st.choice, onPick: (k) => { st.choice = k; pick.textContent = TARGETS.find((x) => x.key === k).label; draw(); } });
    document.querySelector('#mapwrap').append(panel);
    draw();
    st.watch = navigator.geolocation.watchPosition((pos) => {
      if (stake !== st) return;
      st.last = { at: toZone([pos.coords.longitude, pos.coords.latitude]), accuracy: pos.coords.accuracy };
      draw();
    }, (err) => {
      if (stake !== st) return;
      dist.textContent = err.code === 1 ? tx('The position is not allowed for this page. Allow it in the browser and start again.') : tx('No position yet. Stand under open sky.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }

  // ---- fill the field ------------------------------------------------------------------------------------------

  /** Shapes to stay clear of: polygons and points of layers in the category "Permanent features". */
  function obstaclesIn(zone, exceptId) {
    const ws = S().ws, out = [];
    for (const [id, f] of Object.entries(ws.fields)) {
      if (id === exceptId || categoryOf(ws, f).id !== 'reference' || ws.outline?.fieldId === id) continue;
      const tf = transformer(f.epsg, zone);
      if (!tf) continue;
      f.layers.forEach((l, n) => { if (l.kind !== 'lines') for (const sh of app.shapes()[id]?.[n]?.features || []) out.push(sh.coords.map((c) => tf(c.slice()))); });
    }
    return out;
  }

  let fillChoice = null;
  function fillSheet(fieldId) {
    const f = S().ws.fields[fieldId];
    if (!f) return null;
    if (f.trial.record.final) { toast(tx('This trial is marked final. Reopen it to change it.'), 'warn'); return null; }
    const zone = f.trial.record.zone, outline = outlineIn(zone);
    if (!outline) { toast(tx('Mark a field outline first: tap a polygon of a layer, then "Use as the field outline".'), 'warn'); return null; }
    const obstacles = obstaclesIn(zone, fieldId);
    const o = fillChoice || (fillChoice = { headland: '6', clearance: '2', direction: 'best' });
    const DIRS = [{ key: 'best', label: tx("Along the field's longest side"), sub: tx('Tried both ways round; the one with more plots is taken') }, { key: 'now', label: tx('As the trial lies now'), sub: tx('The direction is kept') }];
    const n = (v) => { const x = Number(String(v).trim().replace(',', '.')); return Number.isFinite(x) && x >= 0 ? x : 0; };
    const out = h('p', { id: 'fill-result', class: 'note' }), go = h('button', { class: 'btn primary', id: 'fill-go' }, tx('Fill'));
    let found = null;
    const run = () => {
      const opts = { headland: n(o.headland), clearance: n(o.clearance), obstacles, maxPlots: MAX_PLOTS }, side = longestSideBearing(outline);
      found = o.direction === 'now' ? fillField(f.trial.design, f.trial.record, outline, opts) : fillFieldBest(f.trial.design, f.trial.record, outline, opts, [side + 90, side]);
      go.disabled = !!found.problem;
      const p = f.trial.design.pattern;
      out.textContent = found.problem || tx`${found.rows} rows of ${found.cols} plots fit: ${found.plots} plots on ${found.size[0].toFixed(1)} m by ${found.size[1].toFixed(1)} m (now ${p.rows} rows of ${p.cols}).`
        + (obstacles.length ? tx` ${obstacles.length} permanent feature${obstacles.length === 1 ? ' is' : 's are'} kept clear.` : '');
    };
    const input = (id, label, k) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label), h('input', { class: 'textfield', type: 'text', inputmode: 'decimal', id, value: o[k], autocomplete: 'off', onchange: (e) => { o[k] = e.target.value; run(); } }));
    const dir = h('button', { class: 'btn pick', id: 'fill-dir' }, DIRS.find((d) => d.key === o.direction).label);
    dir.onclick = () => chooseFrom({ title: tx('Direction'), options: DIRS, value: o.direction, onPick: (k) => { o.direction = k; dir.textContent = DIRS.find((d) => d.key === k).label; run(); } });
    const sheet = openSheet({ title: tx`Fill the field with ${f.name}`, body: [
      h('div', { class: 'tb-grid' }, input('fill-headland', tx('Headland kept free (m)'), 'headland'), input('fill-clearance', tx('Distance to permanent features (m)'), 'clearance')),
      h('label', { class: 'field' }, h('span', { class: 'lab' }, tx('Direction')), dir), out,
      h('p', { class: 'muted' }, tx('Rows and columns are set to the largest grid of this design that fits one free rectangle inside the marked outline. Sizes, ways and numbering stay. Layers in the category "Permanent features" count as obstacles. Undo brings the trial back.'))],
      foot: [go] });
    go.onclick = () => {
      if (!found || found.problem) return;
      if (change(fieldId, (ws) => T.editTrial(ws, fieldId, { design: found.design, record: found.record }, logged('Filled the field')))) { sheet.close(); toast(tx`${f.name} now has ${found.rows} rows of ${found.cols} plots. Undo brings the earlier trial back.`); }
    };
    run();
    return sheet;
  }

  // ---- after sowing: a drone picture against the plan ---------------------------------------------------------

  /** Read the part of a stored picture that covers the plots and give a colour reader in the trial's zone. */
  async function pictureReader(rec, plots, zone) {
    const tiles = await app.openTiles(rec.id), g = rec.geo, to = transformer(zone, g.epsg);
    if (!to) throw new Error(tx('The coordinate system of the picture cannot be converted to that of the trial.'));
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const f of plots) for (const c of f.coords) { const [x, y] = to(c.slice()); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); }
    const pad = g.epsg === 4326 ? 0.00002 : 1.5;
    const pick = tilesFor(tiles.meta, g, [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad]);
    if (!pick) return { sample: () => null, res: null };
    const pixels = new Map();
    for (const [c, r] of pick.tiles) {
      const got = await tiles.tile(pick.level, c, r);     // a bitmap cut from the user's file, or a kept small level
      if (!got) continue;
      const bmp = got instanceof Blob ? await createImageBitmap(got) : got, cv = new OffscreenCanvas(bmp.width, bmp.height), cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0);
      pixels.set(`${c}/${r}`, { data: cx.getImageData(0, 0, bmp.width, bmp.height).data, width: bmp.width, height: bmp.height });
      bmp.close?.();
    }
    const read = tileSampler(g, pick, tiles.meta.tile, pixels);
    return { sample: (x, y) => { const p = to([x, y]); return read(p[0], p[1]); }, res: pick.res[0] };
  }

  function flightSheet(fieldId) {
    const f = S().ws.fields[fieldId];
    if (!f) return null;
    const images = (S().images || []).filter((r) => r.geo && r.status === 'ready');
    if (!images.length) { toast(tx('Add a drone picture of the field first (Add, then Images).'), 'warn'); return null; }
    let t;
    try { t = trialFromRecord(f.trial.design, f.trial.record, { data: f.trial.data }); } catch (e) { toast(e.message, 'bad'); return null; }
    let chosen = images[0], result = null;
    const list = h('ul', { class: 'fit-list', id: 'fl-list' }), keep = h('button', { class: 'btn', id: 'fl-keep', hidden: true }, tx`Keep as column ${COVER_COLUMN}`);
    const pick = h('button', { class: 'btn pick', id: 'fl-image' }, chosen.name);
    const go = h('button', { class: 'btn primary', id: 'fl-go' }, tx('Compare'));
    const move = h('button', { class: 'btn', id: 'fl-move', hidden: true }, tx('Move the trial onto the sown plots'));
    pick.onclick = () => chooseFrom({ title: tx('Which picture'), options: images.map((r) => ({ key: r.id, label: r.name })), value: chosen.id, onPick: (id) => { chosen = images.find((r) => r.id === id); pick.textContent = chosen.name; } });
    go.onclick = async () => {
      go.disabled = true; go.textContent = tx('Reading the picture…'); keep.hidden = true; move.hidden = true;
      try {
        const reader = await pictureReader(chosen, t.plots, f.trial.record.zone);
        result = compareWithPlan(t.plots, reader.sample);
        const lines = compareFindings(result);
        if (reader.res && f.trial.record.zone !== 4326 && chosen.geo.epsg !== 4326 && reader.res > 0.05) lines.push({ level: 'info', text: tx`Read at ${(reader.res * 100).toFixed(0)} cm per dot to keep the phone's memory free. Small seedlings may be missed at that size.` });
        list.replaceChildren(...lines.map((x) => h('li', { class: `fit-${x.level}`, 'data-level': x.level }, x.text)));
        keep.hidden = !result.measured;
        move.hidden = !result.shift || result.shift.atLimit || f.trial.record.final;
      } catch (e) { list.replaceChildren(h('li', { class: 'fit-warn', 'data-level': 'warn' }, tx`The picture could not be read: ${e.message}`)); }
      go.disabled = false; go.textContent = tx('Compare');
    };
    keep.onclick = () => {
      const values = Object.fromEntries(result.plots.filter((p) => p.cover !== null).map((p) => [p.id, p.cover.toFixed(1)]));
      if (change(fieldId, (ws) => T.setPlotColumn(ws, fieldId, COVER_COLUMN, values))) { toast(tx`Kept. Colour the plots by ${COVER_COLUMN} in the season's style to see it on the map; it also goes into exports.`); keep.hidden = true; }
    };
    move.onclick = () => {
      const sh = result.shift, rec = S().ws.fields[fieldId].trial.record;
      const record = { ...rec, origin_e_mm: rec.origin_e_mm + Math.round(sh.east * 1000), origin_n_mm: rec.origin_n_mm + Math.round(sh.north * 1000) };
      if (change(fieldId, (ws) => T.editTrial(ws, fieldId, { record }, logged('Moved onto the sown plots')))) {
        t = trialFromRecord(f.trial.design, record, { data: f.trial.data });
        move.hidden = true; keep.hidden = true; list.replaceChildren(h('li', { class: 'fit-ok', 'data-level': 'ok' }, tx('Moved. Compare again to see how it fits now. Undo brings the trial back.')));
      }
    };
    return openSheet({ title: tx`${f.name} against a drone picture`, body: [
      h('label', { class: 'field' }, h('span', { class: 'lab' }, tx('Picture taken after the plants came up')), pick),
      h('div', { class: 'row' }, go, keep, move), list,
      h('p', { class: 'muted' }, tx('Green is counted inside each planned plot, away from its edges. The picture is only read. It needs natural colour and plants that stand out from the soil; a closed canopy or bare soil cannot show where the plots lie. Moving the trial onto the sown plots slides it; it is not turned.'))] });
  }

  // ---- history, final, bin ----------------------------------------------------------------------------------

  function historySheet(fieldId) {
    let sheet = null;
    const draw = () => {
      const f = S().ws.fields[fieldId];
      if (!f) { sheet?.close(); return; }
      const vs = f.trial.versions, last = vs.length - 1;
      const body = h('div', { id: 'history-list' }, vs.map((v, i) => ({ v, i })).reverse().map(({ v, i }) => h('button', { class: 'choice', 'data-version': i, disabled: i === last || f.trial.record.final, onclick: async () => {
        if (!(await confirmSheet(tx('Bring this version back?'), tx`The trial goes back to how it was on ${new Date(v.at).toLocaleString(locale())}. That becomes a new version; nothing is lost.`, tx('Restore')))) return;
        if (change(fieldId, (ws) => T.restoreVersion(ws, fieldId, i))) draw();
      } }, h('span', {}, h('div', {}, `${shownText(v.what)}${i === last ? tx(' (now)') : ''}`), h('div', { class: 'sub' }, tx`${new Date(v.at).toLocaleString(locale())} · east ${(v.record.origin_e_mm / 1000).toFixed(3)}, north ${(v.record.origin_n_mm / 1000).toFixed(3)}, bearing ${(v.record.bearing_udeg / 1e6).toFixed(3)}°`)))));
      if (sheet) sheet.body.replaceChildren(body); else sheet = openSheet({ title: tx`History of ${f.name}`, body });
    };
    draw();
  }

  async function toggleFinal(fieldId) {
    const f = S().ws.fields[fieldId];
    if (!f.trial.record.final) { if (change(fieldId, (ws) => T.setFinal(ws, fieldId, true))) toast(tx`"${f.name}" is marked final and no longer moves.`); return; }
    const note = await nameSheet(tx('Reopen: why?'), '', tx('Reopen'));
    if (note && change(fieldId, (ws) => T.setFinal(ws, fieldId, false, note))) toast(tx`"${f.name}" is open again.`);
  }

  async function remove(fieldId) {
    const f = S().ws.fields[fieldId];
    if (!(await confirmSheet(tx('Move this trial to the bin?'), tx`"${f.name}" leaves the map. It stays in the bin with its history and can be brought back.`, tx('Move to the bin')))) return;
    delete app.shapes()[fieldId];
    mapview.dropField(fieldId);
    setWs(T.binTrial(S().ws, fieldId));
  }

  function binSheet() {
    let sheet = null;
    const draw = () => {
      const bin = S().ws.bin || [];
      const body = bin.length ? h('div', { id: 'bin-list' }, bin.map((b) => h('div', { class: 'prow' }, h('span', { class: 'grow' }, h('span', {}, h('div', { class: 'pname' }, b.field.name), h('div', { class: 'psub' }, tx`From ${b.groupName || tx('a removed season')}, ${new Date(b.at).toLocaleDateString(locale())}`))),
        h('button', { class: 'btn small', 'data-restore': b.field.id, onclick: () => {
          try { const [ws, shapes] = T.restoreTrial(S().ws, b.field.id); commit(ws, b.field.id, shapes); draw(); toast(tx`"${b.field.name}" is back on the map.`); } catch (e) { toast(e.message, 'bad'); }
        } }, tx('Restore')))),
      h('div', { class: 'row', style: 'margin-top: var(--gap)' }, h('button', { class: 'btn', id: 'bin-empty', onclick: async () => {
        if (await confirmSheet(tx('Empty the bin?'), tx`${bin.length} trial${bin.length === 1 ? '' : 's'} and their history are deleted for good.`, tx('Empty the bin'))) { setWs(T.emptyBin(S().ws)); draw(); }
      } }, tx('Empty the bin'))))
        : h('p', { class: 'muted' }, tx('The bin is empty. A trial you remove comes here and can be brought back.'));
      if (sheet) sheet.body.replaceChildren(body); else sheet = openSheet({ title: tx('Bin'), body });
    };
    draw();
  }

  /** The fields the builder can start from: imported or drawn, with a layer of plots. */
  const plotFields = () => S().ws.groups.flatMap((g) => g.fields.map((id) => ({ id, f: S().ws.fields[id], g }))).filter(({ f }) => f && !f.trial && f.layers.some((l) => l.kind === 'plots'));

  /** Choose one of those fields and open it in the builder. */
  async function pickField() {
    const id = await ask(tx('Start from which field?'), plotFields().map(({ id: key, f, g }) => ({ key, label: f.name, sub: tx`${g.name}. ${f.layers.filter((l) => l.kind === 'plots').reduce((n, l) => n + l.count, 0)} plots` })));
    if (id) await fromField(id);
  }

  /**
   * Open an imported field in the trial builder: its plots and AB lines are read as a design, what was found is
   * shown, and only then a trial is made beside it. The field itself keeps its shapes; it is only switched off.
   */
  async function fromField(fieldId) {
    const f = S().ws.fields[fieldId], g = M.groupOfField(S().ws, fieldId);
    if (!f || f.trial) return;
    if (g.protected) { app.tellProtected(g.name); return; }
    const own = f.layers.map((l, n) => ({ l, n })).filter((x) => x.l.kind === 'plots');
    let n = own[0]?.n;
    if (own.length > 1) { const key = await ask(tx('Which plots?'), own.map((x) => ({ key: String(x.n), label: x.l.name, sub: tx`${x.l.count} plots` }))); if (key === null || key === undefined) return; n = Number(key); }
    const zone = epsgInfo(f.epsg)?.kind === 'utm' ? f.epsg : S().ws.zone, move = transformer(f.epsg, zone);
    let got;
    try {
      const layers = app.shapes()[fieldId];
      if (!layers?.[n] || !move) throw new TrialError(tx('Its shapes are not loaded.'));
      const inZone = (list) => list.map((x) => ({ ...x, coords: x.coords.map((p) => move(p.slice(0, 2))) }));
      got = trialFromShapes({ plots: inZone(layers[n].features), lines: inZone(f.layers.flatMap((l, i) => (l.kind === 'ab' || l.kind === 'lines' ? layers[i].features : []))), columns: f.layers[n].columns || [], zone, name: f.name });
    } catch (e) {
      if (!(e instanceof TrialError)) throw e;
      openSheet({ title: tx`"${f.name}" cannot be opened in the trial builder`, body: h('div', { id: 'ft-refused' }, h('p', {}, e.message), h('p', { class: 'muted' }, tx('Nothing was changed. "Change its shapes…" in its menu moves and deletes single plots.'))) });
      return;
    }
    const yes = await new Promise((resolve) => {
      let ok = false;
      const sheet = openSheet({ title: tx`Edit "${f.name}" in the trial builder`, onClose: () => resolve(ok),
        body: h('div', { id: 'ft-found' }, h('ul', {}, foundText(got.found).map((t) => h('li', {}, t))),
          h('p', {}, tx`A trial is made beside it in "${g.name}" and opens in the builder. The imported field is not changed. It is switched off in the list, so that the two do not lie on top of each other.`)),
        foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'ft-make', onclick: () => { ok = true; sheet.close(); } }, tx('Make the trial'))] });
    });
    if (!yes || !S().ws.fields[fieldId]) return;
    const taken = new Set(Object.values(S().ws.fields).map((x) => x.name));
    let name = tx`${f.name} trial`;
    for (let k = 2; taken.has(name); k++) name = tx`${f.name} trial ${k}`;
    let made;
    try { made = T.newTrialField(name, got); } catch (e) { toast(e.message, 'bad'); return; }
    const id = made.field.id;
    made.field.trial.versions[0].what = logged`Made from "${f.name}"`;
    let ws = M.toggleField(M.addFields(S().ws, g.id, [made.field]), fieldId, false);
    ws = { ...ws, groups: ws.groups.map((x) => (x.id === g.id ? { ...x, visible: true, fields: x.fields.filter((k) => k !== id).flatMap((k) => (k === fieldId ? [k, id] : [k])) } : x)) };
    commit(ws, id, made.shapes);
    store.set({ selField: id });
    toast(tx`"${name}" was made from "${f.name}", which is switched off but still there. Undo takes the trial away again.`);
    openBuilder(id);
  }

  /** The menu of a placed trial (from the layer list). */
  async function trialMenu(fieldId) {
    const f = S().ws.fields[fieldId], g = M.groupOfField(S().ws, fieldId), others = S().ws.groups.filter((x) => x.id !== g.id), final = f.trial.record.final;
    const key = await ask(f.name, app.forNow([
      { head: tx('Place') },
      { key: 'position', label: tx('Move and turn…'), sub: tx('Arrows and a dial, typed east, north and bearing, or along a line') },
      ...(final ? [] : [{ key: 'anchor', label: tx('Anchor corner…'), sub: tx`Now ${ANCHOR_NAMES[f.trial.record.corner]}. That corner stays put when the design changes` }]),
      ...(final ? [] : [{ key: 'fill', label: tx('Fill the field…'), sub: tx('As many rows and columns as fit inside the field outline, with a headland') }]),
      { key: 'zoom', label: tx('Zoom to') },
      { head: tx('Design and plots') },
      ...(final ? [] : [{ key: 'design', label: tx('Change the design…'), sub: tx('Rows, columns, sizes, lines, plot data. The trial stays at its anchor corner') }]),
      { key: 'labels', label: tx('Labels and plot kinds…'), sub: tx('Label plots, mark border plots, take plots out, see problems') },
      { key: 'fit', label: tx('Check against the machine…'), sub: tx('Plot widths, ways between rows and headlands against the machine') },
      { head: tx('Export') },
      { key: 'export', label: tx('Export…'), sub: tx('GeoJSON, KML, Shapefile or a trial file for MiniGIS, with a map of what is written') },
      { key: 'machine', label: tx('Files for a machine…'), sub: tx('WINTERSTEIGER plot seeder, Trimble display') },
      { head: tx('In the field') },
      { key: 'stake', label: tx('Set out with GPS…'), sub: tx('Walk to a corner of the trial or of a plot. Plot corners need a receiver with RTK correction') },
      { key: 'flight', label: tx('Compare with a drone picture…'), sub: tx('After sowing: green in each plot, thin plots, and whether the sowing lies beside the plan') },
      { head: tx('Keep and tidy') },
      { key: 'history', label: tx('History…'), sub: tx`${f.trial.versions.length} version${f.trial.versions.length === 1 ? '' : 's'}` },
      { key: 'final', label: final ? tx('Reopen…') : tx('Mark final'), sub: final ? tx('It is frozen now') : tx('Freezes the trial until it is reopened') },
      { key: 'rename', label: tx('Rename…') },
      ...(others.length ? [{ key: 'move', label: tx('Move to another season…') }] : []),
      { key: 'copy', label: tx('Copy to a season…'), sub: tx('Same design, place and plot data; a history of its own') },
      { key: 'category', label: tx('Category…') },
      { key: 'remove', label: tx('Move to the bin…'), danger: true },
    ]));
    if (key === 'position') { app.closeLayerSheet(); positionSheet(fieldId); }
    else if (key === 'design') { app.closeLayerSheet(); openBuilder(fieldId); }
    else if (key === 'labels') { app.closeLayerSheet(); labelsSheet(fieldId); }
    else if (key === 'anchor') {
      const c = await ask(tx`Anchor corner of "${f.name}"`, CORNERS.map((k) => ({ key: k, label: CORNER_NAMES[k], sub: k === f.trial.record.corner ? tx('the anchor now') : '' })));
      if (c && c !== f.trial.record.corner && change(fieldId, (ws) => T.editTrial(ws, fieldId, { record: recordAtCorner(f.trial.design, f.trial.record, c) }, logged('Anchor corner')))) toast(tx`The anchor of "${f.name}" is now its corner at ${ANCHOR_NAMES[c]}. The trial did not move.`);
    }
    else if (key === 'export') exportSheet(fieldId);
    else if (key === 'machine') machineSheet(fieldId);
    else if (key === 'stake') stakeOut(fieldId);
    else if (key === 'fill') fillSheet(fieldId);
    else if (key === 'fit') fitSheet(fieldId);
    else if (key === 'flight') flightSheet(fieldId);
    else if (key === 'history') historySheet(fieldId);
    else if (key === 'final') toggleFinal(fieldId);
    else if (key === 'zoom') { mapview.fit(mapview.fieldExtent(fieldId)); app.closeLayerSheet(); }
    else if (key === 'rename') { const name = await nameSheet(tx('Rename trial'), f.name); if (name) setWs(T.renameTrial(S().ws, fieldId, name)); }
    else if (key === 'move') await app.moveFieldAsk(fieldId);
    else if (key === 'category') { const c = await app.pickCategory(tx`Category of "${f.name}"`, f.category || 'plots'); if (c) setWs(setFieldCategory(S().ws, [fieldId], c), { style: true }); }
    else if (key === 'copy') app.copyFieldsAsk([fieldId], tx`Copy "${f.name}" to`, g);
    else if (key === 'remove') remove(fieldId);
  }

  /** The map reports what was done to the frame of the trial being moved. */
  const frame = { edit: (c) => active?.edit(c), pivot: (c) => active?.pivot(c), live: (c) => active?.live(c) };

  return { fromField, tractorsSheet, stakeOut, stopStake, fitSheet, fillSheet, flightSheet, load, openBuilder, positionSheet, labelsSheet, plotTap, exportSheet, machineSheet, historySheet, binSheet, trialMenu, frame, designs: () => mine(), withLegacy, build };
}
