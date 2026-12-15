// A map sheet to print at a fixed scale: the size of the map on paper, the ground it covers, the
// pixels to draw, a scale bar of a round length, and the scale that fits an area. Pure.

export const PAPERS = { A4: [210, 297], A3: [297, 420] };
export const SCALES = [100, 200, 250, 500, 750, 1000, 1250, 1500, 2000, 2500, 5000, 7500, 10000, 15000, 20000, 25000, 50000];
export const MARGIN = 10, HEADER = 16, FOOTER = 22;      // millimetres

/**
 * @param o {{paper: 'A4'|'A3', landscape: boolean, scale: number, dpi?: number}}
 * @returns {{page: number[], mapMm: number[], groundM: number[], px: number[], resolution: number, dpi: number}}
 *   px are screen pixels (CSS pixels); the picture has the screen's pixel ratio on top
 *   page and mapMm in millimetres, groundM in metres, px the pixels of the map picture, resolution metres per pixel
 */
export function layout(o) {
  const [w, h] = PAPERS[o.paper] || PAPERS.A4, page = o.landscape ? [h, w] : [w, h];
  const mapMm = [page[0] - 2 * MARGIN, page[1] - 2 * MARGIN - HEADER - FOOTER];
  let dpi = o.dpi || 96;      // map pixels as on screen, so lines and text keep their size on paper; the picture gets the screen's sharpness on top
  const longest = Math.max(...mapMm) / 25.4 * dpi;
  if (longest > 4000) dpi = Math.floor(4000 / (Math.max(...mapMm) / 25.4));      // browsers draw canvases up to about 4000 pixels safely
  const groundM = mapMm.map((mm) => mm / 1000 * o.scale);
  const px = mapMm.map((mm) => Math.round(mm / 25.4 * dpi));
  return { page, mapMm, groundM, px, resolution: groundM[0] / px[0], dpi };
}

/** The largest usual scale (the most detail) at which an area of w × h metres fits on the map part of the page. */
export function fitScale(widthM, heightM, mapMm) {
  const need = Math.max(widthM / (mapMm[0] / 1000), heightM / (mapMm[1] / 1000));
  return SCALES.find((s) => s >= need) || Math.ceil(need / 10000) * 10000;
}

/** A scale bar of a round length no longer than maxMm on paper: {metres, mm, steps}. */
export function scaleBar(scale, maxMm = 60) {
  const maxM = maxMm / 1000 * scale, pow = 10 ** Math.floor(Math.log10(maxM));
  const metres = [5, 2, 1].map((k) => k * pow).find((m) => m <= maxM) || pow;
  const first = String(metres)[0];
  return { metres, mm: metres / scale * 1000, steps: first === '2' ? 4 : first === '5' ? 5 : 4 };
}

/** '1:500' with a space in thousands: '1:10 000'. */
export const scaleText = (scale) => `1:${Math.round(scale).toLocaleString('en').replace(/,/g, ' ')}`;

/** A length for a scale bar: '25 m', '1 km'. */
export const barText = (m) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);
