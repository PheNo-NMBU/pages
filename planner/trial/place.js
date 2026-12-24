// Putting a built trial on the map. Pure. Same rules as MGIS2X Manager's ops/experiment_place.py.
//
// Angles are degrees counter-clockwise; at 0 the rows run west to east and row numbers grow
// northwards. Corners are named as seen before turning: bl (row 1, column 1), br, tr, tl.
// Coordinates are the map's projected system (metres), so shapes keep their size.

import { tx } from '../../mgis2x/i18n.js';
import { TrialError } from './design.js';

export const CORNERS = ['bl', 'br', 'tr', 'tl'];
/** Edge -> [corner it starts at, corner it ends at], counter-clockwise. */
export const EDGES = { bottom: ['bl', 'br'], right: ['br', 'tr'], top: ['tr', 'tl'], left: ['tl', 'bl'] };
const EDGE_ANGLE = { bottom: 0, right: 90, top: 180, left: 270 };
const rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI;

const mapShapes = (t, fn) => {
  const moved = (feats) => feats.map((f) => ({ ...f, coords: f.coords.map(fn) }));
  return { ...t, plots: moved(t.plots), lines: moved(t.lines), points: moved(t.points), origin: fn(t.origin) };
};

/** A copy turned counter-clockwise by `by` degrees around `pivot` (default: the trial's origin). */
export function rotate(t, by, pivot = t.origin) {
  const [px, py] = pivot, ca = Math.cos(rad(by)), sa = Math.sin(rad(by));
  const out = mapShapes(t, ([x, y]) => [px + (x - px) * ca - (y - py) * sa, py + (x - px) * sa + (y - py) * ca]);
  out.angle = t.angle + by;
  return out;
}

export const translate = (t, dx, dy) => mapShapes(t, ([x, y]) => [x + dx, y + dy]);

/** Map positions of the four corners of the plot grid: {bl, br, tr, tl} */
export function corners(t) {
  const [w, h] = t.size, ca = Math.cos(rad(t.angle)), sa = Math.sin(rad(t.angle)), [ox, oy] = t.origin;
  const at = (x, y) => [ox + x * ca - y * sa, oy + x * sa + y * ca];
  return { bl: at(0, 0), br: at(w, 0), tr: at(w, h), tl: at(0, h) };
}

const checkCorner = (c) => { if (!CORNERS.includes(c)) throw new TrialError(tx`Unknown corner "${c}".`); };

/** The trial with `corner` at `position`, turned to `angle` (not added to an earlier angle). */
export function place(t, position, angle = 0, corner = 'bl') {
  checkCorner(corner);
  const turned = rotate(t, angle - t.angle);
  const [cx, cy] = corners(turned)[corner];
  const out = translate(turned, position[0] - cx, position[1] - cy);
  out.angle = angle;
  return out;
}

/** Turn a placed trial by `by` degrees around one of its corners. */
export function pivot(t, corner, by) {
  checkCorner(corner);
  return rotate(t, by, corners(t)[corner]);
}

/** Where a placed trial is, as numbers: enough to make it again from its design. */
export const placementOf = (t, corner = 'bl') => ({ corner, position: corners(t)[corner], angle: norm(t.angle) });

/** Direction from a to b in degrees counter-clockwise from east. */
export function bearing(a, b) {
  if (a[0] === b[0] && a[1] === b[1]) throw new TrialError(tx('The line has no length.'));
  return deg(Math.atan2(b[1] - a[1], b[0] - a[0]));
}

/** The point on the endless line through a and b nearest to `point`. */
export function project(point, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], d2 = dx * dx + dy * dy;
  if (d2 === 0) throw new TrialError(tx('The line has no length.'));
  const k = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / d2;
  return [a[0] + k * dx, a[1] + k * dy];
}

/** Angle in (-180, 180]. */
export function norm(angle) {
  let a = angle % 360;
  if (a > 180) a -= 360; else if (a <= -180) a += 360;
  return a;
}

/**
 * Lay one edge of the grid along a drawn line (two points; direction first to second).
 * `flip` reverses the line, which puts the grid on its other side. The edge's start corner goes
 * to the point on the line nearest to `start` (default: the line's first point), moved `offset`
 * metres sideways into the grid's side.
 * @returns {{trial, corner: string, position: number[], angle: number, skew: number}}
 */
export function alignToLine(t, line, { edge = 'bottom', start = null, offset = 0, flip = false } = {}) {
  if (!EDGES[edge]) throw new TrialError(tx`Unknown edge "${edge}".`);
  const [a, b] = flip ? [line[1], line[0]] : [line[0], line[1]];
  const direction = bearing(a, b), angle = norm(direction - EDGE_ANGLE[edge]), corner = EDGES[edge][0];
  let [px, py] = project(start || a, a, b);
  if (offset) { const n = rad(direction + 90); px += offset * Math.cos(n); py += offset * Math.sin(n); }
  return { trial: place(t, [px, py], angle, corner), corner, position: [px, py], angle, skew: 0 };
}

