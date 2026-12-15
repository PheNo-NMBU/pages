import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matchTopics, TOUR_STEPS } from '../helptopics.js';

const topics = [
  { id: 'start', title: 'Start: seasons and layers', text: 'Open the planner and press Add. A drone map.' },
  { id: 'export', title: 'Export: files for people and machines', text: 'Trimble display, WINTERSTEIGER, KML for a map.' },
  { id: 'field', title: 'In the field', text: 'Set out with GPS. Export nothing here.' },
];

test('help: every word must be in a topic; a word in the title comes first', () => {
  assert.deepEqual(matchTopics(topics, '').map((t) => t.id), ['start', 'export', 'field']);
  assert.deepEqual(matchTopics(topics, 'TRIMBLE').map((t) => t.id), ['export']);
  assert.deepEqual(matchTopics(topics, 'map').map((t) => t.id), ['start', 'export']);
  assert.deepEqual(matchTopics(topics, 'export').map((t) => t.id), ['export', 'field']);
  assert.deepEqual(matchTopics(topics, 'gps trimble'), []);
});

test('help: the tour is short, and each step points at a section of the guide', () => {
  const guide = readFileSync(new URL('../guide.html', import.meta.url), 'utf8');
  assert.ok(TOUR_STEPS.length >= 4 && TOUR_STEPS.length <= 8);
  assert.equal(new Set(TOUR_STEPS.map((s) => s.key)).size, TOUR_STEPS.length);
  for (const s of TOUR_STEPS) {
    assert.ok(s.title.length <= 40 && s.text.length <= 320, s.key);
    if (s.guide) assert.ok(guide.includes(`id="${s.guide}"`), `guide.html has #${s.guide}`);
  }
});
