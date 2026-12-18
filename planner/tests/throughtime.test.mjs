import test from 'node:test';
import assert from 'node:assert/strict';
import { flightDate, passAt, passSpan, stopNear, stopText, timeStops } from '../throughtime.js';

const images = [
  { id: 'a', name: '20260614 Vollebekk M3M rgb.tif' },
  { id: 'b', name: '20260614_Kirkejordet_P4.tif' },
  { id: 'c', name: '2026-05-20 Vollebekk.tif' },
  { id: 'd', name: 'old picture.tif' },
];
const passes = [{ date: '2026-06-02', cloud: 18 }, { date: '2026-06-14', cloud: 4.2 }, { date: '2026-05-01', cloud: null }];

test('stops: every date with a flight or a pass, oldest first', () => {
  assert.equal(flightDate(images[2]), '2026-05-20');
  assert.equal(flightDate(images[3]), '');
  const stops = timeStops(images, passes);
  assert.deepEqual(stops.map((s) => [s.date, s.orthoIds.join(''), !!s.pass]), [
    ['2026-05-01', '', true], ['2026-05-20', 'c', false], ['2026-06-02', '', true], ['2026-06-14', 'ab', true]]);
  assert.deepEqual(timeStops([], []), []);
});

test('a stop shows that day\'s pass or the latest before it', () => {
  const stops = timeStops(images, passes);
  assert.equal(passAt(stops, 1).date, '2026-05-01');
  assert.equal(passAt(stops, 3).date, '2026-06-14');
  assert.equal(passAt(timeStops(images, []), 2), null);
  assert.equal(stopText(stops, 3), '14 Jun 2026 · 2 orthomosaics · Sentinel-2, 4 % cloud');
  assert.equal(stopText(stops, 1), '20 May 2026 · 1 orthomosaic · Sentinel-2 of 1 May 2026');
  assert.equal(stopText(stops, 0), '1 May 2026 · Sentinel-2');
});

test('starting stop and the span searched for passes', () => {
  const stops = timeStops(images, passes);
  assert.equal(stopNear(stops, ''), 3);
  assert.equal(stopNear(stops, '2026-05-22'), 1);
  assert.equal(stopNear([], '2026-05-22'), -1);
  const today = new Date(Date.UTC(2026, 11, 17));
  assert.deepEqual(passSpan(images, today), { from: '2025-12-17', to: '2026-12-17' });
  assert.deepEqual(passSpan([{ name: '20240501 x.tif' }], today), { from: '2024-05-01', to: '2026-12-17' });
  assert.deepEqual(passSpan([{ name: '20190501 x.tif' }], today), { from: '2023-12-17', to: '2026-12-17' });
});
