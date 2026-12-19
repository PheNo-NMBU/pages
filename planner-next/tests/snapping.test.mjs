import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../snapping.js';

// a plot 0..10 x 0..40, and a line from (20, 0) to (20, 30)
const geom = N.snapGeometry([{ coords: [[0, 0], [10, 0], [10, 40], [0, 40]], closed: true }, { coords: [[20, 0], [20, 30]] }, { coords: [[50, 50]] }]);
const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
const at = (p, opts, from) => N.snapPoint(p, geom, 1.5, N.snapOptions(opts), from);

test('what can be caught is read from the shapes', () => {
  assert.equal(geom.vertices.length / 2, 7);
  assert.equal(geom.segments.length / 4, 5, 'four edges of the plot, closed, and the line');
});

test('ends, midpoints, edges and extensions', () => {
  let s = at([10.6, 0.7]); assert.equal(s.kind, 'end'); assert.ok(near(s.point, [10, 0]));
  s = at([10.8, 20.5]); assert.equal(s.kind, 'mid'); assert.ok(near(s.point, [10, 20]));
  s = at([10.8, 9]); assert.equal(s.kind, 'edge'); assert.ok(near(s.point, [10, 9]));
  s = at([20.9, 36]); assert.equal(s.kind, 'extend'); assert.ok(near(s.point, [20, 36]));
  s = at([30, 20]); assert.equal(s.snapped, false); assert.deepEqual(s.point, [30, 20]);
  s = at([50.5, 50.5]); assert.equal(s.kind, 'end');
});

test('crossings, also of a line with the extension of another', () => {
  const g = N.snapGeometry([{ coords: [[0, 0], [10, 10]] }, { coords: [[0, 10], [10, 0]] }, { coords: [[20, 5], [30, 5]] }, { coords: [[15, 0], [15, 3]] }]);
  let s = N.snapPoint([5.4, 4.2], g, 1.5, N.SNAP_DEFAULT); assert.equal(s.kind, 'cross'); assert.ok(near(s.point, [5, 5]));
  s = N.snapPoint([15.5, 5.6], g, 1.5, N.SNAP_DEFAULT); assert.equal(s.kind, 'cross'); assert.ok(near(s.point, [15, 5]));
  s = N.snapPoint([15.5, 5.6], g, 1.5, N.snapOptions({ extend: false })); assert.equal(s.snapped, false);
});

test('each kind can be switched off, and all at once', () => {
  assert.equal(at([10.6, 0.7], { ends: false }).kind, 'cross', 'a corner is also where two edges cross');
  assert.equal(at([10.6, 0.7], { ends: false, cross: false }).kind, 'edge');
  assert.equal(at([10.8, 20.5], { mids: false }).kind, 'edge');
  assert.equal(at([10.8, 9], { edges: false }).snapped, false);
  assert.equal(at([20.9, 36], { extend: false }).snapped, false);
  assert.equal(at([10.6, 0.7], { on: false }).snapped, false);
  assert.deepEqual(N.snapOptions(null), N.SNAP_DEFAULT); assert.equal(N.snapOptions({ mids: false }).ends, true);
});

test('right angle onto a line, and parallel or square to a line nearby', () => {
  // from (14, 12), the foot on the plot edge x = 10 is (10, 12)
  let s = at([10.7, 12.9], {}, [14, 12]); assert.equal(s.kind, 'foot'); assert.ok(near(s.point, [10, 12]));
  // drawing up from (14, 2), nearly parallel to the edges: the direction is kept
  s = at([14.3, 17], {}, [14, 2]); assert.equal(s.kind, 'parallel'); assert.ok(near(s.point, [14, 17]));
  // drawing sideways from (14, 12), nearly square to them
  const one = N.snapGeometry([{ coords: [[20, 0], [20, 30]] }]);
  s = N.snapPoint([17.5, 12.1], one, 1.5, N.SNAP_DEFAULT, [14, 12]); assert.equal(s.kind, 'square'); assert.ok(near(s.point, [17.5, 12]));
  assert.equal(N.snapPoint([17.5, 12.1], one, 1.5, N.snapOptions({ right: false }), [14, 12]).snapped, false);
  assert.equal(N.snapPoint([14.3, 17], one, 1.5, N.snapOptions({ parallel: false }), [14, 2]).snapped, false);
  assert.equal(N.snapPoint([14.3, 17], one, 1.5, N.SNAP_DEFAULT, [14, 2]).kind, 'parallel');
  // far off any direction: left alone
  s = at([17, 16], {}, [14, 12]); assert.equal(s.snapped, false);

});

test('of an end and a midpoint within reach the nearest wins, an end somewhat sooner', () => {
  const geom = N.snapGeometry([{ coords: [[0, 0], [4, 0]] }]);
  assert.equal(N.snapPoint([1.9, 0.2], geom, 3, N.SNAP_DEFAULT).kind, 'mid');
  assert.equal(N.snapPoint([1.2, 0.2], geom, 3, N.SNAP_DEFAULT).kind, 'end');
  assert.equal(N.snapPoint([0.3, 0.2], geom, 3, N.SNAP_DEFAULT).kind, 'end');
});
