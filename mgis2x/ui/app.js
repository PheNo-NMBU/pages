// MGIS2X Manager, web interface. State lives in one store; render() draws it.

import {} from '../lang/nb.js';       // first: the texts must be known before anything is written
import { LANGUAGES, chooseLanguage, counted, lang, otherLanguage, translatePage, tx } from '../i18n.js';
import { readProject, ProjectError } from '../reader.js';
import { assignGroups, describeGroup, layerRole } from '../groups.js';
import { SORTS, TYPE_CHOICES, countText, filtersActive, fold, layerView, parseQuery } from '../view.js';
import { EXPORT_MODES, buildExport, exportPlan, nameColumns, safeFileName, timeStamp } from '../exporter.js';
import { coordsFit, epsgInfo } from '../utm.js';
import { makeZip } from '../zip.js';
import { sampleProject } from '../sample.js';
import { HANDOFF_PARAM, handoffItem, putHandoff } from '../handoff.js';
import { createStore, loadPref, savePref } from './store.js';
import { $, download, esc, h } from './dom.js';
import { chooseFrom, openSheet, topSheet } from './sheet.js';
import { installGestures } from './gestures.js';
import { previewSvg } from './preview.js';

translatePage();

export const APP_VERSION = '0.3.0';
const ROW_CAP = 300;
const TABS = ['layers', 'fields'];
const NOUNS = { polygon: 'plot', polyline: 'line', point: 'point', label: 'label', measure: 'measure', empty: 'object' };
const EPSG_CHOICES = [25832, 25833, 25835, 32632, 32633, 4326];
const GLYPHS = {
  polygon: '<path d="M5 17l3-11 11 3-3 11z" fill="currentColor" fill-opacity=".25" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  polyline: '<path d="M4 19L20 5M4 12l9-8M11 20l9-8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  point: '<circle cx="8" cy="9" r="2.4" fill="currentColor"/><circle cx="16" cy="8" r="2.4" fill="currentColor"/><circle cx="12" cy="16" r="2.4" fill="currentColor"/>',
  label: '<path d="M6 19l6-14 6 14M8.5 14h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  empty: '<rect x="5" y="5" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 3"/>',
  field: '<path d="M4 18l4-12 12 2-4 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M6 12l12 2M12 7l-4 12" stroke="currentColor" stroke-width="1.4"/>',
};
const glyph = (t) => `<svg class="glyph t-${t}" viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[t] || GLYPHS.empty}</svg>`;
const TICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const DASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';

const store = createStore({
  project: null, fileName: '', bytes: null, groups: [],
  tab: loadPref('tab', 'layers'), group: '', query: '',
  filters: { types: loadPref('types', []), attrs: loadPref('attrs', false), selected: false },
  sort: loadPref('sort', 'index'), desc: loadPref('desc', false),
  selected: new Set(), showAll: false, epsgChoice: loadPref('epsg', null), busy: '',
  exportOpts: { mode: 'plots', method: 'corners', nameFrom: 'label', attrs: true, stamp: true, ...loadPref('export', {}) },
  theme: loadPref('theme', 'device'), size: loadPref('size', 'auto'), motion: loadPref('motion', 'full'),
});
const S = () => store.get();

// ---- settings on the root element ------------------------------------------------

function applyLook() {
  const s = S(), root = document.documentElement;
  if (s.theme === 'device') root.removeAttribute('data-theme'); else root.dataset.theme = s.theme;
  if (s.size === 'auto') root.removeAttribute('data-size'); else root.dataset.size = s.size;
  root.dataset.motion = s.motion;
}
const motionOn = () => S().motion === 'full' || (S().motion === 'device' && !matchMedia('(prefers-reduced-motion: reduce)').matches);

// ---- opening a project -------------------------------------------------------------

function openBytes(bytes, fileName) {
  const project = readProject(bytes, fileName);
  const groups = assignGroups(project.layers);
  store.set({ project, fileName, bytes, groups, group: '', query: '', selected: new Set(), showAll: false, epsgOverride: null,
    filters: { ...S().filters, selected: false } });
  $('#search').value = '';
  $('#home-error').hidden = true;
}

