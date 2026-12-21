import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadOptions } from '../extension/lib/optionsLoader.js';
import { createFieldStore } from '../extension/lib/fieldStore.js';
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

const O = 'https://a.b.workfront.com';
const args = (fieldStore, api) => ({ fieldStore, api, instanceId: 'a.b', origin: O, version: 'v23.0', paramId: 'P1' });
const OPTS = [{ label: 'A', value: 'a' }];

test('a cache miss fetches, stores and returns the options', async () => {
  const fieldStore = createFieldStore(fakeStorage());
  const calls = [];
  const api = { async fetchOptions(...a) { calls.push(a); return OPTS; } };
  assert.deepEqual(await loadOptions(args(fieldStore, api)), { ok: true, options: OPTS });
  assert.deepEqual(calls, [[O, 'v23.0', 'P1']]);
  assert.deepEqual(await fieldStore.getOptions('a.b', 'P1'), OPTS);
});

test('a cache hit makes no request', async () => {
  const fieldStore = createFieldStore(fakeStorage());
  await fieldStore.setOptions('a.b', 'P1', OPTS);
  const api = { async fetchOptions() { throw new Error('must not be called'); } };
  assert.deepEqual(await loadOptions(args(fieldStore, api)), { ok: true, options: OPTS });
});

test('an empty options list is cached too', async () => {
  const fieldStore = createFieldStore(fakeStorage());
  let n = 0;
  const api = { async fetchOptions() { n++; return []; } };
  await loadOptions(args(fieldStore, api));
  await loadOptions(args(fieldStore, api));
  assert.equal(n, 1);
});

test('AuthError gives reason auth and caches nothing', async () => {
  const fieldStore = createFieldStore(fakeStorage());
  const api = { async fetchOptions() { throw new AuthError('u'); } };
  assert.deepEqual(await loadOptions(args(fieldStore, api)), { ok: false, reason: 'auth' });
  assert.equal(await fieldStore.getOptions('a.b', 'P1'), undefined);
});

test('another error gives reason network and caches nothing', async () => {
  const fieldStore = createFieldStore(fakeStorage());
  const api = { async fetchOptions() { throw new ApiError('HTTP 500', 500, 'u'); } };
  assert.deepEqual(await loadOptions(args(fieldStore, api)), { ok: false, reason: 'network' });
  assert.equal(await fieldStore.getOptions('a.b', 'P1'), undefined);
});
