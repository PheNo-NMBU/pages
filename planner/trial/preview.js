// A drawing of a built trial as SVG text, and a one-line summary. Pure.

import { tx, locale } from '../../mgis2x/i18n.js';
import { LINE_MAINTENANCE_BASE, LINE_MAINTENANCE_WAY } from './design.js';
import { corners } from './place.js';

const MAX_DRAWN = 4000;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n1 = (v) => (Math.round(v * 10) / 10).toString();

/**
 * @param t a built trial (design.js build, or record.js trialFromRecord)
 * @param {{width?: number, height?: number, anchor?: string|null, numbers?: boolean}} o
 *        anchor: corner marked with a ring; numbers: write plot labels when they fit
 * Colours come from CSS classes: tp-plot (tp-alt on every second row, tp-spray, tp-border,
 * tp-removed), tp-guide, tp-maint, tp-point, tp-anchor, tp-num.
 */
export function trialSvg(t, { width = 600, height = 440, anchor = null, numbers = true } = {}) {
  const pad = 14, pts = [...t.plots, ...t.lines, ...t.points].flatMap((f) => f.coords);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const w = Math.max(maxX - minX, 1e-9), hh = Math.max(maxY - minY, 1e-9), k = Math.min((width - 2 * pad) / w, (height - 2 * pad) / hh);
  const ox = pad + (width - 2 * pad - w * k) / 2, oy = pad + (height - 2 * pad - hh * k) / 2;
  const sx = (x) => n1(ox + (x - minX) * k), sy = (y) => n1(oy + (maxY - y) * k);
  const poly = (c) => c.map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ');
  const out = [`<svg class="trialprev" viewBox="0 0 ${width} ${height}" role="img" aria-label="${tx`Drawing of the trial: ${t.plots.length} plots`}">`];
  const spray = t.spray ? ' tp-spray' : '';
  if (t.plots.length <= MAX_DRAWN) {
    const sample = t.plots[0].coords, plotW = Math.hypot(sample[1][0] - sample[0][0], sample[1][1] - sample[0][1]) * k, plotH = Math.hypot(sample[0][0] - sample[3][0], sample[0][1] - sample[3][1]) * k;
    const longest = t.plots.reduce((m, f) => Math.max(m, String(f.label || '').length), 1);
    const font = Math.min(13, plotH * 0.5, (plotW / longest) * 1.5), upright = plotW >= plotH || font >= 7;
    const tall = !upright ? Math.min(13, plotW * 0.7, (plotH / longest) * 1.5) : 0;
    for (const f of t.plots) {
      const cls = `tp-plot${spray}${f.attrs.ROW % 2 ? '' : ' tp-alt'}${f.category && f.category !== 'research' ? ' tp-border' : ''}${f.removed ? ' tp-removed' : ''}`;
      out.push(`<polygon class="${cls}" points="${poly(f.coords)}"/>`);
      if (!numbers || !f.label || f.removed) continue;
      const cx = (f.coords[0][0] + f.coords[2][0]) / 2, cy = (f.coords[0][1] + f.coords[2][1]) / 2;
      if (upright && font >= 6) out.push(`<text class="tp-num" x="${sx(cx)}" y="${sy(cy)}" font-size="${n1(font)}">${esc(f.label)}</text>`);
      else if (tall >= 6) out.push(`<text class="tp-num" x="${sx(cx)}" y="${sy(cy)}" font-size="${n1(tall)}" transform="rotate(-90 ${sx(cx)} ${sy(cy)})">${esc(f.label)}</text>`);
    }
  } else {
    const c = corners(t);
    out.push(`<polygon class="tp-plot${spray}" points="${poly([c.bl, c.br, c.tr, c.tl])}"/>`);
  }
  t.lines.forEach((f, i) => {
    const maint = t.lineTypes[i] === LINE_MAINTENANCE_WAY || t.lineTypes[i] === LINE_MAINTENANCE_BASE;
    out.push(`<polyline class="${maint ? 'tp-maint' : 'tp-guide'}" points="${poly(f.coords)}"/>`);
  });
  for (const f of t.points) out.push(`<circle class="tp-point" cx="${sx(f.coords[0][0])}" cy="${sy(f.coords[0][1])}" r="3.5"/>`);
  if (anchor) { const [x, y] = corners(t)[anchor]; out.push(`<circle class="tp-anchor" cx="${sx(x)}" cy="${sy(y)}" r="6.5"/>`); }
  out.push('</svg>');
  return out.join('');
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
