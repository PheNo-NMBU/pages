// What the sample adds beside the invented MiniGIS project of ../mgis2x/sample.js, so that a new
// user sees the whole job at once: a field boundary that is the field outline, a guide line along
// its south edge, and a placed trial with varieties as plot data. Everything is invented. Pure.

import { STARTER_DESIGNS } from './trial/starter.js';
import { makeRecord, plotId } from './trial/record.js';

export const SAMPLE_SEASON = 'Demo trials 2026';
export const SAMPLE_ZONE = 25832;
export const SAMPLE_TRIAL = '26 Demo East varieties';
export const SAMPLE_BOUNDARY = '26 Demo East boundary';
export const SAMPLE_GUIDE = 'Demo East, south edge';

// the same corner the project's fields are counted from
const E = 600200, N = 6615300;
// a free piece of ground between the project's fields
const BOUNDARY = [[E + 48, N - 166], [E + 164, N - 166], [E + 164, N - 76], [E + 48, N - 76]];
const VARIETIES = ['Alma', 'Birk', 'Dagny', 'Embla', 'Frigg', 'Gro', 'Heidrun', 'Idun', 'Jorunn', 'Kari',
  'Liv', 'Magni', 'Nanna', 'Odd', 'Ragna', 'Sif', 'Tyra', 'Ull', 'Vidar', 'Ylva'];

/** The field boundary as GeoJSON text in the sample's UTM zone. */
export function sampleBoundaryGeoJSON() {
  return JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: `EPSG:${SAMPLE_ZONE}` } },
    features: [{ type: 'Feature', properties: { NAME: 'Demo East' }, geometry: { type: 'Polygon', coordinates: [[...BOUNDARY, BOUNDARY[0]]] } }] });
}

/** The guide line: the south edge of the boundary, from west to east. */
export const sampleGuide = () => ({ a: [...BOUNDARY[0]], b: [...BOUNDARY[1]] });

/**
 * The trial: 4 replicates of 20 varieties in small plots, 12 m in from the west and south edge.
 * @returns {{name: string, design: object, record: object, data: {columns: string[], plots: object}}}
 */
export function sampleTrial() {
  const starter = STARTER_DESIGNS.find((d) => d.pattern.rows === 4 && d.pattern.cols === 20) || STARTER_DESIGNS[0];
  const design = { ...starter, pattern: { ...starter.pattern, name: SAMPLE_TRIAL } };
  const { rows, cols } = design.pattern;
  const plots = {};
  for (let r = 1; r <= rows; r++) {
    for (let c = 1; c <= cols; c++) {
      const variety = VARIETIES[(c - 1 + (r - 1) * 7) % VARIETIES.length];   // every variety once in each replicate, in another order
      plots[plotId(r, c)] = { label: variety, attrs: { VARIETY: variety, REP: r } };
    }
  }
  const record = makeRecord({ zone: SAMPLE_ZONE, position: [BOUNDARY[0][0] + 12, BOUNDARY[0][1] + 12], angle: 0, ground: true });
  return { name: SAMPLE_TRIAL, design, record, data: { columns: ['VARIETY', 'REP'], plots } };
}
