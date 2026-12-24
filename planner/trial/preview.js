// A drawing of a built trial as SVG text, and a one-line summary. Pure.

import { tx, locale } from '../../mgis2x/i18n.js';
import { LINE_MAINTENANCE_BASE, LINE_MAINTENANCE_WAY } from './design.js';
import { corners } from './place.js';
import { GCP_SIDE, gcpPoints, gcpTarget } from './gcp.js';

const MAX_DRAWN = 4000;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n2 = (v) => (Math.round(v * 100) / 100).toString();
const n1 = (v) => (Math.round(v * 10) / 10).toString();

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** A trial's own axes on the drawing: as it is, or a quarter turn clockwise, so that row 1, column 1 lies top left, columns run down the side and rows along the top. */
const TURN = ([x, y]) => [y, -x];

/**
 * Does the drawing of a trial use its space clearly better after a quarter turn? A trial already drawn turned
 * stays so until it is clearly no longer worth it, so that the drawing does not flip back and forth while one types.
 */
export function turnsBetter(t, width, height, turned = false) {
  const [w, h] = extentOf(t), W = Math.max(1, width - 60), H = Math.max(1, height - 60);
  const gain = Math.min(W / h, H / w) / Math.min(W / w, H / h);
  return gain > (turned ? 1.05 : 1.2);
}
function extentOf(t) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const list of [t.plots, t.lines, t.points]) for (const f of list) for (const [x, y] of f.coords) { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }
  return [Math.max(c - a, 1e-9), Math.max(d - b, 1e-9)];
}

/** Which numbers fit on an edge: every one, or every 2nd, 5th, 10th … so that they stay `need` pixels apart. */
export function axisStep(pitch, need) {
  if (!(pitch > 0)) return 1;
  for (let m = 1; ; m *= 10) for (const s of [1, 2, 5]) if (s * m * pitch >= need) return s * m;
}

/**
 * The drawing of a trial as it is seen: text and lines have one size on screen however far one has zoomed in, plots
 * too narrow for an outline are told apart by a light seam and two shades, and lines step back while they lie close.
 * @param t a built trial (design.js build, or record.js trialFromRecord)
 * @param {{width?: number, height?: number, anchor?: string|null, numbers?: boolean, gcps?: boolean, guides?: boolean, maint?: boolean, axes?: boolean, turned?: boolean, keep?: number[], view?: {k: number, x: number, y: number}}} o
 *        anchor: corner marked with a ring; numbers: write plot labels when they fit;
 *        gcps, guides, maint: draw the design's ground control points, its guidance lines, its maintenance lines
 *        (hiding them does not move the drawing); axes: row and column numbers along the edges (a trial that is not turned);
 *        turned: draw it a quarter turn clockwise (only the picture turns, not the trial);
 *        keep: width and height of the bottom right corner to leave free;
 *        view: zoom factor and the top-left corner shown, in pixels of the whole drawing
 * Colours come from CSS classes: tp-plot (tp-alt on every second row, tp-thin when narrow, tp-spray, tp-border,
 * tp-removed), tp-guide, tp-maint, tp-point, tp-anchor, tp-num, tp-gcp (a g with the checkered square at its
 * true size, tp-gcpwhite and tp-gcpdark, and a ring that finds it in a large trial, tp-gcpring), tp-gcpnum,
 * tp-axis (tp-axisname, tp-band).
 */
