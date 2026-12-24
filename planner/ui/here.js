// Where am I: the device's position on the map, how good it is (a phone alone, or a receiver with RTK correction
// that gives its fix to the browser), and which layer and plot it stands in.

import { tx } from '../../mgis2x/i18n.js';
import { h } from '../../mgis2x/ui/dom.js';
import { accuracyNote } from '../stakeout.js';
import { pointInPolygon } from '../trial/record.js';
import { transformer } from '../crs.js';

/** What kind of fix an accuracy (m) speaks of: an RTK receiver gives centimetres, a phone alone metres. */
export function fixKind(accuracy) {
  if (!(accuracy > 0)) return tx('Unknown');
  if (accuracy <= 0.05) return tx('RTK fix');
  if (accuracy <= 0.5) return tx('RTK float or corrected');
  return tx('GPS only');
}

export function setupHere({ mapview, toast, S, shapes, beforeStart = () => {} }) {
  let st = null;
  const button = () => document.getElementById('btn-here');
  function stop() {
    if (!st) return;
    if (st.watch !== null) navigator.geolocation.clearWatch(st.watch);
    st.panel.remove(); mapview.setPosition(null); st = null;
    button()?.setAttribute('aria-pressed', 'false');
  }
  /** The plot (or area) of a shown layer the point lies in, as text, or ''. */
  function standingIn(lonLat) {
    const ws = S().ws, all = shapes();
    for (const g of ws.groups) {
      if (g.visible === false) continue;
      for (const id of g.fields) {
        const f = ws.fields[id];
        if (!f || f.visible === false) continue;
        const to = transformer(4326, f.epsg);
        if (!to) continue;
        const p = to(lonLat.slice());
        for (let n = 0; n < (f.layers || []).length; n++) {
          if (f.layers[n].kind !== 'plots') continue;
          for (const ft of all[id]?.[n]?.features || []) {
            if (ft.removed || !Array.isArray(ft.coords) || ft.coords.length < 3) continue;
            if (pointInPolygon(p, ft.coords)) return `${f.name}${ft.label ? tx`, plot ${ft.label}` : ''}`;
          }
        }
      }
    }
    return '';
  }
  function start() {
    if (!('geolocation' in navigator)) { toast(tx('This browser gives no position.'), 'bad'); return; }
    beforeStart();
    const fix = h('div', { class: 'stake-dist', id: 'here-fix' }, tx('Waiting for a position…')), acc = h('div', { class: 'stake-acc', id: 'here-acc' }), inside = h('div', { id: 'here-in' }), at = h('div', { class: 'muted', id: 'here-at' });
    const follow = h('button', { class: 'chip', id: 'here-follow', 'aria-pressed': 'true', onclick: () => { st.follow = !st.follow; follow.setAttribute('aria-pressed', String(st.follow)); if (st.follow) draw(); } }, tx('Keep me in view'));
    const panel = h('div', { class: 'stake', id: 'here', role: 'status' }, h('div', { class: 'row' }, h('b', { class: 'grow' }, tx('Where am I')), h('button', { class: 'btn', id: 'here-stop', onclick: stop }, tx('Stop'))), fix, acc, inside, at,
      h('div', { class: 'row' }, follow), h('p', { class: 'muted small' }, tx('An RTK receiver on the phone (set as its location source, for example with a mock-location app) gives centimetres; the phone alone gives metres.')));
    st = { panel, watch: null, last: null, follow: true };
    const me = st;
    function draw() {
      const p = me.last;
      if (!p) return;
      const toMap = transformer(4326, mapview.getZone() || 25832), here = toMap([p.lon, p.lat]);
      fix.textContent = fixKind(p.accuracy); fix.dataset.there = p.accuracy > 0 && p.accuracy <= 0.05 ? '1' : '';
      const note = accuracyNote(p.accuracy);
      acc.textContent = note.text; acc.dataset.level = note.level;
      const where = standingIn([p.lon, p.lat]);
      inside.textContent = where ? tx`You stand in ${where}.` : tx('Not inside a plot or area of a shown layer.');
      at.textContent = `${p.lat.toFixed(7)}, ${p.lon.toFixed(7)}${p.altitude != null ? ` · ${p.altitude.toFixed(1)} m` : ''}`;
      mapview.setPosition({ at: here, accuracy: p.accuracy });
      if (me.follow) mapview.centerOn?.(here);
    }
    me.draw = draw;
    document.querySelector('#mapwrap').append(panel);
    button()?.setAttribute('aria-pressed', 'true');
    me.watch = navigator.geolocation.watchPosition((pos) => {
      if (st !== me) return;
      me.last = { lon: pos.coords.longitude, lat: pos.coords.latitude, accuracy: pos.coords.accuracy, altitude: pos.coords.altitude };
      draw();
    }, (err) => {
      if (st !== me) return;
      fix.textContent = err.code === 1 ? tx('The position is not allowed for this page. Allow it in the browser and start again.') : tx('No position yet. Stand under open sky.');
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  }
  const toggle = () => (st ? stop() : start());
  return { toggle, start, stop, on: () => !!st, standingIn };
}
