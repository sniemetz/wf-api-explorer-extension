import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFieldStore } from '../extension/lib/fieldStore.js';

function fakeStorage() {
  const store = {};
  return {
    store,
    async get(keys) {
      if (keys === null) return { ...store };
      const out = {};
      for (const k of [].concat(keys)) if (k in store) out[k] = store[k];
      return out;
    },
    async set(obj) { Object.assign(store, obj); },
    async remove(keys) { for (const k of [].concat(keys)) delete store[k]; },
    async getKeys() { return Object.keys(store); },
  };
}

const data = (over = {}) => ({
  fields: { P1: { id: 'P1', name: 'a', flags: ['x', 'y'] } },
  byObject: { PROJ: ['P1'] },
  version: 'v23.0',
  ...over,
});
const ID = 'acme.sb02';

test('get returns undefined before the first save', async () => {
  assert.equal(await createFieldStore(fakeStorage()).get(ID), undefined);
});

test('first save writes the record and reports changed', async () => {
  const s = createFieldStore(fakeStorage());
  assert.deepEqual(await s.save(ID, data(), 1000), { changed: true });
  const r = await s.get(ID);
  assert.deepEqual(r.fields, data().fields);
  assert.deepEqual(r.byObject, data().byObject);
  assert.equal(r.fetchedAt, 1000);
  assert.equal(r.version, 'v23.0');
  assert.match(r.hash, /^[0-9a-f]{64}$/);
});

test('unchanged content reports changed:false, keeps the fields and updates fetchedAt', async () => {
  const s = createFieldStore(fakeStorage());
  await s.save(ID, data(), 1000);
  const before = await s.get(ID);
  assert.deepEqual(await s.save(ID, data(), 2000), { changed: false });
  const after = await s.get(ID);
  assert.deepEqual(after.fields, before.fields);
  assert.equal(after.hash, before.hash);
  assert.equal(after.fetchedAt, 2000);
});

test('key order does not change the hash', async () => {
  const s = createFieldStore(fakeStorage());
  await s.save(ID, data(), 1);
  const reordered = data({ fields: { P1: { flags: ['y', 'x'], name: 'a', id: 'P1' } } });
  assert.deepEqual(await s.save(ID, reordered, 2), { changed: false });
});

test('changed content is stored and clears this instance options only', async () => {
  const area = fakeStorage();
  const s = createFieldStore(area);
  await s.save(ID, data(), 1);
  await s.setOptions(ID, 'P1', [{ label: 'A', value: 'a' }]);
  await s.setOptions('other.sb01', 'P1', [{ label: 'Z', value: 'z' }]);
  const next = data({ fields: { P1: { id: 'P1', name: 'renamed' } } });
  assert.deepEqual(await s.save(ID, next, 2), { changed: true });
  assert.equal(await s.getOptions(ID, 'P1'), undefined);
  assert.deepEqual(await s.getOptions('other.sb01', 'P1'), [{ label: 'Z', value: 'z' }]);
});

test('unchanged content keeps the options cache', async () => {
  const s = createFieldStore(fakeStorage());
  await s.save(ID, data(), 1);
  await s.setOptions(ID, 'P1', [{ label: 'A', value: 'a' }]);
  await s.save(ID, data(), 2);
  assert.deepEqual(await s.getOptions(ID, 'P1'), [{ label: 'A', value: 'a' }]);
});

test('setOptions then getOptions returns the list', async () => {
  const s = createFieldStore(fakeStorage());
  await s.setOptions(ID, 'P7', [{ label: 'A', value: 'a' }]);
  assert.deepEqual(await s.getOptions(ID, 'P7'), [{ label: 'A', value: 'a' }]);
  assert.equal(await s.getOptions(ID, 'P8'), undefined);
});

test('clearOptions removes every field of the instance and keeps the record and other instances', async () => {
  const s = createFieldStore(fakeStorage());
  await s.save(ID, data(), 1);
  await s.setOptions(ID, 'P1', [{ label: 'A', value: 'a' }]);
  await s.setOptions(ID, 'P2', [{ label: 'B', value: 'b' }]);
  await s.setOptions('other.sb01', 'P1', [{ label: 'Z', value: 'z' }]);
  await s.clearOptions(ID);
  assert.equal(await s.getOptions(ID, 'P1'), undefined);
  assert.equal(await s.getOptions(ID, 'P2'), undefined);
  assert.ok(await s.get(ID));
  assert.ok(await s.getOptions('other.sb01', 'P1'));
});

test('clearOptions does not match an instance id that only shares a prefix', async () => {
  const s = createFieldStore(fakeStorage());
  await s.setOptions('acme.sb02', 'P1', [{ label: 'A', value: 'a' }]);
  await s.setOptions('acme.sb02x', 'P1', [{ label: 'B', value: 'b' }]);
  await s.clearOptions('acme.sb02');
  assert.ok(await s.getOptions('acme.sb02x', 'P1'));
});

test('clearOptions works when the area has no getKeys', async () => {
  const area = fakeStorage();
  delete area.getKeys;
  const s = createFieldStore(area);
  await s.setOptions(ID, 'P1', [{ label: 'A', value: 'a' }]);
  await s.clearOptions(ID);
  assert.equal(await s.getOptions(ID, 'P1'), undefined);
});

test('remove deletes the record and the options of that instance', async () => {
  const area = fakeStorage();
  const s = createFieldStore(area);
  await s.save(ID, data(), 1);
  await s.setOptions(ID, 'P1', [{ label: 'A', value: 'a' }]);
  await s.remove(ID);
  assert.deepEqual(Object.keys(area.store), []);
});
