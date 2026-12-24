// The timeline of one browser session: every change as a step that can be gone back to and forward again.
// Going back and then changing something starts a new branch; the old branch stays and can still be reached.
// Pure: a step holds whatever state it is given (the app gives the workspace and the shapes); no DOM, no storage.

import { tx } from '../mgis2x/i18n.js';

export const MAX_STEPS = 300;

/** @returns a timeline whose only step is the state at the start */
export function startTimeline(state, what = tx('Opened'), when = new Date()) {
  return { steps: [{ id: 0, parent: null, at: when.toISOString(), what, state, branch: 0, next: null }], at: 0, branches: 1 };
}

const byId = (tl, id) => tl.steps.find((s) => s.id === id) || null;
export const current = (tl) => byId(tl, tl.at);

/** A new step after the current one. Stepping off a point that already has a step after it starts a new branch. */
export function addStep(tl, state, what, when = new Date()) {
  const here = current(tl), kids = tl.steps.filter((s) => s.parent === here.id);
  const branch = kids.length ? tl.branches : here.branch;
  const id = Math.max(...tl.steps.map((s) => s.id)) + 1;
  const step = { id, parent: here.id, at: when.toISOString(), what, state, branch, next: null };
  let steps = [...tl.steps.map((s) => (s.id === here.id ? { ...s, next: id } : s)), step];
  // the oldest steps go first when there are too many; the step it stands on and its way back stay
  if (steps.length > MAX_STEPS) {
    const keep = new Set(); for (let s = step; s; s = steps.find((x) => x.id === s.parent)) keep.add(s.id);
    const drop = steps.find((s) => !keep.has(s.id) && !steps.some((k) => k.parent === s.id)) || steps.find((s) => s.parent === null && !keep.has(s.id));
    if (drop) steps = steps.filter((s) => s !== drop);
  }
  return { steps, at: id, branches: tl.branches + (kids.length ? 1 : 0) };
}

/** One step back: the step before the current one, or null at the start. */
export const backOf = (tl) => { const c = current(tl); return c && c.parent !== null ? byId(tl, c.parent) : null; };
/** One step forward along the branch last walked, or null at its end. */
export const forwardOf = (tl) => { const c = current(tl); return c && c.next !== null ? byId(tl, c.next) : null; };

/** Stand on another step; the steps between remember this way as the one to go forward along. */
export function goTo(tl, id) {
  if (!byId(tl, id)) return tl;
  const way = new Map();
  for (let s = byId(tl, id); s && s.parent !== null; s = byId(tl, s.parent)) way.set(s.parent, s.id);
  return { ...tl, steps: tl.steps.map((s) => (way.has(s.id) ? { ...s, next: way.get(s.id) } : s)), at: id };
}

/** The steps for a list, newest first: each says whether it is on the way to where the user stands. */
export function listing(tl) {
  const on = new Set();
  for (let s = current(tl); s; s = s.parent === null ? null : byId(tl, s.parent)) on.add(s.id);
  for (let s = current(tl); s && s.next !== null; s = byId(tl, s.next)) on.add(s.next);
  return [...tl.steps].reverse().map((s) => ({ id: s.id, at: s.at, what: s.what, branch: s.branch, here: s.id === tl.at, onPath: on.has(s.id), ahead: on.has(s.id) && isAhead(tl, s.id) }));
}
function isAhead(tl, id) {
  for (let s = current(tl); s && s.next !== null; s = byId(tl, s.next)) if (s.next === id) return true;
  return false;
}
