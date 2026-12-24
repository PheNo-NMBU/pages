// Tractors kept in the workspace (ws.tractors), so everyone who shares it has the same list: a name, the working
// width and sections of what it pulls, and the way it needs between plot rows (its track, or empty). Pure.

import { tx } from '../mgis2x/i18n.js';

const num = (v) => { const n = Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) ? n : NaN; };

/** A clean list: each with a name and a working width above 0; sections a whole number from 1; way 0 or more, or null. */
export function normalizeTractors(list) {
  const out = [], names = new Set();
  for (const t of Array.isArray(list) ? list : []) {
    const name = String(t?.name ?? '').trim().slice(0, 60), width = num(t?.width), sections = Math.max(1, Math.trunc(num(t?.sections)) || 1), way = t?.way === '' || t?.way == null ? null : num(t.way);
    if (!name || !(width > 0) || names.has(name.toLowerCase())) continue;
    names.add(name.toLowerCase());
    out.push({ name, width, sections, way: Number.isFinite(way) && way >= 0 ? way : null });
  }
  return out;
}

/** What a tractor fills in on the trial form: the machine, and the way between rows when it says one. */
export function tractorForm(t) {
  return { machine: true, machineName: t.name, machineWidth: String(t.width), sections: String(t.sections), ...(t.way != null ? { way: String(t.way) } : {}) };
}

/** Problems with a row being typed, as text, or ''. */
export function tractorProblem(t, others = []) {
  if (!String(t.name ?? '').trim()) return tx('Give the tractor a name.');
  if (!(num(t.width) > 0)) return tx('The working width is a number of metres above 0.');
  if (String(t.way ?? '').trim() && !(num(t.way) >= 0)) return tx('The way is a number of metres, or empty.');
  if (others.some((o) => o.name.toLowerCase() === String(t.name).trim().toLowerCase())) return tx('There is a tractor of that name already.');
  return '';
}