// The Field Trial Planner sits beside this app on the same site. The one-file offline copy has no
// planner next to it, so the button is not offered there.
const CAN_HAND_OVER = location.protocol.startsWith('http') && 'indexedDB' in window;

async function openOnMap() {
  const s = S();
  if (!s.bytes) return;
  try {
    await putHandoff(handoffItem(s.bytes, s.fileName, Date.now()));
    location.href = `../planner/?${HANDOFF_PARAM}=1`;
  } catch (ex) {
    openSheet({ title: tx('Could not open the map'), body: h('p', { class: 'note bad' }, tx`This browser did not let the app pass the project on (${ex?.message || tx('no storage')}). Open the Field Trial Planner and add the file there instead.`) });
  }
}

async function openFile(file) {
  if (!file) return;
  store.set({ busy: tx`Reading ${file.name}…` });
  try {
    openBytes(new Uint8Array(await file.arrayBuffer()), file.name);
  } catch (ex) {
    const msg = ex instanceof ProjectError ? ex.message : tx`Could not read this file: ${ex.message}`;
    if (S().project) openSheet({ title: tx('Could not open the file'), body: h('p', { class: 'note bad' }, `${file.name}: ${msg}`) });
    else { $('#home-error').textContent = `${file.name}: ${msg}`; $('#home-error').hidden = false; }
  } finally {
    store.set({ busy: '' });
  }
}

// ---- derived values -----------------------------------------------------------------

function currentEpsg() {
  const s = S();
  if (s.epsgOverride) return s.epsgOverride;
  return epsgInfo(s.project?.epsg) ? s.project.epsg : s.epsgChoice;
}

function groupTitle(g) {
  return (g.layers.find((l) => layerRole(l) === 'plots') || g.layers[0]).name;
}

function shownGroups() {
  const s = S(), q = parseQuery(s.query);
  return s.groups.filter((g) => {
    const text = fold(g.key + ' ' + g.layers.map((l) => l.name).join(' '));
    return q.inc.every((w) => text.includes(w)) && !q.exc.some((w) => text.includes(w));
  });
}

function shownLayers() {
  const s = S();
  const filters = { ...s.filters, group: s.tab === 'fields' ? s.group : '' };
  return layerView(s.project.layers, { query: s.query, filters, sort: s.sort, desc: s.desc }, s.selected);
}

const selectedLayers = () => S().project.layers.filter((l) => S().selected.has(l.index));

/** Layers on screen now (all layers of the shown fields on the Fields list). */
function shownIndices() {
  const s = S();
  return s.tab === 'fields' && !s.group ? shownGroups().flatMap((g) => g.layers.map((l) => l.index)) : shownLayers().shown.map((l) => l.index);
}

/** What Export works on: the ticked layers, or everything shown when nothing is ticked. */
function exportLayers() {
  const s = S();
  if (s.selected.size) return selectedLayers();
  const shown = new Set(shownIndices());
  return s.project.layers.filter((l) => shown.has(l.index));
}

function toggle(indices, on) {
  const sel = new Set(S().selected);
  const turnOn = on ?? !indices.every((i) => sel.has(i));
  for (const i of indices) turnOn ? sel.add(i) : sel.delete(i);
  const filters = sel.size ? S().filters : { ...S().filters, selected: false };
  store.set({ selected: sel, filters });
}

function setTab(tab) {
  if (tab === S().tab && !S().group) return;
  store.set({ tab, group: '', showAll: false });
  savePref('tab', tab);
  $('#list').scrollTop = 0;
}

function openGroup(key) {
  store.set({ tab: 'fields', group: key, query: '', showAll: false });
  $('#search').value = '';
  $('#list').scrollTop = 0;
}

// ---- drawing --------------------------------------------------------------------------

