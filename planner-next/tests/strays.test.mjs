import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from '../strays.js';

const line = (x, y) => ({ coords: [[x, y], [x + 50, y + 5]], label: '', attrs: {} });
const good = Array.from({ length: 20 }, (_, i) => line(600000 + i * 12, 6620000 + i * 3));

test('what a stray looks like', () => {
  assert.equal(Y.isZero([[0, 0], [0.2, 0]]), true);
  assert.equal(Y.isZero([[600000, 6620000]]), false);
  assert.equal(Y.looksLikeDegrees([[10.77, 59.66], [10.78, 59.67]]), true);
  assert.equal(Y.looksLikeDegrees([[59.66, 10.77]]), true);
  assert.equal(Y.looksLikeDegrees([[0, 0]]), false);
  assert.equal(Y.looksLikeDegrees([[600000, 6620000]]), false);
  assert.equal(Y.looksLikeDegrees([[150, 120]]), false);
});

test('a sound layer has no strays, even when it is long or has one shape', () => {
  assert.deepEqual(Y.findStrays(good).all, []);
  assert.deepEqual(Y.findStrays([line(600000, 6620000)]).all, []);
  assert.deepEqual(Y.findStrays([line(600000, 6620000), line(603000, 6621000)]).all, []);
  assert.deepEqual(Y.findStrays([]).all, []);
  assert.equal(Y.straysText(Y.findStrays(good), 20), '');
});

test('strays are found and named by what is wrong with them', () => {
  const feats = [...good, { coords: [[0, 0], [0, 0]] }, { coords: [[10.77, 59.66], [10.78, 59.66]] }, line(900000, 6620000)];
  const s = Y.findStrays(feats);
  assert.deepEqual(s.zero, [20]); assert.deepEqual(s.degrees, [21]); assert.deepEqual(s.far, [22]); assert.deepEqual(s.all, [20, 21, 22]);
  assert.equal(s.whole, '');
  assert.ok(Math.abs(s.home[0] - 600139) < 30);
  assert.match(Y.straysText(s, feats.length), /^3 of 23 shapes: 1 at 0, 0 .*1 with coordinates in degrees.*1 far from the rest \(up to 300 km\)\.$/);
});

test('a whole layer in degrees, or at 0, 0, is told apart', () => {
  const deg = [{ coords: [[10.77, 59.66]] }, { coords: [[10.78, 59.67]] }, { coords: [[0, 0]] }];
  assert.equal(Y.findStrays(deg).whole, 'degrees');
  assert.match(Y.straysText(Y.findStrays(deg), 3), /West Africa/);
  assert.equal(Y.findStrays([{ coords: [[0, 0]] }]).whole, 'zero');
});

test('degrees are read as degrees, whichever number comes first', () => {
  const toMetres = ([lon, lat]) => [500000 + (lon - 9) * 56000, lat * 111000];      // a rough UTM 32 for the test
  const home = toMetres([10.77, 59.66]);
  const feats = [line(home[0], home[1]), { coords: [[10.77, 59.66]], label: 'a' }, { coords: [[59.66, 10.77]], label: 'b' }];
  const out = Y.degreesToMetres(feats, [1, 2], toMetres, home);
  assert.equal(out[0], feats[0]);
  assert.deepEqual(out[1].coords[0], home); assert.deepEqual(out[2].coords[0], home); assert.equal(out[2].label, 'b');
  // without neighbours the larger number is taken for the latitude
  const alone = Y.degreesToMetres([{ coords: [[59.66, 10.77]] }, { coords: [[10.77, 59.66]] }, { coords: [[120.5, 30]] }], [0, 1, 2], toMetres);
  assert.deepEqual(alone[0].coords[0], home); assert.deepEqual(alone[1].coords[0], home); assert.deepEqual(alone[2].coords[0], toMetres([120.5, 30]));
});

test('a second site is not a mistake, a layer a world away is', () => {
  const siteA = Array.from({ length: 60 }, (_, i) => [600000 + i * 10, 6620000]), siteB = Array.from({ length: 40 }, (_, i) => [640000 + i * 10, 6630000]);
  assert.deepEqual(Y.farFrom([...siteA, ...siteB]).far, []);
  const africa = Array.from({ length: 40 }, (_, i) => [10 + i, 60]);
  assert.equal(Y.farFrom([...siteA, ...africa]).far.length, 40);
  assert.deepEqual(Y.farFrom([...siteA, [640000, 6630000]]).far, [60]);
  assert.deepEqual(Y.farFrom([null, null]).far, []);
});
