// Guide lines: drawing one on the map, the list in the panel, a guide's sheet, and picking a line
// for a trial to lie along. Rules are in ../guides.js; the map work is in ../mapview.js.

import { tx } from '../../mgis2x/i18n.js';
import { SNAP_NAMES } from '../snapping.js';
import { $, esc, h } from '../../mgis2x/ui/dom.js';
import { openSheet } from '../../mgis2x/ui/sheet.js';
import * as G from '../guides.js';
import { lastPressed, pickColour } from './swatches.js';

/** @param app {{S, setWs, mapview, toast, ask, confirmSheet, nameSheet, closeLayerSheet}} */
export function setupGuides(app) {
  const { S, setWs, mapview, toast, ask, confirmSheet, nameSheet } = app;
  const bar = h('div', { class: 'modebar', id: 'modebar', hidden: true, role: 'status' });
  document.body.append(bar);
  let ending = null;      // what to do when the mode on the map ends without a result

  function showBar(text) {
    bar.replaceChildren(h('span', { id: 'modebar-text' }, text), app.snapSheet ? h('button', { class: 'btn small', id: 'modebar-snap', title: tx('What the point catches on'), onclick: () => app.snapSheet() }, tx('Snap…')) : null, h('button', { class: 'btn small', id: 'modebar-cancel', onclick: () => stop() }, tx('Cancel')));
    bar.hidden = false;
    $('#empty')?.setAttribute('hidden', '');      // the welcome card would be in the way of the taps
  }
  function stop() {
    mapview.stopMode();
    bar.hidden = true;
    const fn = ending; ending = null;
    fn?.();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !bar.hidden && !document.body.classList.contains('bars-away')) { e.preventDefault(); e.stopPropagation(); stop(); } }, true);
  const zone = () => S().ws.zone || mapview.getZone();
  const add = (line, name = '', group = '') => {
    try {
      const ws = G.addGuide(S().ws, line, zone(), name, undefined, group);
      setWs(ws);
      return ws.guides.at(-1);
    } catch (e) { toast(e.message, 'bad'); return null; }
  };

  /** Draw a guide line with two taps. */
  function draw() {
    app.closeLayerSheet();
    stop();
    showBar(tx('Tap where the line starts. It catches on corners, ends, midpoints and lines; Snap sets what.'));
    mapview.startDraw({
      onStage: (_n, _s, kind) => showBar(tx`${kind && SNAP_NAMES[kind] ? tx`Start caught: ${SNAP_NAMES[kind]}. ` : ''}Tap where the line ends.`),
      onDone: (a, b) => { bar.hidden = true; ending = null; const g = add({ a, b }); if (g) toast(tx`${g.name}: ${G.guideText(g)}. Tap it for parallel and right-angle lines.`); },
    });
  }

  /** Ask the user to tap a line on the map. Resolves with [a, b] in the map's zone, or null when given up. */
  function pickLine(text, opts = {}) {
    stop();
    return new Promise((resolve) => {
      ending = () => resolve(null);
      showBar(text);
      mapview.startPick({
        ...opts,
        onMiss: () => showBar(tx`${text} There was no line under that tap.`),
        onPick: (line) => { bar.hidden = true; ending = null; resolve(line); },
      });
    });
  }

  /** Ask the user to tap a place on the map; with `snap` it catches like a point being drawn. Resolves with [x, y] in the map's zone, or null when given up. */
  function pickPoint(text, snap = false) {
    stop();
    return new Promise((resolve) => {
      ending = () => resolve(null);
      showBar(text);
      mapview.startPoint({ snap, onPoint: (at) => { bar.hidden = true; ending = null; resolve(at); } });
    });
  }

  const metres = async (title, initial) => {
    const t = await nameSheet(title, initial, tx('Add'));
    if (t === null || t === undefined || t === '') return null;
    const v = Number(String(t).trim().replace(',', '.'));
    if (!Number.isFinite(v) || v === 0) { toast(tx('Type a distance in metres, such as 12.5 or -3.'), 'bad'); return null; }
    return v;
  };

  /** What can be done with one guide line. */
  async function guideSheet(id) {
    const g = (S().ws.guides || []).find((x) => x.id === id);
    if (!g) return;
    const key = await ask(`${g.name}: ${G.guideText(g)}`, [
      { key: 'parallel', label: tx('Add a parallel line…'), sub: tx('At a distance you type; left of the line is positive') },
      { key: 'perp-a', label: tx('Add a line at a right angle, at its start') },
      { key: 'perp-b', label: tx('Add a line at a right angle, at its end') },
      { key: 'reverse', label: tx('Turn its direction around'), sub: tx('Start and end change places') },
      { key: 'group', label: tx('Put in a group…'), sub: g.group ? tx`Now in "${g.group}"` : tx('Groups are switched on and off together') },
      { key: 'colour', label: tx('Colour…'), sub: g.color ? tx`Its own: ${g.color}` : tx('Now the colour of its group') },
      { key: 'toggle', label: g.off ? tx('Show on the map') : tx('Hide on the map') },
      { key: 'zoom', label: tx('Zoom to') }, { key: 'rename', label: tx('Rename…') },
      { key: 'remove', label: tx('Delete…'), danger: true },
    ]);
    const now = () => (S().ws.guides || []).find((x) => x.id === id);
    if (key === 'parallel') { const d = await metres(tx`Parallel to ${g.name}: distance in metres (a minus sign puts it on the right)`, '3'); if (d !== null && now()) add(G.parallelLine(now(), d), '', now().group); }
    else if (key === 'perp-a' || key === 'perp-b') { const d = await metres(tx('Length in metres (a minus sign points it to the right)'), G.guideInfo(g).length.toFixed(2)); if (d !== null && now()) add(G.perpendicularLine(now(), key === 'perp-a' ? 'a' : 'b', d), '', now().group); }
    else if (key === 'reverse') setWs(G.reverseGuide(S().ws, id));
    else if (key === 'toggle') setWs(G.toggleGuide(S().ws, id));
    else if (key === 'colour') { const c = await pickColour({ anchor: lastPressed(), title: tx`Colour of ${g.name}`, colours: G.GUIDE_COLOURS, value: g.color || '-', none: tx('The colour of its group'), custom: false }); if (c) setWs(G.setGuideColor(S().ws, id, c === '-' ? '' : c)); }
    else if (key === 'group') {
      const names = G.guideGroups(S().ws).map((x) => x.name).filter((n) => n && n !== g.group);
      const to = await ask(tx`Group for ${g.name}`, [...names.map((n) => ({ key: `=${n}`, label: n })), { key: '+new', label: tx('A new group…') }, ...(g.group ? [{ key: '-', label: tx('No group') }] : [])]);
      if (to === '+new') { const name = await nameSheet(tx('Name of the new group'), ''); if (name) setWs(G.setGuideGroup(S().ws, id, name)); }
      else if (to === '-') setWs(G.setGuideGroup(S().ws, id, ''));
      else if (to) setWs(G.setGuideGroup(S().ws, id, to.slice(1)));
    }
    else if (key === 'zoom') { app.closeLayerSheet(); mapview.fit([Math.min(g.a[0], g.b[0]), Math.min(g.a[1], g.b[1]), Math.max(g.a[0], g.b[0]), Math.max(g.a[1], g.b[1])]); }
    else if (key === 'rename') { const name = await nameSheet(tx('Rename the line'), g.name); if (name) setWs(G.renameGuide(S().ws, id, name)); }
    else if (key === 'remove') { if (await confirmSheet(tx('Delete this guide line?'), tx`"${g.name}" leaves the map. Trials laid along it stay where they are.`, tx('Delete'))) setWs(G.removeGuide(S().ws, id)); }
  }

  /** The menu of a group of guide lines. */
  async function groupSheet(name) {
    const grp = G.guideGroups(S().ws).find((x) => x.name === name);
    if (!grp || !name) return;
    const key = await ask(tx`${name}: ${grp.guides.length} line${grp.guides.length === 1 ? '' : 's'}`, [
      { key: 'zoom', label: tx('Zoom to') }, { key: 'rename', label: tx('Rename…') },
      { key: 'colour', label: tx('Colour of its lines…'), sub: tx('For every line that has no colour of its own') },
      { key: 'ungroup', label: tx('Take the lines out of the group'), sub: tx('The lines stay on the map') },
      { key: 'remove', label: tx('Delete the group and its lines…'), danger: true },
    ]);
    if (key === 'zoom') { const xs = grp.guides.flatMap((g) => [g.a[0], g.b[0]]), ys = grp.guides.flatMap((g) => [g.a[1], g.b[1]]); app.closeLayerSheet(); setWs(G.toggleGuideGroup(S().ws, name, true)); mapview.fit([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]); }
    else if (key === 'rename') { const to = await nameSheet(tx('Rename the group'), name); if (to) setWs(G.renameGuideGroup(S().ws, name, to)); }
    else if (key === 'ungroup') setWs(G.ungroupGuides(S().ws, name));
    else if (key === 'colour') { const cur = S().ws.guideColors?.[name] || G.GUIDE_COLOUR; const c = await pickColour({ anchor: lastPressed(), title: tx`Colour of the lines of ${name}`, colours: G.GUIDE_COLOURS, value: cur, custom: false }); if (c) setWs(G.setGuideGroupColor(S().ws, name, c === G.GUIDE_COLOUR ? '' : c)); }
    else if (key === 'remove') { if (await confirmSheet(tx('Delete this group?'), tx`"${name}" and its ${grp.guides.length} line${grp.guides.length === 1 ? '' : 's'} leave the map. Trials laid along them stay where they are.`, tx('Delete'))) setWs(G.removeGuideGroup(S().ws, name)); }
  }

  /** The panel's section, as HTML (the panel is drawn from text). */
  function panelHtml(sw) {
    const groups = G.guideGroups(S().ws);
    const any = (S().ws.guides || []).length, anyOn = G.visibleGuides(S().ws).length > 0;
    let out = `<div class="psec"><h3>${tx`Guide lines`}</h3>${any ? `<button class="btn small" data-act="lg-all" aria-pressed="${anyOn}" title="${tx`Show or hide every guide line`}">${anyOn ? tx('Hide all') : tx('Show all')}</button>` : ''}<button class="btn small" data-act="new-guide">${tx`Draw a line`}</button></div>`;
    if (!groups.length) out += `<div class="pnote">${tx`Draw a line along a field edge or a tramline, then lay a trial along it.`}</div>`;
    const grouped = groups.some((x) => x.name);
    const row = (g, sub) => `<div class="prow${sub ? ' sub' : ''}" data-guide="${esc(g.id)}">${sw(!g.off, 'l-toggle', g.id, tx`Show ${g.name}`)}<button class="grow" data-act="l-menu" data-id="${esc(g.id)}"><i class="swatch" style="background:${esc(G.guideColor(S().ws, g))}"></i><span><div class="pname">${esc(g.name)}</div><div class="psub">${esc(G.guideText(g))}</div></span></button>
      <button class="iconbtn" data-act="l-menu" data-id="${esc(g.id)}" aria-label="${tx`More for ${esc(g.name)}`}">⋯</button></div>`;
    for (const grp of groups) {
      if (grp.name) out += `<div class="prow ghead" data-guide-group="${esc(grp.name)}">${sw(grp.on, 'lg-toggle', grp.name, tx`Show the lines of ${grp.name}`)}<button class="grow" data-act="lg-menu" data-id="${esc(grp.name)}"><span><div class="pname">${esc(grp.name)}</div><div class="psub">${tx`${grp.guides.length} line${grp.guides.length === 1 ? '' : 's'}${grp.on ? '' : tx(' · hidden')}`}</div></span></button>
        <button class="iconbtn" data-act="lg-menu" data-id="${esc(grp.name)}" aria-label="${tx`More for ${esc(grp.name)}`}">⋯</button></div>`;
      else if (grouped) out += `<div class="prow ghead" data-guide-group="">${sw(grp.on, 'lg-toggle', '', tx('Show the lines in no group'))}<span class="grow"><div class="pname">${tx`Lines in no group`}</div><div class="psub">${tx`${grp.guides.length} line${grp.guides.length === 1 ? '' : 's'}${grp.on ? '' : tx(' · hidden')}`}</div></span></div>`;
      if (grp.on) for (const g of grp.guides) out += row(g, grouped);
    }
    return out;
  }

  return { draw, pickLine, pickPoint, guideSheet, groupSheet, panelHtml, busy: () => !bar.hidden };
}
