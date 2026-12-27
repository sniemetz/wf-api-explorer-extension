import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFieldsJob, describeFieldsStatus, bottomStatus, STATUS_KEY } from '../extension/lib/fieldsJob.js';
import { createFieldStore } from '../extension/lib/fieldStore.js';
import { createInstanceStore } from '../extension/lib/instanceStore.js';
import { makeInstance } from '../extension/lib/instance.js';
import { AuthError } from '../extension/lib/instanceApi.js';
import { ApiError } from '../extension/lib/api.js';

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
  };
}

const inst = makeInstance('acme', 'sb02');
const O = inst.origin;
const form = (i) => ({
  name: `F${i}`, objTypes: ['PROJ'],
  categoryParameters: [{ customExpression: null, parameter: { ID: `P${i}`, name: `n${i}`, isActive: true } }],
});

async function setup({ pages = [[form(1), form(2)]], fail } = {}) {
  const area = fakeStorage();
  const instanceStore = createInstanceStore(area);
  await instanceStore.add(inst);
  const fieldStore = createFieldStore(area);
  const statuses = [];
  const origSet = area.set.bind(area);
  area.set = async (o) => { if (STATUS_KEY in o) statuses.push(o[STATUS_KEY]); return origSet(o); };
  let call = 0;
  const api = {
    async fetchFormsPage() {
      const i = call++;
      if (fail) throw fail(i);
      return pages[i] ?? [];
    },
  };
  const job = createFieldsJob({ api, fieldStore, instanceStore, storage: area, now: () => 5000, pageSize: 2 });
  return { area, job, fieldStore, instanceStore, statuses };
}

test('success stores the record, patches the instance and reports done', async () => {
  const { job, area, fieldStore, instanceStore } = await setup();
  await job.start(inst.id, O, 'v23.0');
  const rec = await fieldStore.get(inst.id);
  assert.deepEqual(Object.keys(rec.fields), ['P1', 'P2']);
  assert.equal(rec.fetchedAt, 5000);
  assert.equal(rec.version, 'v23.0');
  const [i] = await instanceStore.list();
  assert.equal(i.fieldsFetchedAt, 5000);
  assert.equal(i.fieldsVersion, 'v23.0');
  assert.deepEqual(area.store[STATUS_KEY], { state: 'done', instanceId: inst.id, fieldCount: 2, finishedAt: 5000, seen: false });
});

test('progress writes the page number', async () => {
  const { job, statuses } = await setup({ pages: [[form(1), form(2)], [form(3)]] });
  await job.start(inst.id, O, 'v23.0');
  assert.deepEqual(statuses.filter((s) => s.state === 'running').map((s) => s.page), [undefined, 1, 2]);
});

test('AuthError fails with reason auth and leaves the old record', async () => {
  const { job, area, fieldStore } = await setup();
  await job.start(inst.id, O, 'v23.0');
  const before = await fieldStore.get(inst.id);
  const bad = await setup({ fail: () => new AuthError('u') });
  bad.area.store[`instanceFields:${inst.id}`] = before;
  await bad.job.start(inst.id, O, 'v23.0');
  assert.deepEqual(bad.area.store[STATUS_KEY], { state: 'failed', instanceId: inst.id, reason: 'auth', finishedAt: 5000, seen: false });
  assert.deepEqual(await bad.fieldStore.get(inst.id), before);
  assert.equal(area.store[STATUS_KEY].state, 'done');
});

test('a network error fails with reason network', async () => {
  const { job, area } = await setup({ fail: () => new ApiError('Network error: x', null, 'u') });
  await job.start(inst.id, O, 'v23.0');
  assert.equal(area.store[STATUS_KEY].reason, 'network');
});

test('a second start while one runs returns the same promise', async () => {
  const { job } = await setup();
  const a = job.start(inst.id, O, 'v23.0');
  const b = job.start(inst.id, O, 'v23.0');
  assert.equal(a, b);
  await a;
});

test('a stale running status becomes failed/interrupted', async () => {
  const area = fakeStorage();
  area.store[STATUS_KEY] = { state: 'running', instanceId: inst.id, page: 2 };
  const job = createFieldsJob({
    api: {}, fieldStore: createFieldStore(area), instanceStore: createInstanceStore(area), storage: area, now: () => 7,
  });
  await job.ready;
  assert.deepEqual(area.store[STATUS_KEY], { state: 'failed', instanceId: inst.id, reason: 'interrupted', finishedAt: 7, seen: false });
});

test('describeFieldsStatus gives text for each state', () => {
  assert.deepEqual(describeFieldsStatus(undefined), { busy: false, text: '' });
  assert.deepEqual(describeFieldsStatus({ state: 'running' }), { busy: true, text: 'Pulling custom fields' });
  assert.deepEqual(describeFieldsStatus({ state: 'running', page: 2 }), { busy: true, text: 'Pulling custom fields, page 2' });
  assert.equal(describeFieldsStatus({ state: 'failed', reason: 'auth' }).text, 'Session expired. Reconnect the instance.');
  assert.equal(describeFieldsStatus({ state: 'failed', reason: 'network' }).text, 'Could not reach Workfront. Stored fields kept.');
  assert.equal(describeFieldsStatus({ state: 'failed', reason: 'interrupted' }).text, 'Pull was interrupted. Stored fields kept.');
  assert.equal(describeFieldsStatus({ state: 'done', fieldCount: 0 }).text, 'No custom fields found');
  assert.equal(describeFieldsStatus({ state: 'done', fieldCount: 1 }).text, '1 custom field');
  assert.equal(describeFieldsStatus({ state: 'done', fieldCount: 376 }).text, '376 custom fields');
  assert.equal(describeFieldsStatus({ state: 'done', fieldCount: 1 }).busy, false);
});

test('bottomStatus shows the status line only for the selected instance', () => {
  const status = { text: 'Pulling custom fields', busy: true, instanceId: 'a' };
  assert.deepEqual(bottomStatus({ status, selectedId: 'a', storedCount: 5 }), { text: 'Pulling custom fields', busy: true });
  assert.deepEqual(bottomStatus({ status: { text: 'Could not reach Workfront. Stored fields kept.', busy: false, instanceId: 'a' }, selectedId: 'a', storedCount: 5 }).text, 'Could not reach Workfront. Stored fields kept.');
});

test('bottomStatus falls back to the stored count of the selected instance (no stale count after a switch)', () => {
  const status = { text: '376 custom fields', busy: false, instanceId: 'a' };
  assert.deepEqual(bottomStatus({ status, selectedId: 'b', storedCount: 12 }), { text: '12 custom fields', busy: false });
  assert.equal(bottomStatus({ status: { text: '', busy: false, instanceId: null }, selectedId: 'b', storedCount: 1 }).text, '1 custom field');
  assert.equal(bottomStatus({ status, selectedId: 'b', storedCount: 0 }).text, 'No custom fields found');
});

test('bottomStatus is empty when nothing is selected or the instance was never pulled', () => {
  const status = { text: '376 custom fields', busy: false, instanceId: 'a' };
  assert.deepEqual(bottomStatus({ status, selectedId: null, storedCount: null }), { text: '', busy: false });
  assert.deepEqual(bottomStatus({ status, selectedId: 'b', storedCount: null }), { text: '', busy: false });
});
