import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTractors, tractorForm, tractorProblem } from '../tractors.js';

test('tractors: cleaned, and what they fill in', () => {
  const list = normalizeTractors([{ name: ' Big ', width: '3,0', sections: 2, way: '1.5' }, { name: 'big', width: 2 }, { name: 'Small', width: 1.5, way: '' }, { name: '', width: 3 }, { name: 'Zero', width: 0 }]);
  assert.deepEqual(list, [{ name: 'Big', width: 3, sections: 2, way: 1.5 }, { name: 'Small', width: 1.5, sections: 1, way: null }]);
  assert.deepEqual(tractorForm(list[0]), { machine: true, machineName: 'Big', machineWidth: '3', sections: '2', way: '1.5' });
  assert.equal('way' in tractorForm(list[1]), false);
  assert.match(tractorProblem({ name: 'Big', width: 3 }, list), /already/);
  assert.match(tractorProblem({ name: 'X', width: 'a' }, list), /working width/);
  assert.equal(tractorProblem({ name: 'X', width: 2, way: '' }, list), '');
});
