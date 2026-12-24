// Measuring on the map and reading coordinates: the numbers and their text. Coordinates are in
// metres in the map's zone (x east, y north); nothing here touches the map itself.

import { tx } from '../mgis2x/i18n.js';
import { pathLength, ringArea } from './drawing.js';

const spaced = (v) => Math.round(v).toLocaleString('en').replace(/,/g, ' ');

/** A length in metres as text: '8.25 m', '84.2 m', '1 250 m'. */
export function lengthText(m) {
  const v = Math.abs(m);
  return `${v < 10 ? v.toFixed(2) : v < 1000 ? v.toFixed(1) : spaced(v)} m`;
}

/** An area in square metres as text, with decares (and hectares when large): '612 m² (0.61 daa)', '25 400 m² (25.4 daa, 2.54 ha)'. */
export function areaText(m2) {
  const v = Math.abs(m2), daa = v / 1000;
  const base = `${v < 100 ? v.toFixed(1) : spaced(v)} m²`;
  if (v < 10) return base;
  return tx`${base} (${daa < 10 ? daa.toFixed(2) : daa.toFixed(1)} daa${v >= 10000 ? `, ${(v / 10000).toFixed(2)} ha` : ''})`;
}

/** The direction from a to b in degrees, clockwise from grid north (0 to 360). */
export function bearing(a, b) {
  const d = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
  return (d + 360) % 360;
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const compass = (deg) => COMPASS[Math.round((((deg % 360) + 360) % 360) / 45) % 8];

/**
 * What the points measure so far.
 * @param {number[][]} pts @param {boolean} area measure the area the points enclose as well
 * @returns {{points, length, around, area, last: {length, bearing}|null}}
 */
export function measure(pts, area = false) {
  const n = pts.length, last = n >= 2 ? { length: Math.hypot(pts[n - 1][0] - pts[n - 2][0], pts[n - 1][1] - pts[n - 2][1]), bearing: bearing(pts[n - 2], pts[n - 1]) } : null;
  return { points: n, length: pathLength(pts), around: area && n >= 3 ? pathLength(pts, true) : 0, area: area && n >= 3 ? Math.abs(ringArea(pts)) : 0, last };
}

/** The measurement in one line, for the bar on the map. */
export function measureLine(pts, area = false) {
  const m = measure(pts, area);
  if (m.points === 0) return '';
  if (m.points === 1) return tx('1 point.');
  const leg = tx`${m.points > 2 ? tx`last piece ${lengthText(m.last.length)}, ` : ''}direction ${Math.round(m.last.bearing)}° (${compass(m.last.bearing)})`;
  if (area && m.points >= 3) return tx`${areaText(m.area)}, ${lengthText(m.around)} around; ${leg}.`;
  return `${lengthText(m.length)}; ${leg}.`;
}

/**
 * Read two coordinates a person typed: latitude and longitude in degrees ('59.6615, 10.7790',
 * '59,6615 10,7790', 'N 59.6615 E 10.7790'), or east and north in metres in the map's zone
 * ('600123 6612345', in either order). Longitude first is understood when the first number cannot be a latitude.
 * @returns {{kind: 'degrees', lat, lon} | {kind: 'metres', x, y} | null}
 */
export function parseCoordinates(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  let tokens = t.match(/-?\d+(?:[.,]\d+)?/g) || [];
  if (tokens.length === 1 && tokens[0].includes(',')) tokens = tokens[0].split(',');
  if (tokens.length !== 2) return null;
  let [a, b] = tokens.map((s) => Number(s.replace(',', '.')));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(a) <= 180 && Math.abs(b) <= 180) {
    if (/^\s*[EeWw]/.test(t) || Math.abs(a) > 90) [a, b] = [b, a];      // longitude was first
    if (Math.abs(a) > 90) return null;
    if (/[Ss]\s*-?\d|\d\s*°?\s*[Ss]\b/.test(t) && a > 0) a = -a;
    if (/[Ww]\s*-?\d|\d\s*°?\s*[Ww]\b/.test(t) && b > 0) b = -b;
    return { kind: 'degrees', lat: a, lon: b };
  }
  if (a < 1000 || b < 1000) return null;
  return a > b ? { kind: 'metres', x: b, y: a } : { kind: 'metres', x: a, y: b };      // the north value is the larger one outside the tropics
}

/** Coordinates as text for people: degrees with seven decimals, metres with two. */
export const degreesText = (lat, lon) => `${lat.toFixed(7)}, ${lon.toFixed(7)}`;
export const metresText = (x, y) => `${x.toFixed(2)} E, ${y.toFixed(2)} N`;
