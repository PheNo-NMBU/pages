import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RELEASES, APP_VERSION, compareVersions, newsSince, releaseTime } from '../releases.js';

test('releases: newest first, each with a time and plain items', () => {
  assert.equal(APP_VERSION, RELEASES[0].version);
  for (let i = 0; i < RELEASES.length; i++) {
    const r = RELEASES[i];
    assert.match(r.version, /^\d+\.\d+\.\d+$/);
    assert.ok(!Number.isNaN(Date.parse(r.date)), `${r.version} has a date`);
    assert.ok(r.items.length >= 1 && r.items.length <= 4, `${r.version} has one to four items`);
    for (const it of r.items) { assert.ok(it.text.length > 10 && it.text.length <= 140, it.text); assert.equal(typeof it.guide, 'string'); }
    if (i) { assert.equal(compareVersions(RELEASES[i - 1].version, r.version), 1, `${r.version} is older than the one above it`); assert.ok(Date.parse(RELEASES[i - 1].date) >= Date.parse(r.date)); }
  }
});

test('releases: every guide link points at a section of the guide', () => {
  const guide = readFileSync(new URL('../guide.html', import.meta.url), 'utf8');
  for (const r of RELEASES) for (const it of r.items) if (it.guide) assert.ok(guide.includes(`id="${it.guide}"`), `guide.html has #${it.guide}`);
});

test('releases: versions compare as numbers', () => {
  assert.equal(compareVersions('0.9.0', '0.10.0'), -1);
  assert.equal(compareVersions('0.31.1', '0.31.0'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
});

test('releases: what a user is told', () => {
  const list = [{ version: '0.3.0' }, { version: '0.2.1' }, { version: '0.2.0' }, { version: '0.1.0' }];
  assert.deepEqual(newsSince('0.2.0', true, list).map((r) => r.version), ['0.3.0', '0.2.1']);
  assert.deepEqual(newsSince('0.3.0', true, list), []);
  assert.deepEqual(newsSince('', false, list), [], 'a first visit is not an update');
  assert.deepEqual(newsSince(null, true, list, 2).map((r) => r.version), ['0.3.0', '0.2.1'], 'data from before versions were noted');
  assert.deepEqual(newsSince('0.9.0', true, list), [], 'a newer version seen: nothing');
});

test('releases: a time that reads as a date', () => {
  assert.match(releaseTime('2026-12-15T17:30:00Z', 'en-GB'), /15 December 2026/);
  assert.equal(releaseTime('nonsense'), '');
});