function layerRow(l, sel) {
  const on = sel.has(l.index);
  const bits = [counted(l.count, NOUNS[l.type] || 'object')];
  if (l.columns.length) bits.push(tx`${l.columns.length} column${l.columns.length === 1 ? '' : 's'}`);
  if (l.folder) bits.push(l.folder);
  return `<div class="lrow${on ? ' sel' : ''}" data-layer="${l.index}" data-hold>
    <button class="check" role="checkbox" aria-checked="${on}" aria-label="${tx`Select ${esc(l.name)}`}"><span class="box">${on ? TICK : ''}</span></button>
    <button class="rowmain">${glyph(l.type)}<span class="grow"><div class="rname">${esc(l.name)}</div><div class="rsub">${esc(bits.join(' · '))}</div></span></button>
  </div>`;
}

function groupRow(g, sel) {
  const n = g.layers.filter((l) => sel.has(l.index)).length;
  const state = n === 0 ? 'false' : n === g.layers.length ? 'true' : 'mixed';
  const objects = g.layers.reduce((s, l) => s + (l.type === 'polygon' ? l.count : 0), 0);
  const sub = describeGroup(g.layers) + (objects ? tx` · ${objects} plots` : '');
  return `<div class="lrow${n ? ' sel' : ''}" data-group="${esc(g.key)}" data-hold>
    <button class="check" role="checkbox" aria-checked="${state}" aria-label="${tx`Select all layers of ${esc(groupTitle(g))}`}"><span class="box">${state === 'true' ? TICK : state === 'mixed' ? DASH : ''}</span></button>
    <button class="rowmain">${glyph('field')}<span class="grow"><div class="rname">${esc(groupTitle(g))}</div><div class="rsub">${esc(sub)}</div></span></button>
  </div>`;
}

function chip(label, pressed, data) {
  return `<button class="chip" aria-pressed="${pressed}" ${data}>${esc(label)}</button>`;
}

