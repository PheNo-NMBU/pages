// The export page: which fields of a season, which kinds of file or which machine, boundaries or
// not, and a small map of exactly what will be written (wheel, pinch and drag work on it).

import { tx } from '../../mgis2x/i18n.js';
import { download, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { makeZip } from '../../mgis2x/zip.js';
import { TrialError } from '../trial/design.js';
import { BOUNDARY_CHOICES, FILE_KINDS, buildSeasonExport } from '../seasonexport.js';
import { ensureProjection, transformer } from '../crs.js';
import { farmOfFields, normalizeFarms } from '../farms.js';

const STYLE = {
  plot: new ol.style.Style({ fill: new ol.style.Fill({ color: 'rgba(37,125,224,.28)' }), stroke: new ol.style.Stroke({ color: '#1b5fb0', width: 1.2 }) }),
  line: new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#6a4ce2', width: 1.6 }) }),
  point: new ol.style.Style({ image: new ol.style.Circle({ radius: 5, fill: new ol.style.Fill({ color: '#f47230' }), stroke: new ol.style.Stroke({ color: '#ffffff', width: 1.5 }) }) }),
  boundary: new ol.style.Style({ stroke: new ol.style.Stroke({ color: '#d97706', width: 2.6, lineDash: [8, 5] }) }),
};

export function setupExport(app) {
  const { S, toast } = app;
  // kept while the page is open, so the next export starts from the last choices
  const choice = { tab: 'files', only: false, kinds: ['geojson_utm'], inset: { left: '0', right: '0', top: '0', bottom: '0' }, frame: false, plots: true, lines: false, points: false, boundaries: 'none',
    machine: { kind: 'wintersteiger', client: '', farm: '', field: '', practice: 'Sowing', tmx: false, outlines: false, swaths: false, firstPoint: false } };

  /** @param {string} groupId the season; @param {{fields?: string[], tab?: 'files'|'machine'}} start */
  function open(groupId, start = {}) {
    // fields of several seasons (ticked in the layer list) are exported as one set: a group that exists only on this page
    const loose = !groupId;
    if (loose) groupId = '__ticked';
    const wsNow = () => (loose ? { ...S().ws, groups: [...S().ws.groups, { id: groupId, name: start.name || tx('Ticked layers'), fields: (start.fields || []).filter((id) => S().ws.fields[id]), style: { color: '#0f766e' } }] } : S().ws);
    const g0 = wsNow().groups.find((x) => x.id === groupId);
    if (!g0 || (loose && !g0.fields.length)) return null;
    const o = choice;
    if (start.tab) o.tab = start.tab;
    let picked = new Set((start.fields || g0.fields).filter((id) => g0.fields.includes(id))), lastExtent = '';
    const source = new ol.source.Vector();
    const mapEl = h('div', { class: 'xp-map', id: 'xp-map', 'data-own-touch': true });
    const summary = h('p', { class: 'note', id: 'ex-summary' }), err = h('div', { class: 'tb-err', id: 'ex-err', hidden: true }), notes = h('ul', { class: 'xp-notes', id: 'xp-notes' });
    const left = h('div', { class: 'xp-opts' });
    const go = h('button', { class: 'btn primary', id: 'ex-go' }, tx('Save the files'));
    const key = h('div', { class: 'xp-key' }, h('span', {}, h('i', { class: 'k-plot' }), tx('Plots')), h('span', {}, h('i', { class: 'k-line' }), tx('Lines')), h('span', {}, h('i', { class: 'k-point' }), tx('Points')), h('span', {}, h('i', { class: 'k-bound' }), tx('Boundaries')));
    const sheet = openSheet({ title: loose ? tx`Export ${g0.fields.length} ticked layers` : tx`Export from ${g0.name}`, body: h('div', { class: 'xp' }, h('div', { class: 'xp-view' }, mapEl, key, summary, err, notes), left), foot: [go], onClose: () => { map.setTarget(null); } });
    sheet.el.classList.add('wide', 'xp-sheet');
    // the same background as the main map, in the workspace's zone; without a zone the shapes are drawn on a blank sheet
    const proj = (S().ws.zone && ensureProjection(S().ws.zone)) || new ol.proj.Projection({ code: 'planner-export', units: 'm' });
    const bg = app.background?.() || null, layers = [];
    if (bg && S().ws.zone && ensureProjection(S().ws.zone)) {
      layers.push(new ol.layer.Tile({ source: bg.wms
        ? new ol.source.TileWMS({ url: bg.url, params: { LAYERS: bg.wms.layers, FORMAT: 'image/jpeg' }, attributions: bg.attribution || '', crossOrigin: 'anonymous', transition: 0 })
        : new ol.source.XYZ({ url: bg.url, maxZoom: bg.maxZoom || 18, attributions: bg.attribution || '', crossOrigin: 'anonymous', transition: 0 }) }));
      mapEl.dataset.background = bg.id || 'on';
    }
    layers.push(new ol.layer.Vector({ source, style: (f) => STYLE[f.get('kind')] }));
    const map = new ol.Map({ target: mapEl, layers,
      controls: [new ol.control.Zoom(), new ol.control.ScaleLine()], view: new ol.View({ projection: proj, center: [0, 0], zoom: 2, maxZoom: 30 }) });
    const fitAll = () => { if (!source.isEmpty()) map.getView().fit(source.getExtent(), { padding: [24, 24, 24, 24], maxZoom: 26 }); };
    const fitBtn = h('button', { class: 'btn small xp-fit', id: 'xp-fit', title: tx('Show everything'), onclick: fitAll }, tx('Fit'));
    mapEl.append(fitBtn);

    const number = (v) => { const n = Number(String(v).trim().replace(',', '.') || 0); if (!Number.isFinite(n)) throw new TrialError(tx('An inset is a number of metres, such as 0.25.')); return n; };
    function build() {
      const ws = wsNow(), machine = o.tab === 'machine' ? { ...o.machine } : null;
      return buildSeasonExport(ws, app.shapes(), groupId, { fields: [...picked], kinds: o.kinds, inset: Object.fromEntries(Object.entries(o.inset).map(([k, v]) => [k, number(v)])),
        frame: o.frame, plots: o.plots, lines: o.lines, points: o.points, boundaries: o.boundaries, onlyBoundaries: o.only && o.tab === 'files', machine, convert: transformer, now: new Date() });
    }
    function refresh() {
      let out = null;
      err.hidden = true;
      try { out = build(); } catch (e) { err.textContent = e.message; err.hidden = false; }
      source.clear();
      notes.replaceChildren(...(out?.notes || []).map((n) => h('li', {}, n)));
      go.disabled = !out;
      go.id = o.tab === 'machine' ? 'mc-go' : 'ex-go';
      go.textContent = o.tab === 'machine' ? tx('Save the package') : tx('Save the files');
      const p = out?.preview || { plots: [], lines: [], points: [], boundaries: [] };
      mapEl.dataset.plots = p.plots.length; mapEl.dataset.lines = p.lines.length; mapEl.dataset.points = p.points.length; mapEl.dataset.bounds = p.boundaries.length;
      summary.textContent = out ? `${out.detail ? `${out.detail}. ` : ''}${out.summary}. ${((n) => tx`${n} file${n === 1 ? '' : 's'}`)(out.files.filter((f) => !f.name.endsWith('/')).length)}.` : tx('Nothing to show yet.');
      if (!out) return;
      const feats = [...p.plots.map((c) => new ol.Feature({ geometry: new ol.geom.Polygon([[...c, c[0]]]), kind: 'plot' })),
        ...p.lines.map((c) => new ol.Feature({ geometry: new ol.geom.LineString(c), kind: 'line' })),
        ...p.points.map((c) => new ol.Feature({ geometry: new ol.geom.Point(c), kind: 'point' })),
        ...p.boundaries.map((b) => new ol.Feature({ geometry: new ol.geom.Polygon([[...b.ring, b.ring[0]]]), kind: 'boundary' }))];
      source.addFeatures(feats);
      const ex = source.isEmpty() ? '' : source.getExtent().map((v) => v.toFixed(1)).join();
      if (ex && ex !== lastExtent) { lastExtent = ex; map.updateSize(); fitAll(); }
    }

    const chip = (id, label, on, flip, disabled = false) => { const b = h('button', { class: 'chip', id, disabled, 'aria-pressed': String(on()), onclick: () => { flip(); draw(); } }, label); return b; };
    const seg = (id, label, options, value, set) => h('div', { class: 'field' }, h('div', { class: 'lab' }, label), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id },
      options.map((x) => h('button', { class: 'chip', role: 'radio', 'aria-checked': String(x.key === value), 'data-key': x.key, onclick: () => { set(x.key); draw(); } }, x.label))));
    const input = (id, label, obj, k, placeholder = '', mode = 'text') => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, label),
      h('input', { class: 'textfield', type: 'text', inputmode: mode, id, value: obj[k], placeholder, autocomplete: 'off', oninput: (e) => { obj[k] = e.target.value; refresh(); } }));

    // Farm: typed, or picked from the farms (with a boundary, the one the fields lie in is chosen by itself)
    const farmInput = (m, here) => h('label', { class: 'field tb-f' }, h('span', { class: 'lab' }, here && !m.farmTyped ? tx`Farm (the fields lie in ${here})` : tx('Farm')),
      h('input', { class: 'textfield', type: 'text', id: 'mc-farm', value: m.farm, placeholder: 'Farm', autocomplete: 'off', list: 'mc-farms', oninput: (e) => { m.farm = e.target.value; m.farmTyped = !!e.target.value.trim(); refresh(); } }),
      h('datalist', { id: 'mc-farms' }, normalizeFarms(S().ws.farms).map((f) => h('option', { value: f.name }))),
      app.farmsSheet ? h('button', { class: 'btn small', id: 'mc-farms-manage', onclick: async () => { await app.farmsSheet(); draw(); } }, tx('Farms…')) : null);

    function draw() {
      const ws = wsNow(), g = ws.groups.find((x) => x.id === groupId);
      if (!g) { sheet.close(); return; }
      const fields = g.fields.map((id) => ws.fields[id]).filter(Boolean), m = o.machine;
      const sel = fields.filter((f) => picked.has(f.id)), trials = sel.filter((f) => f.trial);
      // the farm the ticked fields lie in fills in the Farm, unless one was typed
      const farmHere = sel.length ? farmOfFields(S().ws, app.shapes?.() || {}, sel.map((f) => f.id), (a, b) => { try { return transformer(a, b); } catch { return null; } }) : null;
      if (!o.machine.farmTyped) o.machine.farm = farmHere || '';
      const hasMachine = trials.some((f) => f.trial.design.pattern.use_machine_pattern && f.trial.design.pattern.machine_pattern);
      if (!hasMachine) m.tmx = false;
      // the lists keep their place: ticking a field far down must not jump back to the top
      const at = { list: left.querySelector('#xp-fields')?.scrollTop || 0, side: left.scrollTop, body: left.closest('.sheet-body, .sheetbody, .body')?.scrollTop };
      left.replaceChildren(
        seg('xp-tab', tx('What for'), [{ key: 'files', label: tx('Files (GeoJSON, KML, Shapefile)') }, { key: 'machine', label: tx('A tractor or a seeder') }], o.tab, (k) => { o.tab = k; }),
        h('div', { class: 'field' }, h('div', { class: 'lab' }, loose ? tx('The ticked layers') : tx`Fields of ${g.name}`),
          h('div', { class: 'xp-fields', id: 'xp-fields' }, fields.map((f) => h('label', { class: 'xp-field' },
            h('input', { type: 'checkbox', 'data-field': f.id, checked: picked.has(f.id), onchange: (e) => { e.target.checked ? picked.add(f.id) : picked.delete(f.id); draw(); } }),
            h('span', {}, f.name), f.trial ? h('span', { class: 'tag' }, tx('Trial')) : null))),
          h('div', { class: 'seg' }, h('button', { class: 'btn small', id: 'xp-all', onclick: () => { picked = new Set(g.fields); draw(); } }, tx('All')), h('button', { class: 'btn small', id: 'xp-none', onclick: () => { picked = new Set(); draw(); } }, tx('None')))),
        ...(o.tab === 'files' ? [
          h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Kinds of file')), h('div', { id: 'ex-formats' }, FILE_KINDS.map((fm) => h('div', { class: 'ex-format' },
            chip(`ex-${fm.key}`, fm.name, () => o.kinds.includes(fm.key), () => { o.kinds = o.kinds.includes(fm.key) ? o.kinds.filter((k) => k !== fm.key) : [...o.kinds, fm.key]; }), h('span', { class: 'muted' }, fm.help))))),
          h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('Trim each plot of a trial (m), for example to keep clear of the edges; a minus sign grows it')),
            h('div', { class: 'tb-grid' }, input('ex-left', tx('Left'), o.inset, 'left', '', 'decimal'), input('ex-right', tx('Right'), o.inset, 'right', '', 'decimal'), input('ex-bottom', tx('Bottom (towards row 1)'), o.inset, 'bottom', '', 'decimal'), input('ex-top', tx('Top'), o.inset, 'top', '', 'decimal'))),
          h('div', { class: 'field' }, h('div', { class: 'lab' }, tx('What of each field')), h('div', { class: 'seg', id: 'ex-parts' }, chip('ex-plots', tx('Plots'), () => o.plots, () => { o.plots = !o.plots; }), chip('ex-lines', tx('Lines and AB lines'), () => o.lines, () => { o.lines = !o.lines; }), chip('ex-points', tx('Points'), () => o.points, () => { o.points = !o.points; }), chip('ex-frame', tx('The frame around each trial'), () => o.frame, () => { o.frame = !o.frame; }))),
        ] : [
          seg('mc-kind', tx('Machine'), [{ key: 'wintersteiger', label: tx('WINTERSTEIGER plot seeder') }, { key: 'trimble', label: tx('Trimble display (AgGPS)') }], m.kind, (k) => { m.kind = k; }),
          ...(m.kind === 'wintersteiger' ? [h('p', { class: 'muted' }, tx('One zip with the plots of the ticked fields in longitude and latitude and the columns ROW, COL, NAME and your plot data. A field that came from a file is written as it is. Put it in a folder named WINTERSTEIGER on the memory stick.'))] : [
            h('p', { class: 'muted' }, tx('A zip holding the AgGPS folder, one field folder per ticked field, with its plots and its lines. Unzip it onto the memory stick so that AgGPS is at the top.')),
            h('div', { class: 'tb-grid' }, input('mc-client', tx('Client'), m, 'client', 'Client'), farmInput(m, farmHere), ...(sel.length === 1 ? [input('mc-field', tx('Field'), m, 'field', sel[0].name)] : []), input('mc-practice', tx('Work'), m, 'practice', 'Sowing')),
            h('div', { class: 'seg' }, chip('mc-tmx', tx('For a TMX-2050: one area per machine pass'), () => m.tmx, () => { m.tmx = !m.tmx; }, !hasMachine), chip('mc-outlines', tx('Plot outlines as lines'), () => m.outlines, () => { m.outlines = !m.outlines; }),
              chip('mc-swaths', tx('Guidance lines also as swaths'), () => m.swaths, () => { m.swaths = !m.swaths; }), chip('mc-point', tx('A point in the first plot'), () => m.firstPoint, () => { m.firstPoint = !m.firstPoint; })),
            hasMachine ? null : h('p', { class: 'muted' }, tx('The TMX-2050 layout needs a machine in the design (working width and sections).')),
          ]),
          h('p', { class: 'note warn', id: 'mc-note' }, tx('These files are laid out as MiniGIS writes them, but they have not been tried on a machine yet. Try one on the machine before the season depends on it.')),
        ]),
        seg('xp-bounds', o.tab === 'machine' ? tx('Field boundaries (Trimble: the Boundary file)') : tx('Field boundaries, one polygon per field'), BOUNDARY_CHOICES, o.boundaries, (k) => { o.boundaries = k; }),
        o.tab === 'files' && o.boundaries !== 'none' ? h('div', { class: 'seg' }, chip('xp-only', tx('Only the boundaries, no plots (field outlines for Google My Maps)'), () => o.only, () => { o.only = !o.only; })) : '',
        h('p', { class: 'muted' }, tx('A trial\'s boundary is its frame; another field\'s boundary is the rectangle around its plots. The map shows exactly what is written.')),
      );
      const list = left.querySelector('#xp-fields');
      if (list) list.scrollTop = at.list;
      left.scrollTop = at.side;
      refresh();
    }

    go.onclick = () => {
      try {
        const out = build(), real = out.files;
        const one = real.length === 1 && !real[0].name.includes('/') && o.tab !== 'machine';
        const name = one ? real[0].name : out.zipName;
        download(name, one ? real[0].bytes : makeZip(real, new Date()), one ? 'application/octet-stream' : 'application/zip');
        sheet.close();
        toast([tx`Saved ${name}: ${out.summary}.`, ...out.notes].join(' '), out.notes.length ? 'warn' : '');
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    };
    draw();
    setTimeout(() => { map.updateSize(); fitAll(); }, 120);
    return sheet;
  }
  return { open };
}
