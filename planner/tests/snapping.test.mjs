import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../snapping.js';

// a plot 0..10 x 0..40, and a line from (20, 0) to (20, 30)
const geom = N.snapGeometry([{ coords: [[0, 0], [10, 0], [10, 40], [0, 40]], closed: true }, { coords: [[20, 0], [20, 30]] }, { coords: [[50, 50]] }]);
const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
const even = (m) => ({ near: m, usual: m, far: m });       // the same reach whatever is around
const at = (p, opts, from) => N.snapPoint(p, geom, even(1.5), N.snapOptions(opts), from);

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
  let s = N.snapPoint([5.4, 4.2], g, even(1.5), N.SNAP_DEFAULT); assert.equal(s.kind, 'cross'); assert.ok(near(s.point, [5, 5]));
  s = N.snapPoint([15.5, 5.6], g, even(1.5), N.SNAP_DEFAULT); assert.equal(s.kind, 'cross'); assert.ok(near(s.point, [15, 5]));
  s = N.snapPoint([15.5, 5.6], g, even(1.5), N.snapOptions({ extend: false })); assert.equal(s.snapped, false);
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
  s = N.snapPoint([17.5, 12.1], one, even(1.5), N.SNAP_DEFAULT, [14, 12]); assert.equal(s.kind, 'square'); assert.ok(near(s.point, [17.5, 12]));
  assert.equal(N.snapPoint([17.5, 12.1], one, even(1.5), N.snapOptions({ right: false }), [14, 12]).snapped, false);
  assert.equal(N.snapPoint([14.3, 17], one, even(1.5), N.snapOptions({ parallel: false }), [14, 2]).snapped, false);
  assert.equal(N.snapPoint([14.3, 17], one, even(1.5), N.SNAP_DEFAULT, [14, 2]).kind, 'parallel');
  // far off any direction: left alone
  s = at([17, 16], {}, [14, 12]); assert.equal(s.snapped, false);

});

test('of an end and a midpoint within reach the nearest wins, an end somewhat sooner', () => {
  const geom = N.snapGeometry([{ coords: [[0, 0], [4, 0]] }]);
  assert.equal(N.snapPoint([1.9, 0.2], geom, even(3), N.SNAP_DEFAULT).kind, 'mid');
  assert.equal(N.snapPoint([1.2, 0.2], geom, even(3), N.SNAP_DEFAULT).kind, 'end');
  assert.equal(N.snapPoint([0.3, 0.2], geom, even(3), N.SNAP_DEFAULT).kind, 'end');
});

// from here on one metre is one pixel, so the numbers are what a finger or a pointer meets on the screen
const touch = N.reachFor('touch', 1), mouse = N.reachFor('mouse', 1);
const kind = (p, g, reach, opts = N.SNAP_DEFAULT, from = null) => N.snapPoint(p, g, reach, opts, from).kind;
const rect = (x, y, w, h) => ({ coords: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true });

test('the reach follows the zoom, and a finger reaches further than a pointer', () => {
  assert.deepEqual(N.reachFor('touch', 0.1), { near: 1.5, usual: 2.2, far: 4 });
  assert.ok(touch.near > mouse.near && touch.usual > mouse.usual && touch.far > mouse.far);
  assert.deepEqual(N.reachFor('pen', 1), mouse, 'anything else is as exact as a mouse');
});

test('a corner on its own catches from far, and lets go beyond that', () => {
  const g = N.snapGeometry([rect(0, 0, 300, 300)]);
  assert.equal(kind([-26, -26], g, touch), 'end'); assert.equal(kind([-16, -16], g, mouse), 'end');
  assert.equal(kind([-30, -30], g, touch), ''); assert.equal(kind([-18, -18], g, mouse), '');
});