function render() {
  const s = S();
  applyLook();
  let busy = $('.busy');
  if (s.busy && !busy) document.body.append(h('div', { class: 'busy', role: 'status' }, s.busy));
  else if (!s.busy && busy) busy.remove();

  $('#home').hidden = !!s.project;
  $('#project').hidden = !s.project;
  $('#btn-open').hidden = !s.project;
  $('#btn-map').hidden = !s.project || !CAN_HAND_OVER;
  if (!s.project) {
    $('#title').textContent = 'MGIS2X Manager';
    $('#subtitle').textContent = tx('MiniGIS projects to My Maps');
    $('#selbar').hidden = true;
    return;
  }
  const info = epsgInfo(currentEpsg());
  $('#title').textContent = s.project.name || s.fileName;
  $('#subtitle').textContent = [s.fileName, info ? info.name : (s.project.epsg ? tx`EPSG ${s.project.epsg} (not supported)` : tx('coordinate system not set'))].join(' · ');
  for (const t of document.querySelectorAll('[role="tab"]')) t.setAttribute('aria-selected', String(t.dataset.tab === s.tab));

  const inGroup = s.tab === 'fields' && !!s.group;
  const listingGroups = s.tab === 'fields' && !s.group;
  const group = inGroup ? s.groups.find((g) => g.key === s.group) : null;
  $('#banner').hidden = !inGroup;
  if (group) {
    $('#banner-title').textContent = groupTitle(group);
    $('#banner-sub').textContent = describeGroup(group.layers);
    const all = group.layers.every((l) => s.selected.has(l.index));
    $('#btn-group-select').textContent = all ? tx('Unselect all') : tx('Select all');
  }
  $('#btn-sort').hidden = listingGroups;
  $('#btn-sort').textContent = tx`Sort: ${SORTS.find((x) => x.key === s.sort).label}${s.desc ? ' ↓' : ''}`;
  $('#search').placeholder = listingGroups ? tx('Search fields') : tx('Search names (use -word to leave out)');
  $('#search-clear').hidden = !s.query;

  $('#chips').hidden = listingGroups;
  $('#chips').innerHTML = TYPE_CHOICES.map((t) => chip(t.label, s.filters.types.includes(t.key), `data-type="${t.key}"`)).join('')
    + '<span class="sep"></span>' + chip(tx('With attributes'), s.filters.attrs, 'data-flag="attrs"')
    + (s.selected.size ? chip(tx`Selected (${s.selected.size})`, s.filters.selected, 'data-flag="selected"') : '')
    + (filtersActive(s.filters) ? `<button class="chip" data-clear>${tx`Clear filters`}</button>` : '');

  let html = '', total = 0, shownCount = 0, outside = 0, noun = 'layer';
  if (listingGroups) {
    const gs = shownGroups();
    total = s.groups.length; shownCount = gs.length; noun = 'field';
    html = gs.map((g) => groupRow(g, s.selected)).join('');
  } else {
    const v = shownLayers();
    total = inGroup ? group.layers.length : s.project.layers.length;
    shownCount = v.shown.length; outside = v.outside;
    const rows = s.showAll ? v.shown : v.shown.slice(0, ROW_CAP);
    html = rows.map((l) => layerRow(l, s.selected)).join('');
    if (rows.length < v.shown.length) html += `<button class="btn more" data-more>${tx`Show all ${v.shown.length}`}</button>`;
  }
  if (!shownCount) html = `<div class="empty">${total ? tx('Nothing matches. Change the search or the filters.') : tx('This project has no layers.')}</div>`;
  $('#list').innerHTML = html;
  $('#count').textContent = countText(shownCount, total, noun);
  $('#hint').hidden = !outside;
  $('#hint-text').textContent = tx`${outside} more outside the filters`;

  // the export bar is always there once a project is open; with nothing ticked it works on what is shown
  $('#selbar').hidden = false;
  const any = s.selected.size > 0, target = exportLayers();
  const plots = target.filter((l) => l.type === 'polygon').length;
  $('#sel-clear').hidden = !any;
  $('#sel-count').textContent = any
    ? tx`${s.selected.size} selected` + (plots !== s.selected.size ? tx` (${plots} with plots)` : '')
    : tx('None ticked');
  $('#sel-all').textContent = any ? tx('All shown') : tx('Select all');
  $('#sel-export').textContent = any ? tx`Export ${s.selected.size}` : tx`Export all ${target.length}`;
  $('#sel-export').disabled = !target.length;
}

// ---- sheets ------------------------------------------------------------------------------

function openDetail(layer) {
  const s = S(), feats = s.project.features(layer.index);
  const facts = [[tx('Type'), layer.type], [tx('Objects'), layer.count], [tx('Role'), { plots: tx('Plots'), ab_lines: tx('AB lines'), lines: tx('Lines'), points: tx('Points'), other: tx('Other') }[layerRole(layer)]]];
  if (layer.folder) facts.push([tx('Folder'), layer.folder]);
  if (layer.sourceName !== layer.name) facts.push([tx('Name in the project'), layer.sourceName]);
  const body = [];
  const svg = previewSvg(feats, layer.type);
  if (svg) body.push(h('div', { html: svg }));
  body.push(h('div', { class: 'tablewrap', 'data-own-touch': true }, h('table', {}, facts.map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, String(v)))))));
  const group = s.groups.find((g) => g.key === layer.group);
  if (group && group.layers.length > 1) {
    body.push(h('button', { class: 'btn pick', onclick: () => { sheet.close(); openGroup(group.key); } }, tx`Field: ${groupTitle(group)} (${describeGroup(group.layers)})`));
  }
  if (layer.columns.length) {
    const sample = feats.slice(0, 5);
    body.push(h('div', { class: 'field' }, h('div', { class: 'lab' }, tx`Attributes: ${layer.rows} rows, first ${sample.length} shown`),
      h('div', { class: 'tablewrap', 'data-own-touch': true }, h('table', {},
        h('tr', {}, layer.columns.map((c) => h('th', { title: c.type }, c.name))),
        sample.map((f) => h('tr', {}, layer.columns.map((c) => h('td', {}, f.attrs[c.name] === null || f.attrs[c.name] === undefined ? '' : String(f.attrs[c.name])))))))));
  } else body.push(h('p', { class: 'muted' }, tx('No attribute table.')));
  const on = s.selected.has(layer.index);
  const sheet = openSheet({ title: layer.name, body,
    foot: [h('button', { class: 'btn primary', id: 'detail-select', onclick: () => { toggle([layer.index]); sheet.close(); } }, on ? tx('Unselect') : tx('Select'))] });
}

