import test from 'node:test';
import assert from 'node:assert/strict';
import { OTHER, SERIES, STEPS, colourScale, sourceName, valueOf } from '../colorby.js';

test('a value keeps its colour: sorted names take the colours in their fixed order', () => {
  const s = colourScale(['Thor', 'Odin', '', 'Odin', 'Frigg'], 'attr:Variety');
  assert.equal(s.kind, 'categories');
  assert.deepEqual(s.legend, [{ colour: SERIES[0], label: 'Frigg', count: 1 }, { colour: SERIES[1], label: 'Odin', count: 2 }, { colour: SERIES[2], label: 'Thor', count: 1 }]);
  assert.equal(s.colourOf('Odin'), SERIES[1]);
  assert.equal(s.colourOf(''), null);
  assert.equal(colourScale(['', '']).kind, 'none');
});

test('more than eight names: the eight most common keep a colour, the rest are Other', () => {
  const values = [];
  for (let i = 1; i <= 11; i++) for (let k = 0; k < (i <= 8 ? 3 : 1); k++) values.push(`V${i}`);
  const s = colourScale(values, 'attr:Variety');
  assert.equal(s.legend.length, 9);
  assert.deepEqual(s.legend.at(-1), { colour: OTHER, label: 'Other (3 values)', count: 3 });
  assert.equal(s.colourOf('V10'), OTHER);
  assert.equal(s.colourOf('V2'), SERIES[1]);
});

test('many numbers: five equal steps of one hue; few numbers stay names', () => {
  const s = colourScale(Array.from({ length: 21 }, (_, i) => String(i * 5)), 'attr:Yield');
  assert.equal(s.kind, 'numbers');
  assert.deepEqual(s.legend.map((l) => l.label), ['0 to 20', '20 to 40', '40 to 60', '60 to 80', '80 to 100']);
  assert.equal(s.colourOf('0'), STEPS[0]);
  assert.equal(s.colourOf('100'), STEPS[4]);
  assert.equal(s.colourOf('52,5'), STEPS[2]);
  assert.equal(s.legend.reduce((a, l) => a + l.count, 0), 21);
  assert.equal(colourScale(['1', '2', '3', '1'], 'attr:Rep').kind, 'categories');
});

test('kind of plot: fixed order and names', () => {
  const s = colourScale(['border', 'research', 'research'], 'category');
  assert.deepEqual(s.legend.map((l) => l.label), ['Research plots', 'Border plots']);
  assert.equal(valueOf({ category: 'border', attrs: { A: 3 } }, 'category'), 'border');
  assert.equal(valueOf({ attrs: { A: 3 } }, 'attr:A'), '3');
  assert.equal(valueOf({ attrs: { A: null } }, 'attr:A'), '');
  assert.equal(sourceName('attr:Variety'), 'Variety');
});
