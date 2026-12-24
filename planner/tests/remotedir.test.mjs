import test from 'node:test';
import assert from 'node:assert/strict';
import { remoteFolder, memoryStore, isRemote } from '../remotedir.js';

const text = async (fh) => (await fh.getFile()).text();
async function writeText(dir, name, content, opts) {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable(opts);
  await w.write(content); await w.close();
}

test('reads and lists like a folder of the computer', async () => {
  const dir = remoteFolder(memoryStore({ 'planner-backup.json': '{"saved":"a"}', 'users/kari.json': '{}', 'images/a.tif': new Uint8Array([1, 2, 3]) }), 'Trials');
  assert.equal(dir.name, 'Trials');
  assert.ok(isRemote(dir));
  assert.equal(await text(await dir.getFileHandle('planner-backup.json')), '{"saved":"a"}');
  const names = []; for await (const n of dir.keys()) names.push(n);
  assert.deepEqual(names.sort(), ['images', 'planner-backup.json', 'users']);
  const users = await dir.getDirectoryHandle('users');
  const kids = []; for await (const [n, x] of users.entries()) kids.push(`${n}:${x.kind}`);
  assert.deepEqual(kids, ['kari.json:file']);
  assert.equal((await (await (await dir.getDirectoryHandle('images')).getFileHandle('a.tif')).getFile()).size, 3);
  assert.equal(await dir.queryPermission({ mode: 'readwrite' }), 'granted');
});

test('a missing file or folder is NotFoundError, as on the computer', async () => {
  const dir = remoteFolder(memoryStore({}), 'x');
  await assert.rejects(dir.getFileHandle('planner-backup.json'), { name: 'NotFoundError' });
  await assert.rejects(dir.getDirectoryHandle('users'), { name: 'NotFoundError' });
  const users = await dir.getDirectoryHandle('users', { create: true });
  await writeText(users, 'ola.json', '{}');
  assert.equal(await text(await users.getFileHandle('ola.json')), '{}');
});

test('a colleague\'s save in between is never written over', async () => {
  const store = memoryStore({ 'planner-backup.json': 'first' });
  const phone = remoteFolder(store, 'Trials'), pc = remoteFolder(store, 'Trials');
  assert.equal(await text(await phone.getFileHandle('planner-backup.json')), 'first');
  assert.equal(await text(await pc.getFileHandle('planner-backup.json')), 'first');
  await writeText(pc, 'planner-backup.json', 'from the computer');
  await assert.rejects(writeText(phone, 'planner-backup.json', 'from the phone'), { name: 'ConflictError' });
  assert.equal(new TextDecoder().decode(store.data.get('planner-backup.json').bytes), 'from the computer');
  // after reading again, the phone may save
  assert.equal(await text(await phone.getFileHandle('planner-backup.json')), 'from the computer');
  await writeText(phone, 'planner-backup.json', 'from the phone');
  assert.equal(new TextDecoder().decode(store.data.get('planner-backup.json').bytes), 'from the phone');
});

test('two saves in a row from one device need no reading in between', async () => {
  const store = memoryStore({}), dir = remoteFolder(store, 'Trials');
  await writeText(dir, 'planner-backup.json', 'one');
  await writeText(dir, 'planner-backup.json', 'two');
  assert.equal(new TextDecoder().decode(store.data.get('planner-backup.json').bytes), 'two');
});

test('a file not read here is written as on a computer; overwrite skips the guard', async () => {
  const store = memoryStore({ 'users/ola.json': 'before the reload', 'planner-backup.json': 'a' }), dir = remoteFolder(store, 'Trials');
  await writeText(await dir.getDirectoryHandle('users'), 'ola.json', 'after the reload');
  assert.equal(new TextDecoder().decode(store.data.get('users/ola.json').bytes), 'after the reload');
  await text(await dir.getFileHandle('planner-backup.json'));
  store.data.get('planner-backup.json').version = 'changed elsewhere';
  await writeText(dir, 'planner-backup.json', 'b', { overwrite: true });
  assert.equal(new TextDecoder().decode(store.data.get('planner-backup.json').bytes), 'b');
});

test('removing a file and a folder', async () => {
  const store = memoryStore({ 'history/a.json': '1', 'history/b.json': '2', 'x.json': '3' }), dir = remoteFolder(store, 'T');
  await dir.removeEntry('x.json');
  await (await dir.getDirectoryHandle('history')).removeEntry('a.json');
  assert.deepEqual([...store.data.keys()], ['history/b.json']);
  await assert.rejects(dir.removeEntry('nothing'), { name: 'NotFoundError' });
});

test('names with a slash are refused', async () => {
  const dir = remoteFolder(memoryStore({}), 'T');
  await assert.rejects(dir.getFileHandle('../x', { create: true }), TypeError);
  await assert.rejects(dir.getDirectoryHandle('a/b', { create: true }), TypeError);
});