function seg(label, options, value, onPick) {
  return h('div', { class: 'field' }, h('div', { class: 'lab' }, label),
    h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label }, options.map((o) =>
      h('button', { class: 'chip', role: 'radio', 'aria-checked': String(o.key === value), 'data-key': o.key, onclick: () => onPick(o.key) }, o.label))));
}

function pickEpsg(after) {
  const cur = currentEpsg();
  const input = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'e.g. 32634', 'aria-label': tx('EPSG code'), id: 'epsg-other' });
  const err = h('span', { class: 'error', role: 'alert' });
  const apply = (code) => {
    if (!epsgInfo(code)) { err.textContent = tx('Supported: UTM zones (EPSG 258xx, 326xx, 327xx) and 4326 / 4258.'); return; }
    store.set({ epsgChoice: code, epsgOverride: code });
    savePref('epsg', code);
    sheet.close();
    after();
  };
  const sheet = openSheet({ title: tx('Coordinate system of the project'), body: [
    h('div', { role: 'radiogroup' }, EPSG_CHOICES.map((c) => h('button', { class: 'choice', role: 'radio', 'aria-checked': String(c === cur), 'data-key': c, onclick: () => apply(c) },
      h('span', {}, h('div', {}, epsgInfo(c).name), h('div', { class: 'sub' }, `EPSG ${c}${c === S().project.epsg ? tx(' · stored in the project') : ''}`))))),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Another EPSG code')),
      h('div', { class: 'row' }, h('label', { class: 'search' }, input), h('button', { class: 'btn', onclick: () => apply(Number(input.value.trim())) }, tx('Use'))), err),
  ] });
}