/**
 * Turn a placed trial so that one of its edges runs parallel to a line, without moving it away: it turns around its
 * anchor corner (pivot 'corner') or its middle (pivot 'middle'), by the smallest turn that makes the edge parallel.
 * @returns {{trial, corner, position, angle, by}} by: the turn in degrees
 */
export function turnParallel(t, line, { edge = 'bottom', corner = 'bl', pivot = 'corner' } = {}) {
  if (!EDGES[edge]) throw new TrialError(tx`Unknown edge "${edge}".`);
  checkCorner(corner);
  const dir = bearing(line[0], line[1]);
  // the line has two directions: take the one that turns the trial least
  const options = [dir, dir + 180].map((d) => norm(d - EDGE_ANGLE[edge]));
  const turn = (a) => { const d = ((a - t.angle) % 360 + 540) % 360 - 180; return d; };
  const angle = Math.abs(turn(options[0])) <= Math.abs(turn(options[1])) ? options[0] : options[1], by = turn(angle);
  const c = corners(t), around = pivot === 'middle' ? [(c.bl[0] + c.tr[0]) / 2, (c.bl[1] + c.tr[1]) / 2] : c[corner];
  const turned = rotate(t, by, around);
  const position = corners(turned)[corner];
  return { trial: turned, corner, position, angle: norm(turned.angle), by };
}

/** Where two endless lines cross. */
export function intersection([[x1, y1], [x2, y2]], [[x3, y3], [x4, y4]]) {
  const den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4);
  if (Math.abs(den) < 1e-12) throw new TrialError(tx('The two lines are parallel; they never meet.'));
  const k = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den;
  return [x1 + k * (x2 - x1), y1 + k * (y2 - y1)];
}

/** For each corner: the directions of its two edges from it, in degrees from the trial's angle (along the rows, across them). */
const CORNER_EDGES = { bl: [0, 90], br: [180, 90], tr: [180, 270], tl: [0, 270] };

/**
 * Put a corner where two lines meet. The grid is laid into the quarter that holds `toward` (default: the far ends of
 * both lines). Without `corner`, the rows run along line1 and the corner is bl or tl, whichever fits. With `corner`,
 * that corner of the grid goes where the lines meet, and the rows run along whichever of the two lines lets it fit
 * the quarter (`rowsAlong`: 1 or 2). When the lines are not at a right angle the grid follows the line its rows run
 * along and `skew` says how many degrees the other is off.
 * @returns {{trial, corner: string, position: number[], angle: number, skew: number, rowsAlong: number}}
 */
export function alignToTwoLines(t, line1, line2, toward = null, corner = null) {
  if (corner) checkCorner(corner);
  const cross = intersection(line1, line2);
  const away = (line) => bearing(cross, line.reduce((far, p) => (Math.hypot(p[0] - cross[0], p[1] - cross[1]) > Math.hypot(far[0] - cross[0], far[1] - cross[1]) ? p : far)));
  let d1 = away(line1), d2 = away(line2);
  if (toward) {
    const want = bearing(cross, toward);
    for (const c1 of [d1, d1 + 180]) for (const c2 of [d2, d2 + 180]) {
      const span = norm(c2 - c1), rel = norm(want - c1);
      if ((span > 0 && rel >= 0 && rel <= span) || (span < 0 && rel >= span && rel <= 0)) { d1 = c1; d2 = c2; }
    }
  }
  const turn = norm(d2 - d1), skew = Math.abs(Math.abs(turn) - 90);
  if (!corner) {
    const angle = norm(d1), c = turn >= 0 ? 'bl' : 'tl';
    return { trial: place(t, cross, angle, c), corner: c, position: cross, angle, skew, rowsAlong: 1 };
  }
  // the corner's two edges turn one way or the other; the rows go along the line that makes them turn as the quarter does
  const [ea, ec] = CORNER_EDGES[corner], ccw = norm(ec - ea) > 0;
  const rowsAlong = ccw === (turn >= 0) ? 1 : 2, angle = norm((rowsAlong === 1 ? d1 : d2) - ea);
  return { trial: place(t, cross, angle, corner), corner, position: cross, angle, skew, rowsAlong };
}

/**
 * The trial's own directions from its corners: along the rows (row 1 from column 1 on), across them (from row 1 on),
 * each a unit vector, and the middle of the plot grid. Lets the user move it "2 m along the rows" whatever its bearing.
 */
export function axesOf(c) {
  const unit = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; };
  return { along: unit(c.bl, c.br), across: unit(c.bl, c.tl), centre: [(c.bl[0] + c.tr[0]) / 2, (c.bl[1] + c.tr[1]) / 2] };
}

/** Where a point goes when it is turned clockwise (as seen on a map with north up) by `deg` around `pivot`. */
export function turnPoint(p, pivotAt, deg) {
  const r = (deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r), dx = p[0] - pivotAt[0], dy = p[1] - pivotAt[1];
  return [pivotAt[0] + dx * cs + dy * sn, pivotAt[1] - dx * sn + dy * cs];
}
