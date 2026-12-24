// Changing one shape of a layer: an offset copy, cutting it in two, joining it with a neighbour.
// The geometry is in ../geometry.js and works in metres in the map's zone; this turns the shape's own
// coordinates into the zone and back.

import { tx, logged } from '../../mgis2x/i18n.js';
import { dock } from './dock.js';
import { $, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import * as G from '../geometry.js';
import * as D from '../drawing.js';
import { shapesText } from '../featedit.js';
import { lengthText } from '../measure.js';

/** @param app {{S, mapview, toast, ask, confirmSheet, tools, shapes, updateLayer, toZone, fromZone}} */
export function setupShapeTools(app) {
  const { mapview, toast, ask, tools } = app;
  const feats = (fieldId, n) => app.shapes()[fieldId]?.[n]?.features || [];
  const kindOf = (fieldId, n) => app.S().ws.fields[fieldId]?.layers[n]?.kind;
  /** How the history names a change: 'Cut area 12 in "Buildings"'. */
  const said = (fieldId, n, index, line) => line(shapesText(feats(fieldId, n), [index], kindOf(fieldId, n)), app.S().ws.fields[fieldId].name);
  const asMark = (kind, coords) => ({ kind: kind === 'plots' ? 'area' : 'line', coords });

  /** Copies of a line or an area moved sideways by a distance, as new shapes of the same layer. */
  function offsetSheet(fieldId, n, index) {
    const kind = kindOf(fieldId, n), ft = feats(fieldId, n)[index], zc = ft && app.toZone(fieldId, ft.coords);
    if (!zc || !['plots', 'lines', 'ab'].includes(kind)) return;
    const area = kind === 'plots';
    let side = 1;
    const made = () => {
      const d = Number(String($('#off-dist').value).replace(',', '.')), copies = Math.max(1, Math.min(50, Math.round(Number($('#off-copies').value) || 1)));
      if (!(d > 0)) return { problem: tx('Give the distance in metres, more than 0.') };
      const out = [];
      for (let k = 1; k <= copies; k++) {
        const c = area ? G.offsetRing(zc, side * d * k) : G.offsetLine(zc, side * d * k);
        if (!c || c.length < (area ? 3 : 2)) return { problem: k === 1 ? tx('The area is too small to shrink that far.') : tx`Only ${k - 1} cop${k === 2 ? 'y fits' : 'ies fit'} inside.` };
        out.push(c);
      }
      return { out, d, copies };
    };
    const preview = () => { const r = made(); $('#off-note').textContent = r.problem || tx`${r.copies} cop${r.copies === 1 ? 'y' : 'ies'} ${lengthText(r.d)} apart, shown on the map.`; mapview.setMarks(r.problem ? [] : [{ ...asMark(kind, zc), color: '#2563eb' }, ...r.out.map((c) => ({ ...asMark(kind, c), dash: true }))]); };
    const sides = area ? [[tx('Outward'), 1], [tx('Inward'), -1]] : [[tx('To the left'), 1], [tx('To the right'), -1]];
    const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': tx('Which side') }, sides.map(([label, v]) => h('button', { class: 'chip', role: 'radio', 'data-side': String(v), 'aria-checked': String(v === side), onclick: () => { side = v; for (const b of seg.children) b.setAttribute('aria-checked', String(Number(b.dataset.side) === side)); preview(); } }, label)));
    const sheet = openSheet({ title: tx('Offset copy'), onClose: () => mapview.setMarks([]), body: [
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { class: 'lab', for: 'off-dist' }, tx('Distance, m')), h('input', { class: 'textfield', id: 'off-dist', type: 'text', inputmode: 'decimal', value: '3', oninput: preview })),
        h('div', { class: 'field' }, h('label', { class: 'lab', for: 'off-copies' }, tx('Copies')), h('input', { class: 'textfield', id: 'off-copies', type: 'number', min: '1', max: '50', value: '1', oninput: preview }))),
      seg,
      h('p', { class: 'muted', id: 'off-note' }, ''),
      h('p', { class: 'muted' }, area ? tx('Each copy is the whole outline grown or shrunk by the distance: use it for a headland or a margin.') : tx`Left and right as seen walking from the line's first point to its last. For a series of tramlines, give the spacing and the number of lines.`)],
    foot: h('button', { class: 'btn primary', id: 'off-save', onclick: () => {
      const r = made();
      if (r.problem) { $('#off-note').textContent = r.problem; return; }
      let list = feats(fieldId, n);
      const add = r.out.map((c) => { const f = D.newFeature(kind === 'plots' ? 'plots' : 'lines', app.fromZone(fieldId, c), D.nextLabel(kind === 'plots' ? 'plots' : 'lines', list), ft.attrs); list = [...list, f]; return f; });
      if (app.updateLayer(fieldId, n, { features: list }, said(fieldId, n, index, (what, layer) => logged`Made an offset copy of ${what} in "${layer}"`)) !== false) { sheet.close(); toast(tx`Added ${add.length} offset cop${add.length === 1 ? 'y' : 'ies'} to the layer.`); }
    } }, tx('Add the copies')) });
    dock(sheet);
    sheet.body.style.overflow = 'auto';
    preview();
  }

  /** Cut an area along a line of two taps, or a line at a tapped point. */
  function split(fieldId, n, index) {
    const kind = kindOf(fieldId, n), ft = feats(fieldId, n)[index], zc = ft && app.toZone(fieldId, ft.coords);
    if (!zc) return;
    tools.begin('split');
    mapview.setMarks([{ ...asMark(kind, zc), color: '#2563eb' }]);
    const replace = (pieces) => {
      tools.done(); mapview.setMarks([]);
      const list = feats(fieldId, n), out = [...list], made = [];
      out[index] = { ...ft, coords: app.fromZone(fieldId, pieces[0]) };
      for (const p of pieces.slice(1)) { const f = { ...D.newFeature(kind === 'plots' ? 'plots' : 'lines', app.fromZone(fieldId, p), D.nextLabel(kind === 'plots' ? 'plots' : 'lines', [...out, ...made])), attrs: { ...(ft.attrs || {}) } }; made.push(f); }
      if (app.updateLayer(fieldId, n, { features: [...out, ...made] }, said(fieldId, n, index, (what, layer) => logged`Cut ${what} in "${layer}"`)) !== false) toast(tx`Cut into ${pieces.length} pieces. The first keeps the name "${ft.label || tx('as it was')}"; the others are new shapes with the same values.`);
    };
    if (kind === 'plots') {
      tools.show(tx('Cut the area: tap two points on the cutting line. It runs on past both points.'), [tools.snapButton()]);
      mapview.startDraw({ onCancel: tools.gaveUp,
        onStage: () => tools.show(tx('Tap the second point of the cutting line.'), [tools.snapButton()]),
        onDone: (a, b) => { const pieces = G.splitRing(zc, a, b); if (pieces.length < 2) { tools.done(); mapview.setMarks([]); toast(tx('That line does not cross the area: nothing was cut.'), 'warn'); return; } replace(pieces); } });
    } else {
      tools.show(tx('Cut the line: tap where it should be cut.'), [tools.snapButton()]);
      mapview.startShape({ kind: 'points', onCancel: tools.gaveUp, onDone: (pts) => { const pieces = G.splitLine(zc, pts[0]); if (pieces.length < 2) { tools.done(); mapview.setMarks([]); toast(tx('That is at an end of the line: nothing was cut.'), 'warn'); return; } replace(pieces); } });
    }
  }

  /** Join a shape with one of its layer that touches it along an edge (areas) or at an end (lines). */
  async function merge(fieldId, n, index) {
    const kind = kindOf(fieldId, n), list = feats(fieldId, n), ft = list[index], zc = ft && app.toZone(fieldId, ft.coords);
    if (!zc) return;
    const area = kind === 'plots', tol = 0.02;
    const options = [];
    list.forEach((o, i) => {
      if (i === index || o.removed) return;
      const oc = app.toZone(fieldId, o.coords), joined = area ? G.mergeRings(zc, oc, tol) : G.joinLines(zc, oc, tol);
      if (joined) options.push({ i, joined, label: o.label || `${area ? tx('Area') : tx('Line')} ${i + 1}` });
    });
    if (!options.length) { toast(area ? tx('No other area of this layer shares an edge with this one. Draw with snapping on, so edges meet exactly.') : tx('No other line of this layer starts or ends where this one does.'), 'warn'); return; }
    let pick = options[0];
    if (options.length > 1) {
      const k = await ask(tx('Join with which?'), options.map((o) => ({ key: String(o.i), label: o.label })));
      if (k === null) return;
      pick = options.find((o) => String(o.i) === k);
    } else if (!(await app.confirmSheet(tx`Join with "${pick.label}"?`, tx`The two become one ${area ? 'area' : 'line'} with the name and values of "${ft.label || tx('this one')}".`, tx('Join')))) return;
    const out = list.map((x, i) => (i === index ? { ...x, coords: app.fromZone(fieldId, pick.joined) } : x)).filter((_, i) => i !== pick.i);
    if (app.updateLayer(fieldId, n, { features: out }, said(fieldId, n, index, (what, layer) => logged`Joined a neighbour to ${what} in "${layer}"`)) !== false) { mapview.setPicked(null); toast(tx('Joined.')); }
  }

  return { offsetSheet, split, merge };
}