function openExport() {
  let sheet = null;
  const draw = () => {
    const s = S(), o = s.exportOpts, layers = exportLayers(), epsg = currentEpsg(), info = epsgInfo(epsg);
    const setOpt = (patch) => { const next = { ...S().exportOpts, ...patch }; store.set({ exportOpts: next }); savePref('export', next); draw(); };
    const body = [seg(tx('What to export'), EXPORT_MODES, o.mode, (mode) => setOpt({ mode })),
      h('p', { class: 'muted' }, EXPORT_MODES.find((m) => m.key === o.mode).help)];
    if (o.mode === 'outlines') {
      body.push(seg(tx('Outline shape'), [{ key: 'corners', label: tx('4 corners') }, { key: 'hull', label: tx('Hull (fields that are not rectangles)') }], o.method, (method) => setOpt({ method })));
    }
    if (o.mode === 'plots') {
      const cols = nameColumns(layers);
      const options = [{ key: 'label', label: tx('Label in MiniGIS'), sub: tx('the text shown on each plot') },
        { key: 'number', label: tx('Layer name and number') }, ...cols.map((c) => ({ key: `attr:${c}`, label: tx`Column ${c}` }))];
      const cur = options.find((x) => x.key === o.nameFrom) || options[0];
      body.push(h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Name each plot by')),
        h('button', { class: 'btn pick', id: 'pick-name', onclick: () => chooseFrom({ title: tx('Name each plot by'), options, value: cur.key, onPick: (nameFrom) => setOpt({ nameFrom }) }) }, cur.label)));
    }
    const toggles = [h('button', { class: 'chip', 'aria-pressed': String(o.stamp), id: 'opt-stamp', onclick: () => setOpt({ stamp: !o.stamp }) }, tx('Export time in file names'))];
    if (o.mode === 'plots') toggles.push(h('button', { class: 'chip', 'aria-pressed': String(o.attrs), id: 'opt-attrs', onclick: () => setOpt({ attrs: !o.attrs }) }, tx('Include attributes')));
    body.push(h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Options')), h('div', { class: 'seg' }, toggles)));
    body.push(h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Coordinate system of the project')),
      h('button', { class: 'btn pick', id: 'pick-epsg', onclick: () => pickEpsg(draw) }, info ? `${info.name} (EPSG ${epsg})` : tx('Choose…'))));
    let fits = true;
    if (info) {
      const first = layers.map((l) => s.project.features(l.index).find((f) => f.coords.length)).find(Boolean);
      if (first) fits = coordsFit(epsg, first.coords[0][0], first.coords[0][1]);
    }
    if (!info) body.push(h('p', { class: 'note warn', id: 'epsg-note' }, s.project.epsg
      ? tx`The project says EPSG ${s.project.epsg}, which this tool cannot convert. Choose the right one.`
      : tx('The project does not say which coordinate system it uses. Choose it to place the shapes on the map.')));
    else if (!fits) body.push(h('p', { class: 'note warn', id: 'epsg-note' }, tx`The coordinates in this project do not look like ${info.name}. Check the coordinate system before exporting.`));
    body.push(h('p', { class: 'note', id: 'plan' }, exportPlan(layers, o.mode)));
    const go = h('button', { class: 'btn primary', id: 'export-go', disabled: !info, onclick: () => run(layers, { ...o, epsg }) }, tx('Export'));
    if (sheet) { sheet.body.replaceChildren(...body); sheet.el.querySelector('.sheet-foot').replaceChildren(go); }
    else sheet = openSheet({ title: tx`Export ${layers.length} ${S().selected.size ? 'selected' : 'shown'} layer${layers.length === 1 ? '' : 's'}`, body, foot: [go] });
  };

  const run = (layers, opts) => {
    store.set({ busy: tx('Exporting…') });
    setTimeout(() => {
      let result = null, error = '';
      const now = new Date();
      try { result = buildExport(S().project, layers, { ...opts, nameFrom: opts.nameFrom === 'number' ? 'none' : opts.nameFrom, now }); } catch (ex) { error = ex.message; }
      store.set({ busy: '' });
      if (error) { sheet.body.prepend(h('p', { class: 'note bad', role: 'alert' }, error)); return; }
      const save = () => {
        if (result.files.length === 1) download(result.files[0].name, result.files[0].text, 'application/vnd.google-earth.kml+xml');
        else if (result.files.length > 1) {
          const enc = new TextEncoder();
          const zipName = `${safeFileName(S().project.name || 'project')}_${opts.mode}${opts.stamp ? `_${timeStamp(now)}` : ''}.zip`;
          download(zipName, makeZip(result.files.map((f) => ({ name: f.name, bytes: enc.encode(f.text) })), now), 'application/zip');
          return zipName;
        }
        return result.files[0]?.name || '';
      };
      const saved = save();
      const list = (title, items, open) => items.length ? h('details', { open }, h('summary', {}, `${title} (${items.length})`), h('ul', { class: 'loglist' }, items.map((t) => h('li', {}, t)))) : null;
      const n = result.files.length, feats = result.files.reduce((a, f) => a + f.features, 0);
      sheet.body.replaceChildren(
        h('p', { class: n ? 'note' : 'note warn', id: 'export-result' }, n
          ? tx`${n} file${n === 1 ? '' : 's'} with ${feats} shape${feats === 1 ? '' : 's'}, saved to your downloads as ${saved}.${n > 1 ? tx(' Unzip it, then import each file in My Maps.') : ''}`
          : tx('Nothing to export: none of the selected layers has shapes for this kind of export.')),
        ...[list(tx('Check'), result.warnings, true), list(tx('Files'), result.files.map((f) => `${f.name}: ${f.features}`), n <= 12), list(tx('Left out'), result.skipped, false)].filter(Boolean));
      sheet.el.querySelector('.sheet-foot').replaceChildren(
        ...(n ? [h('button', { class: 'btn', onclick: save }, tx('Save again'))] : []),
        h('button', { class: 'btn', onclick: draw }, tx('Change options')),
        h('button', { class: 'btn primary', id: 'export-done', onclick: () => sheet.close() }, tx('Done')));
    }, 30);
  };
  draw();
}

