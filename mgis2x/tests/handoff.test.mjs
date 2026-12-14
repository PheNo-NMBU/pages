import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HANDOFF_MAX_AGE_MS, handoffItem, handoffUsable } from '../handoff.js';

test('a handed-over project is usable only when complete and fresh', () => {
  const item = handoffItem(new Uint8Array([1, 2, 3]), 'farm.mgis2x', 1000);
  assert.deepEqual(item, { name: 'farm.mgis2x', bytes: new Uint8Array([1, 2, 3]), when: 1000 });
  assert.equal(handoffUsable(item, 1000), true);
  assert.equal(handoffUsable(item, 1000 + HANDOFF_MAX_AGE_MS), true);
  assert.equal(handoffUsable(item, 1001 + HANDOFF_MAX_AGE_MS), false, 'too old');
  assert.equal(handoffUsable(item, 999), false, 'from the future');
  assert.equal(handoffUsable(null, 1000), false);
  assert.equal(handoffUsable({ ...item, bytes: new Uint8Array(0) }, 1000), false);
  assert.equal(handoffUsable({ ...item, bytes: [1, 2] }, 1000), false);
  assert.equal(handoffItem(new Uint8Array([1]), '', 5).name, 'project.mgis2x');
});
