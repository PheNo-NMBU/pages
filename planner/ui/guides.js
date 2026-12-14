// Guide lines: drawing one on the map, the list in the panel, a guide's sheet, and picking a line
// for a trial to lie along. Rules are in ../guides.js; the map work is in ../mapview.js.

import { $, esc, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import * as G from '../guides.js';

/** @param app {{S, setWs, mapview, toast, ask, confirmSheet, nameSheet, closeLayerSheet}} */
export function setupGuides(app) {
  const { S, setWs, mapview, toast, ask, confirmSheet, nameSheet } = app;
  const bar = h('div', { class: 'modebar', id: 'modebar', hidden: true, role: 'status' });
  document.body.append(bar);
  let ending = null;      // what to do when the mode on the map ends without a result

  function showBar(text) {
    bar.replaceChildren(h('span', { id: 'modebar-text' }, text), h('button', { class: 'btn small', id: 'modebar-cancel', onclick: () => stop() }, 'Cancel'));
    bar.hidden = false;
    $('#empty')?.setAttribute('hidden', '');      // the welcome card would be in the way of the taps
  }
  function stop() {
    mapview.stopMode();
    bar.hidden = true;
    const fn = ending; ending = null;
    fn?.();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !bar.hidden) { e.preventDefault(); e.stopPropagation(); stop(); } }, true);
  const zone = () => S().ws.zone || mapview.getZone();
  const add = (line, name = '') => {
    try {
      const ws = G.addGuide(S().ws, line, zone(), name);
      setWs(ws);
      return ws.guides.at(-1);
    } catch (e) { toast(e.message, 'bad'); return null; }
  };

  /** Draw a guide line with two taps. */
  function draw() {
    app.closeLayerSheet();
    stop();
    showBar('Tap where the line starts. Corners and line ends catch the point.');
    mapview.startDraw({
      onStage: () => showBar('Tap where the line ends.'),
      onDone: (a, b) => { bar.hidden = true; ending = null; const g = add({ a, b }); if (g) toast(`${g.name}: ${G.guideText(g)}. Tap it for parallel and right-angle lines.`); },
    });
  }

  /** Ask the user to tap a line on the map. Resolves with [a, b] in the map's zone, or null when given up. */
  function pickLine(text) {
    stop();
    return new Promise((resolve) => {
      ending = () => resolve(null);
      showBar(text);
      mapview.startPick({
        onMiss: () => showBar(`${text} There was no line under that tap.`),
        onPick: (line) => { bar.hidden = true; ending = null; resolve(line); },
      });
    });
  }

  const metres = async (title, initial) => {
    const t = await nameSheet(title, initial, 'Add');
    if (t === null || t === undefined || t === '') return null;
    const v = Number(String(t).trim().replace(',', '.'));
    if (!Number.isFinite(v) || v === 0) { toast('Type a distance in metres, such as 12.5 or -3.', 'bad'); return null; }
    return v;
  };

  /** What can be done with one guide line. */
  async function guideSheet(id) {
    const g = (S().ws.guides || []).find((x) => x.id === id);
    if (!g) return;
    const key = await ask(`${g.name}: ${G.guideText(g)}`, [
      { key: 'parallel', label: 'Add a parallel line…', sub: 'At a distance you type; left of the line is positive' },
      { key: 'perp-a', label: 'Add a line at a right angle, at its start' },
      { key: 'perp-b', label: 'Add a line at a right angle, at its end' },
      { key: 'reverse', label: 'Turn its direction around', sub: 'Start and end change places' },
      { key: 'zoom', label: 'Zoom to' }, { key: 'rename', label: 'Rename…' },
      { key: 'remove', label: 'Delete…', danger: true },
    ]);
    const now = () => (S().ws.guides || []).find((x) => x.id === id);
    if (key === 'parallel') { const d = await metres(`Parallel to ${g.name}: distance in metres (a minus sign puts it on the right)`, '3'); if (d !== null && now()) add(G.parallelLine(now(), d)); }
    else if (key === 'perp-a' || key === 'perp-b') { const d = await metres('Length in metres (a minus sign points it to the right)', G.guideInfo(g).length.toFixed(2)); if (d !== null && now()) add(G.perpendicularLine(now(), key === 'perp-a' ? 'a' : 'b', d)); }
    else if (key === 'reverse') setWs(G.reverseGuide(S().ws, id));
    else if (key === 'zoom') { app.closeLayerSheet(); mapview.fit([Math.min(g.a[0], g.b[0]), Math.min(g.a[1], g.b[1]), Math.max(g.a[0], g.b[0]), Math.max(g.a[1], g.b[1])]); }
    else if (key === 'rename') { const name = await nameSheet('Rename the line', g.name); if (name) setWs(G.renameGuide(S().ws, id, name)); }
    else if (key === 'remove') { if (await confirmSheet('Delete this guide line?', `"${g.name}" leaves the map. Trials laid along it stay where they are.`, 'Delete')) setWs(G.removeGuide(S().ws, id)); }
  }

  /** The panel's section, as HTML (the panel is drawn from text). */
  function panelHtml() {
    const guides = S().ws.guides || [];
    let out = '<div class="psec"><h3>Guide lines</h3><button class="btn small" data-act="new-guide">Draw a line</button></div>';
    if (!guides.length) out += '<div class="pnote">Draw a line along a field edge or a tramline, then lay a trial along it.</div>';
    for (const g of guides) out += `<div class="prow" data-guide="${esc(g.id)}"><button class="grow" data-act="l-menu" data-id="${esc(g.id)}"><i class="swatch" style="background:#d97706"></i><span><div class="pname">${esc(g.name)}</div><div class="psub">${esc(G.guideText(g))}</div></span></button>
      <button class="iconbtn" data-act="l-menu" data-id="${esc(g.id)}" aria-label="More for ${esc(g.name)}">⋯</button></div>`;
    return out;
  }

  return { draw, pickLine, guideSheet, panelHtml, busy: () => !bar.hidden };
}