/** Open the app in the other language. The page loads again, so with a project open this is asked first. */
function switchLanguage(v) {
  if (v === lang) return;
  const go = () => { if (chooseLanguage(v)) location.reload(); else openSheet({ title: tx('Settings'), body: h('p', {}, tx('This browser does not keep the choice of language.')) }); };
  if (!S().project) { go(); return; }
  const sheet = openSheet({ title: tx('Change the language?'), body: h('p', {}, tx('The page opens again in the other language. Then open the project file again.')),
    foot: [h('button', { class: 'btn', onclick: () => sheet.close() }, tx('Cancel')), h('button', { class: 'btn primary', id: 'language-go', onclick: go }, LANGUAGES.find((l) => l.key === v).label)] });
}
function openSettings() {
  const draw = () => {
    const s = S();
    const set = (key) => (value) => { store.set({ [key]: value }); savePref(key, value); applyLook(); draw(); };
    const body = [
      seg('Språk / Language', LANGUAGES, lang, switchLanguage),
      seg(tx('Theme'), [{ key: 'device', label: tx('As the device') }, { key: 'day', label: tx('Day') }, { key: 'night', label: tx('Night') }], s.theme, set('theme')),
      seg(tx('Size'), [{ key: 'auto', label: tx('Auto') }, { key: 'compact', label: tx('Compact') }, { key: 'comfort', label: tx('Comfort') }, { key: 'large', label: tx('Large') }], s.size, set('size')),
      seg(tx('Movement'), [{ key: 'full', label: tx('Full') }, { key: 'device', label: tx('As the device says') }, { key: 'off', label: tx('Off') }], s.motion, set('motion')),
      h('p', { class: 'note' }, tx('Project files are read on this device. Nothing is uploaded; exports are saved to your downloads.')),
      location.protocol === 'file:' ? h('p', { class: 'muted' }, tx('This is the offline copy: one file that runs from disk.'))
        : h('p', {}, h('a', { href: 'mgis2x-offline.html', download: 'mgis2x-offline.html', class: 'btn' }, tx('Save an offline copy')), h('span', { class: 'muted' }, tx('  One file. Double-click it to run with no internet.'))),
      h('p', { class: 'muted', id: 'about' }, tx`MGIS2X Manager web ${APP_VERSION}. Reads MiniGIS .mgis2x projects. KML for Google My Maps never includes AB lines.`),
    ];
    if (sheet) sheet.body.replaceChildren(...body); else sheet = openSheet({ title: tx('Settings'), body });
  };
  let sheet = null;
  draw();
}

// ---- events ---------------------------------------------------------------------------------

let suppressClick = 0;
$('#list').addEventListener('click', (e) => {
  if (Date.now() < suppressClick) return;
  if (e.target.closest('[data-more]')) { store.set({ showAll: true }); return; }
  const row = e.target.closest('.lrow');
  if (!row) return;
  const s = S(), isCheck = !!e.target.closest('.check');
  if (row.dataset.group !== undefined) {
    const g = s.groups.find((x) => x.key === row.dataset.group);
    if (isCheck) toggle(g.layers.map((l) => l.index)); else openGroup(g.key);
  } else {
    const layer = s.project.layers[Number(row.dataset.layer)];
    if (isCheck) toggle([layer.index]); else openDetail(layer);
  }
});

