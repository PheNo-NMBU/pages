// A map sheet to print or save as PDF at a fixed scale. The numbers are in ../print.js; the picture
// of the map is drawn by mapview.renderAt at the exact ground size, so 1:500 on paper is 1:500.

import { tx, locale } from '../../mgis2x/i18n.js';
import { dock } from './dock.js';
import { $, download, esc, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import { transformer, zoneName } from '../crs.js';
import * as P from '../print.js';

/** @param app {{S, mapview, toast, layerColour: (group) => string}} */
export function setupPrint(app) {
  const { S, mapview, toast } = app;
  const o = { paper: 'A4', landscape: true, scale: 0, title: '' };      // scale 0: the one that fits the view

  const scaleNow = () => (o.scale || P.fitScale(...mapview.viewSize(), P.layout({ ...o, scale: 1000 }).mapMm));
  const frame = () => {
    const l = P.layout({ ...o, scale: scaleNow() }), c = mapview.viewCenter(), [w, hgt] = l.groundM;
    mapview.setMarks([{ kind: 'area', coords: [[c[0] - w / 2, c[1] - hgt / 2], [c[0] + w / 2, c[1] - hgt / 2], [c[0] + w / 2, c[1] + hgt / 2], [c[0] - w / 2, c[1] + hgt / 2]], dash: true, color: '#2563eb', text: P.scaleText(l.groundM[0] / l.mapMm[0] * 1000) }]);
    return l;
  };

  function visibleSeasons() {
    const ws = S().ws;
    return ws.groups.filter((g) => g.visible && g.fields.some((f) => ws.fields[f]?.visible !== false));
  }

  /** The page itself, put in the document for the browser's print. */
  function buildPage(canvas, l, scale, center) {
    $('#printsheet')?.remove();
    const ws = S().ws, zone = ws.zone, toLL = zone ? transformer(zone, 4326) : null, ll = toLL ? toLL(center.slice()) : null;
    const bar = P.scaleBar(scale, Math.min(70, l.mapMm[0] / 3)), step = bar.mm / bar.steps;
    const barSvg = `<svg width="${bar.mm + 16}mm" height="9mm" viewBox="0 0 ${bar.mm + 16} 9" aria-label="${tx`Scale bar`}">${Array.from({ length: bar.steps }, (_, i) => `<rect x="${2 + i * step}" y="1" width="${step}" height="2" fill="${i % 2 ? '#fff' : '#111'}" stroke="#111" stroke-width="0.2"/>`).join('')}<text x="2" y="7" font-size="2.6">0</text><text x="${2 + bar.mm}" y="7" font-size="2.6" text-anchor="middle">${P.barText(bar.metres)}</text></svg>`;
    const north = `<svg class="ps-north" viewBox="0 0 20 28" width="9mm" height="12.6mm" aria-label="${tx`Grid north`}"><path d="M10 1 17 22 10 17 3 22Z" fill="#111" stroke="#fff" stroke-width="1"/><text x="10" y="27.5" font-size="7" text-anchor="middle" font-weight="700" fill="#111">N</text></svg>`;
    const legend = visibleSeasons().slice(0, 8).map((g) => `<span class="ps-key"><i style="background:${esc(g.style.color)}"></i>${esc(g.name)}</span>`).join('');
    const img = h('div', { class: 'ps-map', style: `width:${l.mapMm[0]}mm;height:${l.mapMm[1]}mm` });
    canvas.style.width = '100%'; canvas.style.height = '100%'; canvas.id = 'print-canvas';
    img.append(canvas);
    img.insertAdjacentHTML('beforeend', north);
    const page = h('div', { id: 'printsheet', 'data-scale': String(scale), 'data-paper': `${o.paper} ${o.landscape ? 'landscape' : 'portrait'}` });
    page.innerHTML = `<style>@page { size: ${l.page[0]}mm ${l.page[1]}mm; margin: 0; }</style>
      <div class="ps-page" style="width:${l.page[0]}mm;height:${l.page[1]}mm;padding:${P.MARGIN}mm">
        <div class="ps-head" style="height:${P.HEADER}mm"><div class="ps-title">${esc(o.title || tx('Field map'))}</div><div class="ps-sub">${esc(new Date().toLocaleDateString(locale()))}${visibleSeasons().length ? ` · ${esc(visibleSeasons().map((g) => g.name).join(', '))}` : ''}</div></div>
        <div class="ps-slot"></div>
        <div class="ps-foot" style="height:${P.FOOTER}mm">
          <div class="ps-scale"><b>${P.scaleText(scale)}</b> ${tx`on ${o.paper}${barSvg}`}<div class="ps-small">${tx`Print at 100 % (actual size) for the scale to hold.`}</div></div>
          <div class="ps-legend">${legend}</div>
          <div class="ps-small ps-where">${tx`Centre ${center[0].toFixed(1)} E, ${center[1].toFixed(1)} N${zone ? `, ${esc(zoneName(zone))}` : ''}${ll ? `<br>${ll[1].toFixed(6)}, ${ll[0].toFixed(6)}` : ''}`}<br>${tx`Field Trial Planner`}</div>
        </div>
      </div>`;
    page.querySelector('.ps-slot').replaceWith(img);
    document.body.append(page);
    return page;
  }

  let busy = false;      // while the page is drawn the map moves: the frame is not drawn again then
  async function prepare(sheet) {
    const scale = scaleNow(), l = P.layout({ ...o, scale }), center = mapview.viewCenter();
    const status = $('#print-status');
    status.textContent = tx('Drawing the map at the size of the paper…');
    $('#print-make').disabled = true;
    let canvas;
    busy = true;
    try { canvas = await mapview.renderAt({ center, ground: l.groundM, px: l.px }); } catch (e) { busy = false; status.textContent = tx`The map could not be drawn: ${e.message}`; $('#print-make').disabled = false; return; }
    busy = false;
    frame();
    buildPage(canvas, l, scale, center);
    const prev = h('canvas', { id: 'print-preview', width: 600, height: Math.round(600 * canvas.height / canvas.width) });
    prev.getContext('2d').drawImage(canvas, 0, 0, prev.width, prev.height);
    status.replaceChildren(h('div', {}, tx`${P.scaleText(scale)} on ${o.paper} ${o.landscape ? 'landscape' : 'portrait'}: the map is ${Math.round(l.mapMm[0])} × ${Math.round(l.mapMm[1])} mm and shows ${l.groundM[0].toFixed(0)} × ${l.groundM[1].toFixed(0)} m of ground.`), prev);
    $('#print-make').disabled = false;
    sheet.foot.replaceChildren(
      h('button', { class: 'btn', id: 'print-png', onclick: () => canvas.toBlob((b) => { if (b) download('map.png', b, 'image/png'); else toast(tx('This browser could not save the picture.'), 'warn'); }, 'image/png') }, tx('Save the map as a picture')),
      h('button', { class: 'btn primary', id: 'print-go', onclick: () => window.print() }, tx('Print or save as PDF')));
  }

  function open() {
    if (!S().ws.zone) { toast(tx('Add a layer or a picture first.'), 'warn'); return; }
    if (!o.title) o.title = visibleSeasons()[0]?.name || tx('Field map');
    let stopMove = null;
    const chips = (label, opts, cur, onPick, id) => h('div', { class: 'field' }, h('div', { class: 'lab' }, label), h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label, id },
      opts.map(([key, text]) => h('button', { class: 'chip', role: 'radio', 'data-key': String(key), 'aria-checked': String(key === cur), onclick: () => { onPick(key); draw(); } }, text))));
    const body = h('div', { id: 'print-form' }), foot = h('div', { class: 'row' });
    function draw() {
      const l = frame(), fits = o.scale ? '' : tx` (now ${P.scaleText(scaleNow())})`;
      body.replaceChildren(
        h('label', { class: 'field' }, h('span', { class: 'lab' }, tx('Title')), h('input', { class: 'textfield', id: 'print-title', value: o.title, oninput: (e) => { o.title = e.target.value; } })),
        chips(tx('Paper'), [['A4', 'A4'], ['A3', 'A3']], o.paper, (v) => { o.paper = v; }, 'print-paper'),
        chips(tx('Turned'), [[true, tx('Landscape')], [false, tx('Portrait')]], o.landscape, (v) => { o.landscape = v; }, 'print-turn'),
        chips(tx('Scale'), [[0, tx`Fits the view${fits}`], ...[200, 500, 1000, 2000, 5000].map((x) => [x, P.scaleText(x)])], P.SCALES.includes(o.scale) || !o.scale ? o.scale : -1, (v) => { o.scale = v; }, 'print-scale'),
        h('label', { class: 'field' }, h('span', { class: 'lab' }, tx('Or another scale: 1 to')), h('input', { class: 'textfield', id: 'print-custom', inputmode: 'numeric', value: o.scale && ![200, 500, 1000, 2000, 5000].includes(o.scale) ? String(o.scale) : '', placeholder: tx('for example 750'),
          onchange: (e) => { const v = Math.round(Number(String(e.target.value).replace(/\s/g, ''))); if (v >= 50 && v <= 1000000) { o.scale = v; draw(); } } })),
        h('p', { class: 'muted' }, tx`The dashed frame on the map is what goes on the paper: ${l.groundM[0].toFixed(0)} × ${l.groundM[1].toFixed(0)} m. Move the map to place it.`),
        h('div', { class: 'row' }, h('button', { class: 'btn', id: 'print-make', onclick: () => prepare(sheet) }, tx('Make the page'))),
        h('div', { id: 'print-status', class: 'muted' }));
      foot.replaceChildren();
    }
    const sheet = openSheet({ title: tx('Print a map'), body, foot, onClose: () => { stopMove?.(); mapview.setMarks([]); } });
    sheet.foot = foot;
    dock(sheet);
    sheet.body.style.overflow = 'auto';
    draw();
    stopMove = mapview.onMoveEnd(() => { if (busy) return; if (!o.scale) draw(); else frame(); });
  }

  return { open, options: () => ({ ...o }) };
}
