// Through time: the slider along the bottom of the map (throughtime.js has the logic). It steps through the flight
// dates of the orthomosaics and the Sentinel-2 passes over the map. It only changes what is shown while it is open:
// the switches in the list of images and the chosen background come back when it closes.
import { tx } from '../../mgis2x/i18n.js';
import { $, h } from '../../mgis2x/ui/dom.js';
import { passAt, passSpan, stopNear, stopText, timeStops } from '../throughtime.js';
import { SAT_PRESETS, satelliteBackground } from '../satellite.js';
import { keptPasses } from '../satstore.js';

/** How far back the newest earlier pass may be taken from where a date's own pass has no picture. */
export const FILL_DAYS = 60;

export function setupTimebar({ S, store, mapview, satPref, fetchPasses, kept = null }) {
  const bar = $('#timebar'), btn = $('#btn-time');
  let stops = [], passes = [], at = -1, open = false, searched = '', busy = false, layer = '', showing = 0, fromHere = false;
  const label = () => `${stopText(stops, at)}${fromHere ? tx(' · kept here') : ''}`;

  const ready = () => S().images.filter((r) => r.status === 'ready');
  const source = () => { const p = satPref(), preset = SAT_PRESETS.find((x) => x.id === p.preset); return preset?.dated && String(p.key || '').trim() ? p : null; };

  const layers = () => [...new Set((kept?.areas() || []).flatMap((a) => a.layers))];

  async function show(k) {
    if (!stops.length) { store.set({ timeView: { at: '', ids: [], bg: null, kept: [] } }); update(); return; }
    at = Math.max(0, Math.min(stops.length - 1, k));
    const s = stops[at], p = passAt(stops, at), src = source(), turn = ++showing;
    // a kept picture of that date shows from this browser; otherwise the source is asked for it
    const mine = p?.kept && kept ? (await kept.shownAt(p.date, layer)).filter((x) => x.date === p.date) : [];
    if (turn !== showing || !open) return;      // the slider moved on meanwhile
    // the source's picture of that date fills the whole map (parts its pass missed come from the newest earlier
    // pass); a kept picture lies on top of it, and is all there is without a network
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    const bg = p && src && (online || !mine.length) ? satelliteBackground({ ...src, when: 'date', date: p.date }, { fillDays: FILL_DAYS }) : null;
    store.set({ timeView: { at: s.date, ids: s.orthoIds, bg, kept: mine } });
    fromHere = mine.length > 0;
    update();
  }

  /** The parts that change with each step; the slider itself stays, so it can be dragged. */
  function update() {
    const r = $('#time-range'), n = stops.length;
    if (!r) return;
    if (Number(r.value) !== at) r.value = String(Math.max(0, at));
    r.setAttribute('aria-valuetext', stopText(stops, at));
    $('#time-prev').disabled = at <= 0;
    $('#time-next').disabled = at >= n - 1;
    $('#time-label').textContent = n ? label() : tx('No dates yet: orthomosaics need the flight date at the start of the name (20260614 …).');
  }

  function rebuild() {
    const was = stops[at]?.date || '';
    const all = new Map(passes.map((p) => [p.date, p]));
    for (const p of keptPasses(kept?.areas())) all.set(p.date, { ...(all.get(p.date) || {}), ...p });
    stops = timeStops(ready(), [...all.values()]);
    at = stopNear(stops, was);
    paint();
    show(at);
  }

  async function search() {
    const src = source();
    if (!src) { searched = 'none'; rebuild(); return; }
    const bbox = mapview.viewExtent3857?.();
    if (!bbox || (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) > 4e10) { searched = 'zoom'; paint(); return; }
    busy = true; paint();
    try {
      const { from, to } = passSpan(ready());
      passes = await fetchPasses(src, bbox, from, to);
      searched = 'done';
    } catch (ex) { searched = `failed:${ex.message || tx('no answer')}`; }
    busy = false;
    rebuild();
  }

  function paint() {
    btn.setAttribute('aria-pressed', String(open));
    bar.hidden = !open;
    if (!open) return;
    const n = stops.length;
    let status = '';
    if (busy) status = tx('Looking for Sentinel-2 pictures over the map…');
    else if (searched === 'none') status = kept?.areas().length ? tx('Your orthomosaics and the Sentinel-2 pictures kept in this browser.') : tx('Only your orthomosaics. For Sentinel-2 dates, choose Copernicus Sentinel-2 under Settings, Satellite imagery.');
    else if (searched === 'zoom') status = tx('Zoom in to your fields, then Search here, to add the Sentinel-2 dates.');
    else if (searched.startsWith('failed:')) status = tx`Sentinel-2 dates could not be read (${searched.slice(7)}).`;
    else if (searched === 'done') status = tx`${passes.length} Sentinel-2 date${passes.length === 1 ? '' : 's'} with at most the cloud set under Settings. Where a date's pass did not reach, the newest earlier picture fills in.`;
    const ticks = stops.map((s, k) => h('span', { class: `tb-tick${s.orthoIds.length ? ' ortho' : ''}${s.pass ? ' pass' : ''}${s.pass?.kept ? ' kept' : ''}`, style: `left: ${n > 1 ? (k / (n - 1)) * 100 : 50}%` }));
    bar.replaceChildren(
      h('div', { class: 'tb-row' },
        h('button', { class: 'btn', id: 'time-prev', 'aria-label': tx('Earlier'), title: tx('Earlier (←)'), disabled: at <= 0, onclick: () => show(at - 1) }, '‹'),
        h('div', { class: 'tb-track' },
          h('input', { type: 'range', id: 'time-range', min: '0', max: String(Math.max(0, n - 1)), step: '1', value: String(Math.max(0, at)), disabled: !n, 'aria-label': tx('Date'), 'aria-valuetext': stopText(stops, at),
            oninput: (e) => show(Number(e.target.value)) }),
          h('div', { class: 'tb-ticks', 'aria-hidden': 'true' }, ticks)),
        h('button', { class: 'btn', id: 'time-next', 'aria-label': tx('Later'), title: tx('Later (→)'), disabled: at >= n - 1, onclick: () => show(at + 1) }, '›'),
        h('button', { class: 'btn', id: 'time-close', 'aria-label': tx('Close the slider'), title: tx('Close: the map shows your own choice again'), onclick: close }, '×')),
      h('div', { class: 'tb-row tb-text' },
        h('b', { id: 'time-label' }, n ? stopText(stops, at) : tx('No dates yet: orthomosaics need the flight date at the start of the name (20260614 …).')),
        h('span', { class: 'muted', id: 'time-status' }, status),
        layers().length > 1 ? h('button', { class: 'btn', id: 'time-layer', title: tx('Which of the kept layers to show'), onclick: () => { const L = layers(); layer = L[(L.indexOf(layer || L[0]) + 1) % L.length]; paint(); show(at); } }, tx`Kept: ${layer || layers()[0]}`) : null,
        source() ? h('button', { class: 'btn', id: 'time-search', disabled: busy, onclick: search }, tx('Search here')) : null));
    update();
  }

  function openBar() {
    open = true; searched = ''; passes = [];
    rebuild();
    search();
  }
  function close() {
    open = false; stops = []; at = -1;
    store.set({ timeView: null });
    paint();
  }
  btn.addEventListener('click', () => (open ? close() : openBar()));
  // a picture added or removed while the slider is open becomes a stop or leaves
  let seen = null;
  store.subscribe(() => { const im = S().images; if (open && seen && im !== seen && im.length !== seen.length) rebuild(); seen = im; });

  return { open: openBar, close, isOpen: () => open, stops: () => stops, at: () => at, show, refresh: () => { if (open) rebuild(); } };
}
