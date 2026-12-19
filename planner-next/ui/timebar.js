// Through time: the slider along the bottom of the map (throughtime.js has the logic). It steps through the flight
// dates of the orthomosaics and the Sentinel-2 passes over the map. It only changes what is shown while it is open:
// the switches in the list of images and the chosen background come back when it closes.
import { $, h } from '../../mgis2x/ui/dom.js';
import { passAt, passSpan, stopNear, stopText, timeStops } from '../throughtime.js';
import { SAT_PRESETS, satelliteBackground } from '../satellite.js';

export function setupTimebar({ S, store, mapview, satPref, fetchPasses }) {
  const bar = $('#timebar'), btn = $('#btn-time');
  let stops = [], passes = [], at = -1, open = false, searched = '', busy = false;

  const ready = () => S().images.filter((r) => r.status === 'ready');
  const source = () => { const p = satPref(), preset = SAT_PRESETS.find((x) => x.id === p.preset); return preset?.dated && String(p.key || '').trim() ? p : null; };

  function show(k) {
    if (!stops.length) { store.set({ timeView: { at: '', ids: [], bg: null } }); update(); return; }
    at = Math.max(0, Math.min(stops.length - 1, k));
    const s = stops[at], p = passAt(stops, at), src = source();
    const bg = p && src ? satelliteBackground({ ...src, when: 'date', date: p.date }) : null;
    store.set({ timeView: { at: s.date, ids: s.orthoIds, bg } });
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
    $('#time-label').textContent = n ? stopText(stops, at) : 'No dates yet: orthomosaics need the flight date at the start of the name (20260614 …).';
  }

  function rebuild() {
    const was = stops[at]?.date || '';
    stops = timeStops(ready(), passes);
    at = stopNear(stops, was);
    paint();
    show(at);
  }

  async function search() {
    const src = source();
    if (!src) { searched = 'none'; paint(); return; }
    const bbox = mapview.viewExtent3857?.();
    if (!bbox || (bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) > 4e10) { searched = 'zoom'; paint(); return; }
    busy = true; paint();
    try {
      const { from, to } = passSpan(ready());
      passes = await fetchPasses(src, bbox, from, to);
      searched = 'done';
    } catch (ex) { searched = `failed:${ex.message || 'no answer'}`; }
    busy = false;
    rebuild();
  }

  function paint() {
    btn.setAttribute('aria-pressed', String(open));
    bar.hidden = !open;
    if (!open) return;
    const n = stops.length;
    let status = '';
    if (busy) status = 'Looking for Sentinel-2 pictures over the map…';
    else if (searched === 'none') status = 'Only your orthomosaics. For Sentinel-2 dates, choose Copernicus Sentinel-2 under Settings, Satellite imagery.';
    else if (searched === 'zoom') status = 'Zoom in to your fields, then Search here, to add the Sentinel-2 dates.';
    else if (searched.startsWith('failed:')) status = `Sentinel-2 dates could not be read (${searched.slice(7)}).`;
    else if (searched === 'done') status = `${passes.length} Sentinel-2 date${passes.length === 1 ? '' : 's'} with at most the cloud set under Settings.`;
    const ticks = stops.map((s, k) => h('span', { class: `tb-tick${s.orthoIds.length ? ' ortho' : ''}${s.pass ? ' pass' : ''}`, style: `left: ${n > 1 ? (k / (n - 1)) * 100 : 50}%` }));
    bar.replaceChildren(
      h('div', { class: 'tb-row' },
        h('button', { class: 'btn', id: 'time-prev', 'aria-label': 'Earlier', title: 'Earlier (←)', disabled: at <= 0, onclick: () => show(at - 1) }, '‹'),
        h('div', { class: 'tb-track' },
          h('input', { type: 'range', id: 'time-range', min: '0', max: String(Math.max(0, n - 1)), step: '1', value: String(Math.max(0, at)), disabled: !n, 'aria-label': 'Date', 'aria-valuetext': stopText(stops, at),
            oninput: (e) => show(Number(e.target.value)) }),
          h('div', { class: 'tb-ticks', 'aria-hidden': 'true' }, ticks)),
        h('button', { class: 'btn', id: 'time-next', 'aria-label': 'Later', title: 'Later (→)', disabled: at >= n - 1, onclick: () => show(at + 1) }, '›'),
        h('button', { class: 'btn', id: 'time-close', 'aria-label': 'Close the slider', title: 'Close: the map shows your own choice again', onclick: close }, '×')),
      h('div', { class: 'tb-row tb-text' },
        h('b', { id: 'time-label' }, n ? stopText(stops, at) : 'No dates yet: orthomosaics need the flight date at the start of the name (20260614 …).'),
        h('span', { class: 'muted', id: 'time-status' }, status),
        source() ? h('button', { class: 'btn', id: 'time-search', disabled: busy, onclick: search }, 'Search here') : null));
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

  return { open: openBar, close, isOpen: () => open, stops: () => stops, at: () => at, show };
}