$('#chips').addEventListener('click', (e) => {
  const c = e.target.closest('.chip');
  if (!c) return;
  const f = { ...S().filters };
  if (c.dataset.clear !== undefined) { f.types = []; f.attrs = false; f.selected = false; }
  else if (c.dataset.type) f.types = f.types.includes(c.dataset.type) ? f.types.filter((t) => t !== c.dataset.type) : [...f.types, c.dataset.type];
  else if (c.dataset.flag) f[c.dataset.flag] = !f[c.dataset.flag];
  store.set({ filters: f, showAll: false });
  savePref('types', f.types); savePref('attrs', f.attrs);
});

for (const t of document.querySelectorAll('[role="tab"]')) t.addEventListener('click', () => setTab(t.dataset.tab));
$('#search').addEventListener('input', (e) => store.set({ query: e.target.value, showAll: false }));
$('#search-clear').addEventListener('click', () => { $('#search').value = ''; store.set({ query: '' }); $('#search').focus(); });
$('#hint-show').addEventListener('click', () => { store.set({ filters: { types: [], attrs: false, selected: false } }); savePref('types', []); savePref('attrs', false); });
$('#btn-sort').addEventListener('click', () => {
  const s = S();
  const options = SORTS.flatMap((x) => x.key === 'index' ? [{ key: 'index:0', label: x.label }]
    : [{ key: `${x.key}:0`, label: `${x.label}, ${x.key === 'count' ? tx('fewest first') : tx('A to Z')}` }, { key: `${x.key}:1`, label: `${x.label}, ${x.key === 'count' ? tx('most first') : tx('Z to A')}` }]);
  chooseFrom({ title: tx('Sort layers by'), options, value: `${s.sort}:${s.desc ? 1 : 0}`, onPick: (k) => {
    const [sort, d] = k.split(':');
    store.set({ sort, desc: d === '1' });
    savePref('sort', sort); savePref('desc', d === '1');
  } });
});
$('#btn-back').addEventListener('click', () => store.set({ group: '', query: '' }));
$('#btn-group-select').addEventListener('click', () => {
  const g = S().groups.find((x) => x.key === S().group);
  if (g) toggle(g.layers.map((l) => l.index));
});
$('#sel-clear').addEventListener('click', () => store.set({ selected: new Set(), filters: { ...S().filters, selected: false } }));
$('#sel-all').addEventListener('click', () => {
  toggle(shownIndices(), true);
});
$('#sel-export').addEventListener('click', openExport);
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-lang').textContent = otherLanguage.short; $('#btn-lang').title = otherLanguage.label; $('#btn-lang').lang = otherLanguage.key; $('#btn-lang').setAttribute('aria-label', otherLanguage.label);
$('#btn-lang').addEventListener('click', () => switchLanguage(otherLanguage.key));
$('#btn-pick').addEventListener('click', () => $('#file').click());
$('#btn-open').addEventListener('click', () => $('#file').click());
$('#btn-map').addEventListener('click', openOnMap);
$('#file').addEventListener('change', (e) => { openFile(e.target.files[0]); e.target.value = ''; });
$('#btn-sample').addEventListener('click', () => openBytes(sampleProject(), 'sample.mgis2x'));

let dragDepth = 0;
document.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; $('#drop').classList.add('over'); });
document.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.remove('over'); } });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#drop').classList.remove('over');
  openFile(e.dataTransfer?.files?.[0]);
});

installGestures({
  topSheet, listEl: $('#list'), motion: motionOn,
  groupOpen: () => S().tab === 'fields' && !!S().group,
  back: () => store.set({ group: '', query: '' }),
  tab: (step) => { const i = TABS.indexOf(S().tab) + step; if (i >= 0 && i < TABS.length) setTab(TABS[i]); },
  longPress: (row) => {
    suppressClick = Date.now() + 400;
    if (row.dataset.group !== undefined) toggle(S().groups.find((g) => g.key === row.dataset.group).layers.map((l) => l.index));
    else toggle([Number(row.dataset.layer)]);
    navigator.vibrate?.(15);
  },
});

store.subscribe(render);
render();
window.mgis2x = { store, openBytes, version: APP_VERSION };

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* the app works without it */ });
}
