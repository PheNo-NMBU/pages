import test from 'node:test';
import assert from 'node:assert/strict';
import { addStep, backOf, current, forwardOf, goTo, listing, startTimeline } from '../timeline.js';

test('back and forward along one line of changes', () => {
  let tl = startTimeline('s0');
  tl = addStep(tl, 's1', 'one'); tl = addStep(tl, 's2', 'two');
  assert.equal(current(tl).state, 's2');
  tl = goTo(tl, backOf(tl).id); assert.equal(current(tl).state, 's1');
  tl = goTo(tl, backOf(tl).id); assert.equal(current(tl).state, 's0');
  assert.equal(backOf(tl), null);
  tl = goTo(tl, forwardOf(tl).id); tl = goTo(tl, forwardOf(tl).id);
  assert.equal(current(tl).state, 's2'); assert.equal(forwardOf(tl), null);
});

test('a change after going back starts a branch; the old one can still be reached', () => {
  let tl = startTimeline('s0');
  tl = addStep(tl, 'a1', 'a1'); tl = addStep(tl, 'a2', 'a2');
  tl = goTo(tl, 1);
  tl = addStep(tl, 'b2', 'b2');
  assert.equal(current(tl).branch, 1);
  assert.equal(forwardOf(tl), null);
  tl = goTo(tl, backOf(tl).id);
  assert.equal(forwardOf(tl).state, 'b2', 'forward goes along the branch walked last');
  tl = goTo(tl, 2);
  assert.equal(current(tl).state, 'a2');
  tl = goTo(tl, 1);
  assert.equal(forwardOf(tl).state, 'a2');
  const l = listing(tl);
  assert.equal(l.length, 4);
  assert.ok(l.find((x) => x.id === 1).here);
  assert.ok(l.find((x) => x.id === 2).ahead && !l.find((x) => x.id === 3).onPath);
});
