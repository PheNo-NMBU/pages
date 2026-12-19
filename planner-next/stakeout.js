// Stake out: from where the GPS says you stand to a corner of the trial or of a plot. Pure.
// What a phone alone gives is metres off; plot corners need a receiver with RTK correction that
// feeds the phone's position. The app only reads the position and the accuracy the device reports.

import { corners } from './trial/place.js';

export const CORNER_NAMES = { bl: 'bottom left', br: 'bottom right', tr: 'top right', tl: 'top left' };
const key = (p) => `${Math.round(p[0] * 1000)}/${Math.round(p[1] * 1000)}`;

/** The four outer corners of a built trial: [{key, name, at}] */
export function trialCorners(t) {
  const c = corners(t);
  return ['bl', 'br', 'tr', 'tl'].map((k) => ({ key: k, name: `Trial corner, ${CORNER_NAMES[k]}`, at: c[k] }));
}

/** Every corner of every plot, once (plots that touch share a corner): [{name, at}] named after the first plot that has it. */
export function plotCorners(t) {
  const seen = new Map();
  for (const f of t.plots) {
    if (f.removed) continue;
    f.coords.forEach((p) => { const k = key(p); if (!seen.has(k)) seen.set(k, { name: `Corner of plot ${f.label || f.id}`, at: p }); });
  }
  return [...seen.values()];
}

/** The point nearest to `pos`, or null. */
export function nearest(points, pos) {
  let best = null, d = Infinity;
  for (const p of points) { const x = Math.hypot(p.at[0] - pos[0], p.at[1] - pos[1]); if (x < d) { d = x; best = p; } }
  return best;
}

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
const len = (m) => (m >= 100 ? `${m.toFixed(0)} m` : m >= 10 ? `${m.toFixed(1)} m` : `${m.toFixed(2)} m`);

/**
 * How to get from `pos` to `target` (both [east, north] in metres of one zone).
 * @param {number|null} accuracy what the device says its position is good to, metres
 * @returns {{distance, east, north, bearing, wind, there: boolean, text, parts}}
 */
export function guidance(pos, target, accuracy = null) {
  const east = target[0] - pos[0], north = target[1] - pos[1], distance = Math.hypot(east, north);
  const bearing = ((Math.atan2(east, north) * 180 / Math.PI) + 360) % 360, wind = WINDS[Math.round(bearing / 45) % 8];
  const there = distance <= Math.max(0.03, accuracy ?? 0);
  const parts = [Math.abs(north) >= 0.005 ? `${len(Math.abs(north))} ${north > 0 ? 'north' : 'south'}` : '', Math.abs(east) >= 0.005 ? `${len(Math.abs(east))} ${east > 0 ? 'east' : 'west'}` : ''].filter(Boolean).join(', ');
  return { distance, east, north, bearing, wind, there, parts, text: there ? 'On the point, as near as this position can tell.' : `${len(distance)} to go, towards ${wind}` };
}

/** What the reported accuracy is good for: {level: 'ok'|'warn'|'bad', text} */
export function accuracyNote(accuracy) {
  if (!(accuracy > 0)) return { level: 'warn', text: 'The device does not say how good its position is.' };
  if (accuracy <= 0.05) return { level: 'ok', text: `Position good to ${(accuracy * 100).toFixed(0)} cm: fine for plot corners.` };
  if (accuracy <= 0.5) return { level: 'warn', text: `Position good to ${(accuracy * 100).toFixed(0)} cm: fine for finding the trial, too coarse for plot corners.` };
  return { level: 'bad', text: `Position good to about ${accuracy.toFixed(accuracy < 10 ? 1 : 0)} m. That is a phone on its own: use a receiver with RTK correction to set out plots.` };
}
