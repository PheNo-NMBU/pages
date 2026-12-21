import test from 'node:test';
import assert from 'node:assert/strict';
import { isSealed, newSalt, openKeys, passphraseProblem, sealKeys, sharedSources, teamKeyFrom } from '../sharedkeys.js';

test('shared keys are sealed: the text holds no key, the right passphrase opens it, a wrong one does not', async () => {
  const salt = newSalt(), k = await teamKeyFrom('correct horse battery', salt, 1000);
  const sealed = await sealKeys({ mapbox: { key: ' pk.eyJ1IjoiYSJ9.x ' }, esri: { key: '' } }, k, salt, 1000);
  assert.ok(isSealed(sealed));
  assert.ok(!JSON.stringify(sealed).includes('pk.eyJ'));
  assert.deepEqual(await openKeys(sealed, k), { mapbox: { key: 'pk.eyJ1IjoiYSJ9.x' } });
  assert.deepEqual(sharedSources(await openKeys(sealed, k)), ['mapbox']);
  const wrong = await teamKeyFrom('correct horse battery!', salt, 1000);
  assert.equal(await openKeys(sealed, wrong), null);
  // a changed byte is noticed
  const bad = { ...sealed, data: sealed.data.slice(0, -4) + (sealed.data.slice(-4) === 'AAAA' ? 'BBBB' : 'AAAA') };
  assert.equal(await openKeys(bad, k), null);
  // the same key seals again with a fresh iv
  const again = await sealKeys({ mapbox: { key: 'pk.x' } }, k, salt, 1000);
  assert.notEqual(again.iv, sealed.iv);
  assert.equal(again.salt, salt);
});

test('the team key cannot be read out of the browser', async () => {
  const k = await teamKeyFrom('correct horse battery', newSalt(), 1000);
  assert.equal(k.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', k));
});

test('a team passphrase is long enough and typed the same twice', () => {
  assert.match(passphraseProblem('short'), /at least/);
  assert.match(passphraseProblem('long enough here', 'long enough there'), /not the same/);
  assert.equal(passphraseProblem('long enough here', 'long enough here'), '');
  assert.equal(isSealed(null), false);
  assert.equal(isSealed({ v: 1 }), false);
});
