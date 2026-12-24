// The selected thing: a bar over the map with its name and the few things most often done with it, and ⋯ for all of it.
// A trial gets Move, Design, Labels and Export; another layer its table, colours and zoom. Each button opens the same
// sheet its menu entry opens, so nothing new is learnt here: it only puts the main work in sight.

import { tx } from '../../mgis2x/i18n.js';
import { $, esc } from '../../mgis2x/ui/dom.js';

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICONS = {
  move: svg('M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3'),
  design: svg('M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z'),
  labels: svg('M3 12V4h8l10 10-8 8zM7.5 7.5h.01'),
  export: svg('M12 3v12M7 10l5 5 5-5M4 19h16'),
  table: svg('M3 5h18v14H3zM3 10h18M3 15h18M9 5v14'),
  colour: svg('M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-1-1.5-1-2.5 1-1.5 2-1.5h2a4 4 0 0 0 4-4c0-4.4-4-8-9-8zM7.5 11h.01M10 7h.01M15 7h.01'),
  zoom: svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'),
};

/** @param app {{S, store, trials, openTable, styleSheet, fieldMenu, zoomToField, groupOf, clearSelection, selectionText, selectionMenu, readOnly}} */
export function setupInspector(app) {
  const bar = $('#inspector');
  let shown = '';
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-in]');
    if (!b) return;
    const id = app.S().selField, f = id && app.S().ws.fields[id];
    if (!f) return;
    const act = b.dataset.in;
    if (act === 'close') app.clearSelection();
    else if (act === 'name' || act === 'zoom') app.zoomToField(id);
    else if (act === 'move') app.trials.positionSheet(id);
    else if (act === 'design') app.trials.openBuilder(id);
    else if (act === 'labels') app.trials.labelsSheet(id);
    else if (act === 'export') app.trials.exportSheet(id);
    else if (act === 'sel') app.selectionMenu();
    else if (act === 'table') app.openTable(id);
    else if (act === 'colour') { const g = app.groupOf(id); if (g) app.styleSheet(g.id); }
    else if (act === 'more') (f.trial ? app.trials.trialMenu(id) : app.fieldMenu(id));
  });

  /** Drawn from the state: what is selected now. Hidden while a sheet covers the map or a tool runs. */
  // the height of the bar, so the map's buttons along the bottom of a phone can stand above it
  if (typeof ResizeObserver === 'function') new ResizeObserver(() => document.documentElement.style.setProperty('--insp-h', `${bar.hidden ? 0 : bar.offsetHeight}px`)).observe(bar);
  function paint() {
    const s = app.S(), id = s.selField, f = id && s.ws.fields[id];
    if (!f) { bar.hidden = true; shown = ''; document.documentElement.style.setProperty('--insp-h', '0px'); return; }
    const final = f.trial?.record?.final;
    // shapes of it selected on the map: one button for what can be done with them (the menu a right click on them opens)
    const look = !!app.readOnly?.();      // the master is only looked at: no button that changes something
    const picked = f.trial ? '' : app.selectionText?.(id) || '';
    const key = `${id}|${f.name}|${final}|${!!f.trial}|${picked}|${look}`;
    bar.hidden = false;
    if (key === shown) return;
    shown = key;
    const btn = (act, label, tip, icon) => `<button class="btn" data-in="${act}" id="in-${act}" title="${esc(tip)}">${ICONS[icon] || ''}<span>${label}</span></button>`;
    const acts = f.trial
      ? [final || look ? '' : btn('move', tx('Move'), tx('Move and turn the trial'), 'move'), final || look ? '' : btn('design', tx('Design'), tx('Rows, columns, sizes, lines and plot data'), 'design'), look ? '' : btn('labels', tx('Labels'), tx('Labels and plot kinds: border plots, plots taken out'), 'labels'), btn('export', tx('Export'), tx('Files for MiniGIS, Google My Maps, GIS and machines'), 'export')]
      : [picked ? btn('sel', `${esc(picked)}…`, tx('Move, delete or copy the selected shapes, and more'), 'move') : '', btn('table', tx('Table'), tx('Its shapes and their columns'), 'table'), look ? '' : btn('colour', tx('Colour'), tx('Colours and labels of its season'), 'colour'), btn('zoom', tx('Zoom to'), tx('Show all of it'), 'zoom')];
    bar.innerHTML = `<button class="in-name" data-in="name" title="${tx`Zoom to ${esc(f.name)}`}"><small>${f.trial ? (final ? tx('Trial, final') : tx('Trial')) : tx('Layer')}</small><b>${esc(f.name)}</b></button>`
      + `<div class="in-acts">${acts.join('')}</div>`
      + `<button class="btn icon" data-in="more" id="in-more" aria-label="${tx`Everything for ${esc(f.name)}`}" title="${tx`Everything for ${esc(f.name)}`}">⋯</button>`
      + `<button class="btn icon in-close" data-in="close" aria-label="${tx`Clear the selection`}" title="${tx`Clear the selection (Escape)`}">✕</button>`;
  }
  return { paint };
}