export function trialSvg(built, { width = 600, height = 440, anchor = null, numbers = true, gcps = true, guides = true, maint = true, axes = true, turned = false, keep = [0, 0], view = { k: 1, x: 0, y: 0 } } = {}) {
  const lay = (f) => (turned ? { ...f, coords: f.coords.map(TURN) } : f), corner = (name) => (turned ? TURN(corners(built)[name]) : corners(built)[name]);
  const t = turned ? { ...built, plots: built.plots.map(lay), lines: built.lines.map(lay), points: built.points.map(lay) } : built;
  const marks = trialGcps(built).map(lay).map((f) => ({ ...f, target: gcpTarget(f.coords[0], (built.angle || 0) - (turned ? 90 : 0)) }));
  const ruled = axes && !(Math.abs(t.angle || 0) > 1e-6), names = ruled && width >= 420;
  const pad = marks.length ? 20 : 14, left = pad + (ruled ? 16 + (names ? 14 : 0) : 0), top = pad + (ruled ? 12 + (names ? 14 : 0) : 0);
  const pts = [...t.plots, ...t.lines, ...t.points].flatMap((f) => f.coords).concat(marks.flatMap((f) => f.target.outline));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const w = Math.max(maxX - minX, 1e-9), hh = Math.max(maxY - minY, 1e-9), fitOver = (low) => Math.min((width - left - pad) / w, (height - top - low) / hh);
  // the zoom buttons lie in the bottom right corner: a trial that would reach under them is drawn above them
  const wide = fitOver(pad), under = (width - left - pad + w * wide) / 2 + left > width - keep[0] && (height - top - pad + hh * wide) / 2 + top > height - keep[1], low = under ? Math.max(pad, keep[1] + (marks.length ? 12 : 0)) : pad;
  const fit = fitOver(low);
  const k = fit * view.k;      // pixels per metre
  const ox = (left + (width - left - pad - w * fit) / 2 - view.x) * view.k, oy = (top + (height - top - low - hh * fit) / 2 - view.y) * view.k;
  const px = (x) => ox + (x - minX) * k, py = (y) => oy + (maxY - y) * k, sx = (x) => n2(px(x)), sy = (y) => n2(py(y));
  const poly = (c) => c.map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ');
  const seen = (c) => { let a = Infinity, b = Infinity, d = -Infinity, e = -Infinity; for (const [x, y] of c) { const u = px(x), v = py(y); a = Math.min(a, u); d = Math.max(d, u); b = Math.min(b, v); e = Math.max(e, v); } return d >= -20 && a <= width + 20 && e >= -20 && b <= height + 20; };
  const out = [`<svg class="trialprev" viewBox="0 0 ${width} ${height}" role="img" aria-label="${tx`Drawing of the trial: ${t.plots.length} plots`}">`];
  const spray = t.spray ? ' tp-spray' : '';
  let narrow = Infinity;      // the shorter side of a plot on screen
  for (const f of t.plots.length <= MAX_DRAWN ? t.plots : t.plots.slice(0, 1)) narrow = Math.min(narrow, Math.hypot(f.coords[1][0] - f.coords[0][0], f.coords[1][1] - f.coords[0][1]) * k, Math.hypot(f.coords[0][0] - f.coords[3][0], f.coords[0][1] - f.coords[3][1]) * k);
  const thin = narrow < 8;      // too narrow for a number as well, so nothing is written on the darker shade
  if (t.plots.length <= MAX_DRAWN) {
    const longest = t.plots.reduce((m, f) => Math.max(m, String(f.label || '').length), 1), texts = [];
    out.push(thin ? `<g stroke-width="${n2(clamp(narrow * 0.16, 0.3, 1.2))}">` : '<g>');
    for (const f of t.plots) {
      if (!seen(f.coords)) continue;
      const c = f.coords, sides = [Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) * k, Math.hypot(c[0][0] - c[3][0], c[0][1] - c[3][1]) * k], [plotW, plotH] = turned ? sides.reverse() : sides;
      const alt = thin ? (f.attrs.ROW + f.attrs.COL) % 2 : f.attrs.ROW % 2 === 0;
      const cls = `tp-plot${spray}${thin ? ' tp-thin' : ''}${alt ? ' tp-alt' : ''}${f.category && f.category !== 'research' ? ' tp-border' : ''}${f.removed ? ' tp-removed' : ''}`;
      out.push(`<polygon class="${cls}" points="${poly(c)}"/>`);
      if (!numbers || !f.label || f.removed) continue;
      const font = Math.min(13, plotH * 0.5, (plotW / longest) * 1.35), across = Math.min(13, plotW * 0.7, (plotH / longest) * 1.35);
      const upright = plotW >= plotH || font >= 9 || font >= across, tall = upright ? 0 : across;      // written along the plot when that lets it be larger
      const cx = sx((c[0][0] + c[2][0]) / 2), cy = sy((c[0][1] + c[2][1]) / 2);
      if (upright && font >= 6) texts.push(`<text class="tp-num" x="${cx}" y="${cy}" font-size="${n1(font)}">${esc(f.label)}</text>`);
      else if (tall >= 6) texts.push(`<text class="tp-num" x="${cx}" y="${cy}" font-size="${n1(tall)}" transform="rotate(-90 ${cx} ${cy})">${esc(f.label)}</text>`);
    }
    out.push('</g>');
    out.push(...lines(), ...texts);      // the numbers lie over the lines
  } else {
    out.push(`<polygon class="tp-plot${spray}" points="${poly(['bl', 'br', 'tr', 'tl'].map(corner))}"/>`, ...lines());
  }
  /** Guidance lines run through every plot: full strength from 24 pixels a plot, a faint trace below 6. Maintenance lines lie beside the plots and step back less. */
  function lines() {
    const near = clamp((narrow - 6) / 18, 0, 1), kinds = { 'tp-guide': [], 'tp-maint': [] };
    t.lines.forEach((f, i) => {
      const m = t.lineTypes[i] === LINE_MAINTENANCE_WAY || t.lineTypes[i] === LINE_MAINTENANCE_BASE;
      if (!(m ? maint : guides) || !seen(f.coords)) return;
      kinds[m ? 'tp-maint' : 'tp-guide'].push(`<polyline class="${m ? 'tp-maint' : 'tp-guide'}" points="${poly(f.coords)}"/>`);
    });
    return [['tp-guide', 0.14 + 0.86 * near, 0.7 + 0.9 * near], ['tp-maint', 0.5 + 0.5 * near, 0.8 + 0.6 * near]]
      .filter(([key]) => kinds[key].length).map(([key, opacity, wide]) => `<g opacity="${n2(opacity)}" stroke-width="${n2(wide)}">${kinds[key].join('')}</g>`);
  }
  if (guides) for (const f of t.points) if (seen(f.coords)) out.push(`<circle class="tp-point" cx="${sx(f.coords[0][0])}" cy="${sy(f.coords[0][1])}" r="3.5"/>`);
  if (gcps && marks.length) {
    // the number sits on the side away from the plots, so that it never lies on one
    const mid = [(minX + maxX) / 2, (minY + maxY) / 2], named = marks.length <= 60, away = Math.max(11, GCP_SIDE * 0.71 * k + 7);
    const ring = (c) => `M${c.map(([u, v]) => `${sx(u)} ${sy(v)}`).join('L')}Z`;
    for (const f of marks) {
      if (!seen(f.target.outline)) continue;
      const [x, y] = f.coords[0], cx = px(x), cy = py(y);
      out.push(`<g class="tp-gcp"><title>${esc(f.label)}</title><path class="tp-gcpwhite" d="${ring(f.target.outline)}"/><path class="tp-gcpdark" d="${f.target.dark.map(ring).join('')}"/><circle class="tp-gcpring" cx="${n1(cx)}" cy="${n1(cy)}" r="5.5"/></g>`);
      if (!named) continue;
      const dx = x - mid[0], dy = y - mid[1], side = Math.abs(dx) * hh >= Math.abs(dy) * w;
      out.push(`<text class="tp-gcpnum" x="${n1(cx + (side ? Math.sign(dx) * away : 0))}" y="${n1(cy - (side ? 0 : Math.sign(dy) * (away + 1)))}" font-size="10">${f.attrs.NUMBER}</text>`);
    }
  }
  if (anchor) { const [x, y] = corner(anchor); out.push(`<circle class="tp-anchor" cx="${sx(x)}" cy="${sy(y)}" r="6.5"/>`); }
  if (ruled) out.push(axisSvg());
  /** Row numbers to the left and column numbers above (the other way round when turned): beside the drawing, or on a band at the edge while that side is out of view. */
  function axisSvg() {
    const rows = new Map(), cols = new Map(), [DOWN, ACROSS] = turned ? ['COL', 'ROW'] : ['ROW', 'COL'];      // rows: the numbers down the side, cols: those along the top
    for (const f of t.plots) {
      const r = f.attrs[DOWN], c = f.attrs[ACROSS];
      if (!rows.has(r)) rows.set(r, py((f.coords[0][1] + f.coords[2][1]) / 2));
      if (!cols.has(c)) cols.set(c, px((f.coords[0][0] + f.coords[2][0]) / 2));
    }
    const gap = marks.length ? 20 : 8, band = 16 + (names ? 14 : 0), x = px(minX) - gap, y = py(maxY) - gap, pinX = x < band, pinY = y < band, ax = pinX ? band : x, ay = pinY ? band - 2 : y;
    const pitch = (m) => (m.size > 1 ? Math.abs([...m.values()].at(-1) - [...m.values()][0]) / (m.size - 1) : Infinity);
    const pick = (m, need, from, to) => { const step = axisStep(pitch(m), need), crowded = step > 1 && (step - 1) * pitch(m) < need; return [...m].filter(([n, at]) => (n === 1 || (n % step === 0 && !(crowded && n === step))) && at > from && at < to); };
    const g = ['<g class="tp-axis">'];
    if (pinY) g.push(`<rect class="tp-band" x="0" y="0" width="${width}" height="${band + 4}"/>`);
    if (pinX) g.push(`<rect class="tp-band" x="0" y="0" width="${band + 4}" height="${height}"/>`);
    for (const [n, at] of pick(cols, 8 + 6.5 * String(Math.max(...cols.keys())).length, pinX ? band + 8 : 0, width - 4)) g.push(`<text x="${n1(at)}" y="${n1(ay - 4)}" text-anchor="middle">${n}</text><path d="M${n1(at)} ${n1(ay + 1)}v3"/>`);
    for (const [n, at] of pick(rows, 13, pinY ? band + 8 : 0, height - 4)) g.push(`<text x="${n1(ax - 3)}" y="${n1(at)}" text-anchor="end" dominant-baseline="central">${n}</text>`);
    if (names) {
      const mx = clamp((Math.max(px(minX), 0) + Math.min(px(maxX), width)) / 2, 60, width - 40), my = clamp((Math.max(py(maxY), 0) + Math.min(py(minY), height)) / 2, 60, height - 40), nx = ax - 5 - 6.5 * String(Math.max(...rows.keys())).length - 7;
      g.push(`<text class="tp-axisname" x="${n1(mx)}" y="${n1(ay - 18)}" text-anchor="middle">${esc(turned ? tx('Rows') : tx('Columns'))}</text><text class="tp-axisname" x="${n1(Math.max(7, nx))}" y="${n1(my)}" text-anchor="middle" dominant-baseline="central" transform="rotate(-90 ${n1(Math.max(7, nx))} ${n1(my)})">${esc(turned ? tx('Columns') : tx('Rows'))}</text>`);
    }
    return g.join('') + '</g>';
  }
  out.push('</svg>');
  return out.join('');
}

/** The ground control points of a built trial, where they will lie: [] when its design asks for none. */
export function trialGcps(t) {
  return t.design?.gcp && t.origin ? gcpPoints(t.size, t.origin, t.angle || 0, t.design.gcp) : [];
}

/** '72 plots · 6 rows x 12 columns · 18 x 58 m · plot area 864 m² · 21 lines' */
export function trialSummary(t) {
  const p = t.pattern, live = t.plots.filter((f) => !f.removed), area = live.reduce((a, f) => a + f.attrs.AREA, 0);
  const g = (v) => String(Math.round(v / (t.scale || 1) * 100) / 100);
  const parts = [tx`${live.length} plot${live.length === 1 ? '' : 's'}`, tx`${p.rows} row${p.rows === 1 ? '' : 's'} x ${p.cols} column${p.cols === 1 ? '' : 's'}`,
    `${g(t.size[0])} x ${g(t.size[1])} m`, tx`plot area ${Math.round(area).toLocaleString(locale('en-GB'))} m²`];
  if (t.lines.length) parts.push(tx`${t.lines.length} line${t.lines.length === 1 ? '' : 's'}`);
  return parts.join(' · ');
}
