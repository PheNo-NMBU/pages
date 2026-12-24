// Shapes that lie where they cannot be: at 0,0 (which a UTM map draws in the sea off West Africa), with
// coordinates in degrees inside a layer that says metres, or simply far from everything else in their layer.
// Pure: no DOM, no map.

import { tx } from '../mgis2x/i18n.js';

const median = (list) => { if (!list.length) return 0; const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const MIN_REACH = 5000;      // metres: nothing nearer than this to the middle of its layer is called far away
export const REACH_FACTOR = 25;
export const SHARE = 0.1;           // more than a tenth of the shapes far away: that is a second place, not a mistake
export const WORLD_AWAY = 1000000;  // metres: beyond this a shape is misplaced however many there are

export function centreOf(coords) {
  let x = 0, y = 0, n = 0;
  for (const p of coords || []) if (Number.isFinite(p?.[0]) && Number.isFinite(p?.[1])) { x += p[0]; y += p[1]; n++; }
  return n ? [x / n, y / n] : null;
}
/** Every point at 0,0 (within a metre): the shape was never given a place. */
export const isZero = (coords) => !!coords?.length && coords.every((p) => Math.abs(p[0]) < 1 && Math.abs(p[1]) < 1);
/** Every point fits latitude and longitude, and not all are 0,0. In a layer in metres such a shape was stored in degrees. */
export const looksLikeDegrees = (coords) => !!coords?.length && !isZero(coords) && coords.every((p) => Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 180 && (Math.abs(p[0]) <= 90 || Math.abs(p[1]) <= 90));

/**
 * Of points, those far from the middle of them all: farther than 5 km and than 25 times what is usual here,
 * and few (at most a tenth) or more than 1000 km away.
 * @param centres {(number[]|null)[]} @returns {{home: number[]|null, reach: number, far: number[], distance: number[]}}
 */
export function farFrom(centres) {
  const ok = centres.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
  if (!ok.length) return { home: null, reach: MIN_REACH, far: [], distance: [] };
  const home = [median(ok.map((i) => centres[i][0])), median(ok.map((i) => centres[i][1]))];
  const distance = centres.map((c) => (c ? Math.hypot(c[0] - home[0], c[1] - home[1]) : Infinity));
  const reach = Math.max(MIN_REACH, REACH_FACTOR * median(ok.map((i) => distance[i])));
  let far = ok.filter((i) => distance[i] > reach);
  // a second farm 40 km away is no mistake: when many shapes lie far, only those a world away count
  if (far.length > ok.length * SHARE) far = far.filter((i) => distance[i] > WORLD_AWAY);
  return { home, reach, far, distance };
}

/**
 * What is wrong in one layer whose coordinates are metres (a UTM zone).
 * @param features {{coords: number[][]}[]}
 * @returns {{zero: number[], degrees: number[], far: number[], all: number[], whole: ''|'degrees'|'zero', home: number[]|null, farthest: number}}
 *   whole: every shape of the layer is in degrees (or at 0,0), so the layer as a whole is misplaced
 */
export function findStrays(features) {
  const zero = [], degrees = [], rest = [];
  (features || []).forEach((f, i) => { if (isZero(f.coords)) zero.push(i); else if (looksLikeDegrees(f.coords)) degrees.push(i); else rest.push(i); });
  const n = (features || []).length;
  const whole = n && degrees.length && degrees.length + zero.length === n ? 'degrees' : n && zero.length === n ? 'zero' : '';
  const centres = (features || []).map((f, i) => (rest.includes(i) ? centreOf(f.coords) : null));
  const r = farFrom(centres);
  const all = [...zero, ...degrees, ...r.far].sort((a, b) => a - b);
  return { zero, degrees, far: r.far, all, whole, home: r.home, farthest: r.far.reduce((a, i) => Math.max(a, r.distance[i]), 0) };
}

/**
 * Read shapes stored in degrees as what they are. Which number is the latitude is told from where the rest of the
 * layer lies when there is a rest, else the order that gives a place on land in the zone is taken: x = longitude first.
 * @param toMetres {(lonLat: number[]) => number[]} from longitude, latitude to the layer's own coordinates
 * @param home {number[]|null} the middle of the layer's sound shapes
 */
export function degreesToMetres(features, rows, toMetres, home = null) {
  const set = new Set(rows);
  const conv = (coords, swap) => coords.map((p) => toMetres(swap ? [p[1], p[0]] : [p[0], p[1]]));
  const fits = (coords, swap) => coords.every((p) => Math.abs(swap ? p[0] : p[1]) <= 90);
  return features.map((f, i) => {
    if (!set.has(i)) return f;
    const plain = fits(f.coords, false) ? conv(f.coords, false) : null, swapped = fits(f.coords, true) ? conv(f.coords, true) : null;
    let pick = plain || swapped;
    if (plain && swapped && home) {
      const d = (c) => { const m = centreOf(c); return Math.hypot(m[0] - home[0], m[1] - home[1]); };
      pick = d(swapped) < d(plain) ? swapped : plain;
    } else if (plain && swapped) {
      // no neighbours to go by: a field lies north of 35° far more often than east of 35°, so the larger number is the latitude
      const m = centreOf(f.coords);
      pick = Math.abs(m[0]) > Math.abs(m[1]) && Math.abs(m[0]) <= 90 ? swapped : plain;
    }
    return pick ? { ...f, coords: pick } : f;
  });
}

/** A plain sentence about what was found; '' when nothing. */
export function straysText(s, total) {
  if (!s.all.length) return '';
  const km = (m) => (m >= 10000 ? `${Math.round(m / 1000).toLocaleString('en').replace(/,/g, ' ')} km` : `${(m / 1000).toFixed(1)} km`);
  if (s.whole === 'degrees') return tx('Every shape has coordinates in degrees (latitude and longitude), but the layer says metres. That puts it in the sea off West Africa.');
  if (s.whole === 'zero') return tx('Every shape lies at 0, 0: the layer was never given a place.');
  const parts = [];
  if (s.zero.length) parts.push(tx`${s.zero.length} at 0, 0 (never given a place)`);
  if (s.degrees.length) parts.push(tx`${s.degrees.length} with coordinates in degrees instead of metres`);
  if (s.far.length) parts.push(tx`${s.far.length} far from the rest (up to ${km(s.farthest)})`);
  return tx`${s.all.length} of ${total} shape${total === 1 ? '' : 's'}: ${parts.join(', ')}.`;
}
