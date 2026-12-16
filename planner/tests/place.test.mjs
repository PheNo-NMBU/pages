import test from 'node:test';
import assert from 'node:assert/strict';
import { axesOf, turnPoint } from '../trial/place.js';

test('a trial\'s own directions and turning around any point', () => {
  const c = { bl: [0, 0], br: [0, 10], tr: [-5, 10], tl: [-5, 0] };      // rows run north
  const a = axesOf(c);
  assert.deepEqual(a.along, [0, 1]);
  assert.deepEqual(a.across, [-1, 0]);
  assert.deepEqual(a.centre, [-2.5, 5]);
  const p = turnPoint([0, 10], [0, 0], 90);                              // north turned clockwise goes east
  assert.ok(Math.abs(p[0] - 10) < 1e-9 && Math.abs(p[1]) < 1e-9);
  assert.deepEqual(turnPoint([3, 4], [3, 4], 37), [3, 4]);
});
