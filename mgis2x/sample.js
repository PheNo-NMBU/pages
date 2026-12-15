// An invented project, built as real .mgis2x bytes, for the "Try the sample" button and the tests.

import { concat, encBytes, encDouble, encFixed64, encInt, encStr } from './pbwire.js';

const pt = (num, x, y) => encBytes(num, concat(encDouble(1, x), encDouble(2, y)));
const labelMsg = (num, s) => encBytes(num, encStr(7, s));

function rotate(x, y, cx, cy, deg) {
  const a = deg * Math.PI / 180, dx = x - cx, dy = y - cy;
  return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
}

function table(columns, rows) {
  return encBytes(11, encBytes(1, concat(
    columns.map((c) => encStr(2, c.name)),
    rows.map((r) => encBytes(3, concat(r.map((v) => encStr(1, v))))),
    columns.map((c) => encStr(4, `System.${c.type}, mscorlib, Version=4.0.0.0`)))));
}

/** A field of cols x rows plots (2 x 6 m) at origin, rotated; plus its AB lines layer. */
function fieldLayers(name, ox, oy, cols, rows, deg, folder) {
  const polys = [], data = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x0 = ox + c * 2.5, y0 = oy + r * 7;
    const ring = [[x0, y0], [x0 + 2, y0], [x0 + 2, y0 + 6], [x0, y0 + 6]].map(([x, y]) => rotate(x, y, ox, oy, deg));
    const id = r * cols + c + 101;
    polys.push(encBytes(6, concat(ring.map(([x, y]) => pt(2, x, y)), labelMsg(9, String(id)))));
    data.push([String(id), `Line ${(id * 7) % 23 + 1}`, (12 + (id % 5) * 0.25).toFixed(2).replace(/0$/, '')]);
  }
  const plots = concat(encStr(5, `${name}.shp`), encBytes(7, concat(polys)),
    table([{ name: 'PLOT', type: 'Int32' }, { name: 'ENTRY', type: 'String' }, { name: 'AREA', type: 'Double' }], data),
    folder ? encBytes(26, folder) : []);
  const lines = [];
  for (let c = 0; c < cols; c++) {
    const x = ox + c * 2.5 + 1;
    const a = rotate(x, oy - 3, ox, oy, deg), b = rotate(x, oy + rows * 7 + 2, ox, oy, deg);
    lines.push(encBytes(4, concat(pt(3, a[0], a[1]), pt(3, b[0], b[1]))));
  }
  const ab = concat(encStr(5, `${name}_AB.shp`), encBytes(7, concat(lines)), folder ? encBytes(26, folder) : []);
  return [encBytes(3, plots), encBytes(3, ab)];
}

// Where the sample lies when no place is given: round numbers near the equator, on nobody's ground.
export const SAMPLE_ORIGIN = { e: 500000, n: 100000, epsg: 25832 };

/**
 * @param {{e?: number, n?: number, epsg?: number}} [at] the corner the fields are counted from, and its UTM zone
 * @returns {Uint8Array} bytes of a small invented project
 */
export function sampleProject(at = {}) {
  const guid = concat(encFixed64(1, 0x1234, 0x1), encFixed64(2, 0x5678, 0x2));
  const { e: E, n: N, epsg } = { ...SAMPLE_ORIGIN, ...at };
  const layers = [
    ...fieldLayers('26 Demo North barley', E, N, 12, 4, 18, guid),
    ...fieldLayers('26 Demo North wheat', E + 60, N + 10, 10, 6, 18, guid),
    ...fieldLayers('26 Demo South oats', E - 20, N - 140, 16, 3, -32, null),
    ...fieldLayers('26 Demo Øst havre', E + 180, N - 60, 8, 5, 4, null),
    encBytes(3, concat(encStr(5, 'Sign posts.shp'), encBytes(7, concat(
      [[E + 5, N - 6], [E + 66, N + 2], [E - 14, N - 146]].map(([x, y]) => encBytes(5, pt(3, x, y))))),
      table([{ name: 'TEXT', type: 'String' }], [['North barley'], ['North wheat'], ['']]))),
    encBytes(3, concat(encStr(5, 'Prj_Label'),
      encBytes(8, concat(encBytes(5, pt(3, E + 30, N + 40)), encStr(7, 'Demo farm 2026'))))),
    encBytes(3, encStr(5, 'Empty layer.shp')),
  ];
  return concat(
    encBytes(1, concat(encInt(2, epsg), layers)),
    encStr(2, 'Demo trials 2026'),
    encBytes(20, concat(encBytes(1, guid), encStr(2, 'North'))));
}