test('among corners close together there is room between them', () => {
  const g = N.snapGeometry([0, 40, 80, 120].flatMap((x) => [0, 40, 80].map((y) => ({ coords: [[x, y]] }))));
  assert.equal(kind([52, 40], g, touch), 'end');
  assert.equal(kind([60, 60], g, touch), '', 'the middle of four corners is free');
  assert.equal(kind([54, 54], g, touch), '', 'so is a place well off the nearest');
  assert.equal(kind([54, 54], N.snapGeometry([{ coords: [[40, 40]] }]), touch), 'end', 'which the same corner catches when it is alone');
});

test('the outer corner of a block of narrow plots still catches from outside', () => {
  const g = N.snapGeometry(Array.from({ length: 8 }, (_, i) => rect(i * 30, 0, 30, 160)));
  assert.equal(kind([-18, -18], g, touch), 'end'); assert.equal(kind([-20, 60], g, touch), 'edge');
  assert.equal(kind([15, 60], g, touch, N.snapOptions({ cross: false, mids: false, right: false, extend: false })), '', 'inside, the middle of a plot is free');
});

test('corners that lie almost on each other do not weaken one another', () => {
  const g = N.snapGeometry([rect(0, 0, 200, 200), rect(-206, 0, 200, 200), rect(0, -206, 200, 200), rect(-206, -206, 200, 200)]);      // four plots with a narrow path
  const s = N.snapPoint([20, 20], g, touch); assert.equal(s.kind, 'end'); assert.ok(near(s.point, [0, 0]), 'the nearest of the four');
});

test('whoever follows an edge is not pulled along it to a far corner', () => {
  const g = N.snapGeometry([rect(0, 0, 300, 300)]);
  assert.equal(kind([32, 3], g, touch), 'edge'); assert.equal(kind([32, 20], g, touch), 'end');
  assert.equal(kind([18, 3], g, touch), 'end', 'close to the corner it is the corner');
});

test('an edge leaves the middle of a narrow plot free, and reaches further in the open', () => {
  const only = N.snapOptions({ ends: false, cross: false, mids: false, extend: false }), narrow = N.snapGeometry([rect(0, 0, 60, 400)]), wide = N.snapGeometry([rect(0, 0, 400, 400)]);
  assert.equal(kind([18, 130], narrow, touch, only), 'edge'); assert.equal(kind([27, 130], narrow, touch, only), '');
  assert.equal(kind([27, 130], wide, touch, only), 'edge');
});

test('nothing catches less far than before where little is around', () => {
  const g = N.snapGeometry([{ coords: [[0, 0], [400, 0]] }]);
  for (const [reach, old] of [[touch, 22], [mouse, 12]]) {
    assert.equal(kind([-old * 0.7, old * 0.7], g, reach), 'end'); assert.equal(kind([200, old - 0.1], g, reach), 'mid');
    assert.equal(kind([100, old - 0.1], g, reach), 'edge'); assert.equal(kind([-100, old - 0.1], g, reach), 'extend');
  }
});

test('the point before is not caught again', () => {
  const g = N.snapGeometry([{ coords: [[0, 0]] }]);
  assert.equal(kind([30, 0], g, touch), 'end'); assert.equal(kind([30, 0], g, touch, N.SNAP_DEFAULT, [0, 0]), '');
});

test('over a long way a direction pulls no further than an edge', () => {
  const g = N.snapGeometry([{ coords: [[0, 100], [900, 100]] }]);
  assert.equal(kind([300, 10], g, mouse, N.SNAP_DEFAULT, [0, 0]), 'parallel');
  assert.equal(kind([800, 30], g, mouse, N.SNAP_DEFAULT, [0, 0]), '');
});

test('far out on the map the nearest edge is still found among thousands', () => {
  const many = Array.from({ length: 3000 }, (_, i) => ({ coords: [[i * 0.01, 0], [i * 0.01, 50]] }));
  const s = N.snapPoint([15.004, 20], N.snapGeometry(many), mouse, N.snapOptions({ ends: false, mids: false, cross: false }));
  assert.equal(s.kind, 'edge'); assert.ok(near(s.point, [15, 20]));
});
