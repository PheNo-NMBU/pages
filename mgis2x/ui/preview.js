// A small drawing of a layer's shapes (project coordinates, north up).

import { tx } from '../i18n.js';

const MAX_SHAPES = 3000;

/** @returns {string} SVG markup, or '' when there is nothing to draw */
export function previewSvg(features, type) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  const shown = features.slice(0, MAX_SHAPES);
  for (const f of shown) for (const [x, y] of f.coords) {
    if (x < minx) minx = x; if (x > maxx) maxx = x;
    if (y < miny) miny = y; if (y > maxy) maxy = y;
  }
  if (minx === Infinity) return '';
  const w = Math.max(maxx - minx, 1e-6), hgt = Math.max(maxy - miny, 1e-6), pad = Math.max(w, hgt) * 0.05 + 0.5;
  const fx = (x) => (x - minx + pad).toFixed(2), fy = (y) => (maxy - y + pad).toFixed(2);
  const parts = [];
  const dot = Math.max(w, hgt) / 80 + 0.2;
  for (const f of shown) {
    if (!f.coords.length) continue;
    if (type === 'point' || type === 'label' || f.coords.length === 1) parts.push(`<circle cx="${fx(f.coords[0][0])}" cy="${fy(f.coords[0][1])}" r="${dot.toFixed(2)}"/>`);
    else {
      const d = f.coords.map(([x, y], i) => `${i ? 'L' : 'M'}${fx(x)} ${fy(y)}`).join('');
      parts.push(type === 'polygon' ? `<path d="${d}Z"/>` : `<path class="ln" d="${d}"/>`);
    }
  }
  return `<svg class="preview" viewBox="0 0 ${(w + 2 * pad).toFixed(2)} ${(hgt + 2 * pad).toFixed(2)}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${tx`Drawing of the layer`}">${parts.join('')}</svg>`;
}
