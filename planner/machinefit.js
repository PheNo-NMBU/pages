// Does a trial suit the machine? Plot widths against the working width and its sections, the ways
// between rows against the distance the machine needs to lift and lower, and the headlands against
// its turning radius. Pure. Nothing here stops the user: the findings are advice.

import { tx } from '../mgis2x/i18n.js';

const mm = (v) => Math.round(v * 1000);
const m2 = (v) => v.toFixed(2);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const whole = (v) => Math.abs(v - Math.round(v)) < 0.005 && Math.round(v) >= 1;

/** Plot widths, lengths and the gaps between rows and columns of a built trial, measured on its shapes (metres). */
export function trialMeasures(t) {
  const live = t.plots.filter((f) => !f.removed);
  if (!live.length) return null;
  const p0 = live[0].coords, len0 = Math.hypot(...sub(p0[0], p0[3])), wid0 = Math.hypot(...sub(p0[2], p0[3]));
  const u = sub(p0[0], p0[3]).map((v) => v / len0), v = sub(p0[2], p0[3]).map((x) => x / wid0);   // along a plot, across a plot
  const widths = new Set(), lengths = new Set(), byRow = new Map(), byCol = new Map();
  for (const f of live) {
    const c = f.coords;
    widths.add(mm(Math.hypot(...sub(c[2], c[3])))); lengths.add(mm(Math.hypot(...sub(c[0], c[3]))));
    if (!byCol.has(f.attrs.COL)) byCol.set(f.attrs.COL, []);
    byCol.get(f.attrs.COL).push(f);
    if (!byRow.has(f.attrs.ROW)) byRow.set(f.attrs.ROW, []);
    byRow.get(f.attrs.ROW).push(f);
  }
  const gaps = (lists, key, axis, far, near) => {
    const out = new Map();
    for (const list of lists.values()) {
      list.sort((a, b) => a.attrs[key] - b.attrs[key]);
      for (let i = 1; i < list.length; i++) {
        if (list[i].attrs[key] !== list[i - 1].attrs[key] + 1) continue;
        const g = dot(sub(list[i].coords[near], list[i - 1].coords[far]), axis), k = list[i - 1].attrs[key];
        out.set(k, Math.min(out.get(k) ?? Infinity, g));
      }
    }
    return [...out.entries()].sort((a, b) => a[0] - b[0]).map(([after, gap]) => ({ after, gap }));
  };
  const all = live.flatMap((f) => f.coords), along = all.map((c) => dot(c, u)), across = all.map((c) => dot(c, v));
  const centre = [0, 1].map((i) => all.reduce((a, c) => a + c[i], 0) / all.length);
  return { widths: [...widths].sort((a, b) => a - b).map((x) => x / 1000), lengths: [...lengths].sort((a, b) => a - b).map((x) => x / 1000),
    rowGaps: gaps(byCol, 'ROW', u, 0, 3), colGaps: gaps(byRow, 'COL', v, 2, 3), u, v, centre,
    halfLength: (Math.max(...along) - Math.min(...along)) / 2, halfWidth: (Math.max(...across) - Math.min(...across)) / 2,
    mid: [(Math.max(...along) + Math.min(...along)) / 2, (Math.max(...across) + Math.min(...across)) / 2] };
}

/** Distance from `from` along the unit vector `dir` to where it leaves the ring; null when `from` is not inside. */
export function distanceToRing(from, dir, ring) {
  let best = null, crossings = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], e = sub(b, a), den = dir[0] * e[1] - dir[1] * e[0];
    if (Math.abs(den) < 1e-12) continue;
    const w = sub(a, from), tt = (w[0] * e[1] - w[1] * e[0]) / den, s = (w[0] * dir[1] - w[1] * dir[0]) / den;
    if (tt >= 0 && s >= 0 && s < 1) { crossings++; if (best === null || tt < best) best = tt; }
  }
  return crossings % 2 === 1 ? best : null;
}

