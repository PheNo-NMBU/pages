import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../rules.js';

const rows = [
  { label: '101', attrs: { variety: 'Bjarne', yield: '4.8', rep: '1' } },
  { label: '102', attrs: { variety: 'Mirakel', yield: '3,9', rep: '1' } },
  { label: '103', attrs: { variety: 'bjarne', yield: '5', rep: '2' } },
  { label: '104', attrs: { variety: 'Zebra', rep: '2' } },
  { label: '105', attrs: { variety: 'Mirakel', yield: 'lost', rep: '02' } },
];
const pick = (c) => R.rowsMatching(rows, { conditions: [c] });

test('numbers: comma or point, text that is no number is left out', () => {
  assert.deepEqual([R.numberOf('4,5'), R.numberOf(' 4.5 '), R.numberOf('-3'), R.numberOf('1e3'), R.numberOf('.5')], [4.5, 4.5, -3, 1000, 0.5]);
  assert.ok([R.numberOf(''), R.numberOf('lost'), R.numberOf('4.5 t'), R.numberOf('1.2.3')].every(Number.isNaN));
  assert.deepEqual(pick({ column: 'yield', op: 'gt', value: '4' }), [0, 2]);
  assert.deepEqual(pick({ column: 'yield', op: 'le', value: '4,8' }), [0, 1]);
  assert.deepEqual(pick({ column: 'yield', op: 'between', value: '5', value2: '3.9' }), [0, 1, 2]);
  assert.deepEqual(pick({ column: 'yield', op: 'lt', value: '100' }), [0, 1, 2]);
});

test('text: without case; numbers in text compare as numbers; lists, parts, empty cells', () => {
  assert.deepEqual(pick({ column: 'variety', op: 'eq', value: 'BJARNE' }), [0, 2]);
  assert.deepEqual(pick({ column: 'variety', op: 'ne', value: 'bjarne' }), [1, 3, 4]);
  assert.deepEqual(pick({ column: 'rep', op: 'eq', value: '2' }), [2, 3, 4]);
  assert.deepEqual(pick({ column: 'variety', op: 'in', value: 'zebra, mirakel' }), [1, 3, 4]);
  assert.deepEqual(pick({ column: 'variety', op: 'has', value: 'RAK' }), [1, 4]);
  assert.deepEqual(pick({ column: '(label)', op: 'starts', value: '10' }), [0, 1, 2, 3, 4]);
  assert.deepEqual(pick({ column: 'yield', op: 'empty' }), [3]);
  assert.deepEqual(pick({ column: 'yield', op: 'filled' }), [0, 1, 2, 4]);
});

test('several conditions: all of them or any one; with what is ticked; in words; what is missing', () => {
  const a = { column: 'variety', op: 'eq', value: 'mirakel' }, b = { column: 'rep', op: 'eq', value: '1' };
  assert.deepEqual(R.rowsMatching(rows, { all: true, conditions: [a, b] }), [1]);
  assert.deepEqual(R.rowsMatching(rows, { all: false, conditions: [a, b] }), [0, 1, 4]);
  assert.deepEqual(R.rowsMatching(rows, { conditions: [a, { column: 'yield', op: 'gt', value: '' }] }), [1, 4], 'an unfinished condition is left out');
  assert.deepEqual(R.rowsMatching(rows, { conditions: [] }), []);
  assert.deepEqual([R.combine([0, 3], [1, 3]), R.combine([0, 3], [1, 3], 'add'), R.combine([0, 3], [1, 3], 'remove'), R.combine([0, 3], [1, 3], 'within')], [[1, 3], [0, 1, 3], [0], [3]]);
  assert.equal(R.ruleText({ all: true, conditions: [{ column: 'yield', op: 'between', value: '3', value2: '5' }, b, { column: '(label)', op: 'filled' }] }), 'yield between 3 and 5 and rep is 1 and label has a value');
  assert.equal(R.ruleText({ all: false, conditions: [a, b] }), 'variety is mirakel or rep is 1');
  assert.deepEqual([R.conditionProblem({}), R.conditionProblem({ column: 'x' }), R.conditionProblem({ column: 'x', op: 'eq' }), R.conditionProblem({ column: 'x', op: 'gt', value: 'a' }), R.conditionProblem({ column: 'x', op: 'between', value: '1' }), R.conditionProblem({ column: 'x', op: 'empty' })],
    ['Choose a column.', 'Choose how to compare.', 'Type a value.', '"a" is not a number.', 'Type both ends as numbers.', '']);
});
