// Through time: one slider along the bottom of the map that steps through the dates there are pictures for:
// the user's own orthomosaics (by the flight date at the start of the name) and Sentinel-2 passes over the map.
// A stop shows the orthomosaics flown that day and the Sentinel-2 picture of that day, or else the latest one
// before it. It is a way of looking only: the list of images and its switches are left as they are.
// Pure: no DOM, no storage.

import { tx } from '../mgis2x/i18n.js';
import { parseOrthoName } from './orthonames.js';

/** The flight date of an orthomosaic: the date at the start of its name, or '' when there is none. */
export const flightDate = (rec) => parseOrthoName(rec?.name)?.date || '';

/**
 * The stops of the slider, oldest first: every date with an orthomosaic or a Sentinel-2 pass.
 * @param images ready orthomosaic records; @param passes [{date, cloud}] (any order)
 * @returns {{date: string, orthoIds: string[], pass: {date, cloud}|null}[]}
 */
export function timeStops(images, passes = []) {
  const by = new Map(), at = (date) => by.get(date) || (by.set(date, { date, orthoIds: [], pass: null }), by.get(date));
  for (const r of images || []) { const d = flightDate(r); if (d) at(d).orthoIds.push(r.id); }
  for (const p of passes || []) if (/^\d{4}-\d{2}-\d{2}$/.test(p?.date || '')) at(p.date).pass = p;
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The Sentinel-2 pass shown at a stop: that day's, or the latest before it, or null. */
export function passAt(stops, i) {
  for (let k = Math.min(i, stops.length - 1); k >= 0; k--) if (stops[k].pass) return stops[k].pass;
  return null;
}

/** The stop nearest to a date (YYYY-MM-DD), for starting where the user was; the newest when there is no date. */
export function stopNear(stops, date) {
  if (!stops.length) return -1;
  if (!date) return stops.length - 1;
  let best = 0;
  for (let i = 0; i < stops.length; i++) if (Math.abs(Date.parse(stops[i].date) - Date.parse(date)) < Math.abs(Date.parse(stops[best].date) - Date.parse(date))) best = i;
  return best;
}

/** The time span to look for Sentinel-2 passes in: from the oldest flight (but at most 3 years back) or a year back, to today. */
export function passSpan(images, today = new Date()) {
  const iso = (t) => t.toISOString().slice(0, 10);
  const yearBack = new Date(Date.UTC(today.getUTCFullYear() - 1, today.getUTCMonth(), today.getUTCDate()));
  const limit = new Date(Date.UTC(today.getUTCFullYear() - 3, today.getUTCMonth(), today.getUTCDate()));
  const oldest = (images || []).map(flightDate).filter(Boolean).sort()[0];
  let from = yearBack;
  if (oldest && Date.parse(oldest) < yearBack.getTime()) from = new Date(Math.max(Date.parse(oldest), limit.getTime()));
  return { from: iso(from), to: iso(today) };
}

const MONTHS = [tx('Jan'), tx('Feb'), tx('Mar'), tx('Apr'), tx('May'), tx('Jun'), tx('Jul'), tx('Aug'), tx('Sep'), tx('Oct'), tx('Nov'), tx('Dec')];
/** '14 Jun 2026' */
export const dayName = (date) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/** What a stop shows, in words: '14 Jun 2026 · 2 orthomosaics · Sentinel-2, 4 % cloud' (or the earlier pass shown). */
export function stopText(stops, i) {
  const s = stops[i];
  if (!s) return '';
  const parts = [dayName(s.date)], n = s.orthoIds.length, p = passAt(stops, i);
  if (n) parts.push(tx`${n} orthomosaic${n === 1 ? '' : 's'}`);
  if (p) parts.push(p.date === s.date ? tx`Sentinel-2${p.cloud == null ? '' : tx`, ${Math.round(p.cloud)} % cloud`}` : tx`Sentinel-2 of ${dayName(p.date)}`);
  return parts.join(' · ');
}