const num = (v) => { const n = Number(String(v ?? '').trim().replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };

/**
 * @param t a built trial (in metres of its zone)
 * @param {{working_width?, sections?, lift?, turning?}} machine numbers or text; an empty one skips its check
 * @param {number[][]|null} outline the field outline as a ring in the trial's zone
 * @returns {{level: 'ok'|'warn'|'info', text: string}[]}
 */
export function machineFit(t, machine, outline = null) {
  const ms = trialMeasures(t), out = [];
  if (!ms) return [{ level: 'info', text: tx('The trial has no plots.') }];
  const w = num(machine.working_width), sections = num(machine.sections) ? Math.round(num(machine.sections)) : null, lift = num(machine.lift), turn = num(machine.turning);
  if (!w && !lift && !turn) return [{ level: 'info', text: tx('Give the working width, the lift distance or the turning radius to check the trial against the machine.') }];
  if (w) {
    for (const pw of ms.widths) {
      if (Math.abs(pw - w) < 0.005) out.push({ level: 'ok', text: tx`Plots of ${m2(pw)} m are one pass of the machine.` });
      else if (whole(pw / w)) out.push({ level: 'ok', text: tx`Plots of ${m2(pw)} m are ${Math.round(pw / w)} passes of ${m2(w)} m.` });
      else if (sections && sections > 1 && pw < w && whole(pw / (w / sections))) out.push({ level: 'ok', text: tx`Plots of ${m2(pw)} m are ${Math.round(pw / (w / sections))} of the ${sections} sections (${m2(w / sections)} m each).` });
      else out.push({ level: 'warn', text: tx`Plots of ${m2(pw)} m are not a whole number of passes of ${m2(w)} m${sections && sections > 1 ? tx` or of sections of ${m2(w / sections)} m` : ''}.` });
    }
    const tight = ms.colGaps.filter((g) => g.gap < -0.005);
    if (tight.length) out.push({ level: 'warn', text: tx`Columns ${tight[0].after} and ${tight[0].after + 1} overlap by ${m2(-tight[0].gap)} m.` });
  }
  if (lift) {
    const short = ms.rowGaps.filter((g) => g.gap < lift - 0.005);
    if (!ms.rowGaps.length) out.push({ level: 'info', text: tx('There is one row, so no way between rows to check.') });
    else if (!short.length) out.push({ level: 'ok', text: tx`Every way between rows is at least ${m2(lift)} m, enough to lift and lower.` });
    else out.push({ level: 'warn', text: tx`The way after row ${short[0].after} is ${m2(short[0].gap)} m${short.length > 1 ? tx` (and ${short.length - 1} more are short)` : ''}; the machine needs ${m2(lift)} m to lift and lower.` });
    const tooShort = ms.lengths.filter((l) => l < lift - 0.005);
    if (tooShort.length) out.push({ level: 'warn', text: tx`Plots of ${m2(tooShort[0])} m length are shorter than the lift distance of ${m2(lift)} m.` });
  }
  if (turn) {
    const need = 2 * turn + (w || 0) / 2;
    if (!outline || outline.length < 3) out.push({ level: 'info', text: tx`Turning needs about ${m2(need)} m of headland at each end. Mark a field outline (tap a polygon of a layer, then "Use as field outline") to have the headlands measured.` });
    else {
      const ends = [[tx('beyond the last row'), ms.u], [tx('before row 1'), ms.u.map((x) => -x)]];
      const c = [ms.u[0] * ms.mid[0] + ms.v[0] * ms.mid[1], ms.u[1] * ms.mid[0] + ms.v[1] * ms.mid[1]];
      for (const [name, dir] of ends) {
        const d = distanceToRing(c, dir, outline);
        if (d === null) { out.push({ level: 'info', text: tx('The trial is not inside the field outline, so the headlands cannot be measured.') }); break; }
        const have = d - ms.halfLength;
        out.push(have >= need - 0.005 ? { level: 'ok', text: tx`The headland ${name} is ${m2(have)} m; turning needs about ${m2(need)} m.` }
          : { level: 'warn', text: tx`The headland ${name} is ${m2(Math.max(0, have))} m; turning with a radius of ${m2(turn)} m needs about ${m2(need)} m.` });
      }
    }
  }
  return out;
}
