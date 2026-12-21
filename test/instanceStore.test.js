import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstanceStore } from '../extension/lib/instanceStore.js';
import { makeInstance } from '../extension/lib/instance.js';

function fakeStorage() {
  const store = {};
  return {
    store,
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) if (k in store) out[k] = store[k];
      return out;
    },
    async set(obj) { Object.assign(store, obj); },
    async remove(keys) { for (const k of [].concat(keys)) delete store[k]; },
  };
}

const A = makeInstance('acme', 'sb02');
const B = makeInstance('beta', 'sb01');

test('list is empty at first', async () => {
  assert.deepEqual(await createInstanceStore(fakeStorage()).list(), []);
});

test('add stores a record without the origin', async () => {
  const s = createInstanceStore(fakeStorage());
  assert.equal(await s.add(A), 'added');
  assert.deepEqual(await s.list(), [{ id: 'acme.sb02', domain: 'acme', env: 'sb02', fieldsFetchedAt: null, fieldsVersion: null }]);
});

test('add twice returns exists and keeps one record', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A);
  assert.equal(await s.add(A), 'exists');
  assert.equal((await s.list()).length, 1);
});

test('remove calls onRemove and drops the record', async () => {
  const removed = [];
  const s = createInstanceStore(fakeStorage(), { onRemove: async (id) => { removed.push(id); } });
  await s.add(A);
  await s.add(B);
  await s.remove(A.id);
  assert.deepEqual(removed, ['acme.sb02']);
  assert.deepEqual((await s.list()).map((i) => i.id), ['beta.sb01']);
});

test('remove clears the selection only when it matches', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A);
  await s.add(B);
  await s.setSelected(B.id);
  await s.remove(A.id);
  assert.equal(await s.getSelected(), B.id);
  await s.remove(B.id);
  assert.equal(await s.getSelected(), null);
});

test('getSelected returns null for a stale id', async () => {
  const area = fakeStorage();
  const s = createInstanceStore(area);
  await s.add(A);
  area.store.selectedInstance = 'gone.sb09';
  assert.equal(await s.getSelected(), null);
});

test('setSelected(null) clears the selection', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A);
  await s.setSelected(A.id);
  await s.setSelected(null);
  assert.equal(await s.getSelected(), null);
});

test('patch merges fields into one record only', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A);
  await s.add(B);
  await s.patch(A.id, { fieldsFetchedAt: 123, fieldsVersion: 'v23.0' });
  const [a, b] = await s.list();
  assert.equal(a.fieldsFetchedAt, 123);
  assert.equal(a.fieldsVersion, 'v23.0');
  assert.equal(a.domain, 'acme');
  assert.equal(b.fieldsFetchedAt, null);
});

test('add does not select the instance (None is the fallback)', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A);
  assert.equal(await s.getSelected(), null);
});

test('removing the selected instance falls back to None', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A); await s.add(B);
  await s.setSelected(A.id);
  await s.remove(A.id);
  assert.equal(await s.getSelected(), null);
});

test('removing another instance keeps the selection', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A); await s.add(B);
  await s.setSelected(A.id);
  await s.remove(B.id);
  assert.equal(await s.getSelected(), A.id);
});

test('setSelected(null) selects None', async () => {
  const s = createInstanceStore(fakeStorage());
  await s.add(A);
  await s.setSelected(A.id);
  await s.setSelected(null);
  assert.equal(await s.getSelected(), null);
});
