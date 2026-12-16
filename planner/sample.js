// What the sample adds beside the invented MiniGIS project of ../mgis2x/sample.js, so that a new
// user sees the whole job at once: a field boundary that is the field outline, a guide line along
// its south edge, and a placed trial with varieties as plot data. Everything is invented. Pure.

import { STARTER_DESIGNS } from './trial/starter.js';
import { makeRecord, plotId } from './trial/record.js';
import { SAMPLE_ORIGIN } from '../mgis2x/sample.js';

export const SAMPLE_SEASON = 'Demo trials 2026';
export const SAMPLE_ZONE = SAMPLE_ORIGIN.epsg;     // when no place is given
export const SAMPLE_TRIAL = '26 Demo East varieties';
export const SAMPLE_BOUNDARY = '26 Demo East boundary';
export const SAMPLE_GUIDE = 'Demo East, south edge';

// A place for the sample is {e, n, epsg}: the same corner the project's fields are counted from
// (../mgis2x/sample.js), and its UTM zone. The user chooses it on the map; without one it is SAMPLE_ORIGIN.
const placeOf = (at) => ({ ...SAMPLE_ORIGIN, ...at });
// a free piece of ground between the project's fields
const boundaryOf = ({ e, n }) => [[e + 48, n - 166], [e + 164, n - 166], [e + 164, n - 76], [e + 48, n - 76]];
const VARIETIES = ['Alma', 'Birk', 'Dagny', 'Embla', 'Frigg', 'Gro', 'Heidrun', 'Idun', 'Jorunn', 'Kari',
  'Liv', 'Magni', 'Nanna', 'Odd', 'Ragna', 'Sif', 'Tyra', 'Ull', 'Vidar', 'Ylva'];

/** The field boundary as GeoJSON text in the sample's UTM zone. */
export function sampleBoundaryGeoJSON(at = {}) {
  const place = placeOf(at), BOUNDARY = boundaryOf(place);
  return JSON.stringify({ type: 'FeatureCollection', crs: { type: 'name', properties: { name: `EPSG:${place.epsg}` } },
    features: [{ type: 'Feature', properties: { NAME: 'Demo East' }, geometry: { type: 'Polygon', coordinates: [[...BOUNDARY, BOUNDARY[0]]] } }] });
}

/** The guide line: the south edge of the boundary, from west to east. */
export const sampleGuide = (at = {}) => { const b = boundaryOf(placeOf(at)); return { a: [...b[0]], b: [...b[1]] }; };

/**
 * The trial: 4 replicates of 20 varieties in small plots, 12 m in from the west and south edge.
 * @returns {{name: string, design: object, record: object, data: {columns: string[], plots: object}}}
 */
export function sampleTrial(at = {}) {
  const place = placeOf(at), BOUNDARY = boundaryOf(place);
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
  const record = makeRecord({ zone: place.epsg, position: [BOUNDARY[0][0] + 12, BOUNDARY[0][1] + 12], angle: 0, ground: true });
  return { name: SAMPLE_TRIAL, design, record, data: { columns: ['VARIETY', 'REP'], plots } };
}
