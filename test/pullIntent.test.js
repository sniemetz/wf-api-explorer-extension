import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPullIntent, INTENT_TTL_MS } from '../extension/lib/pullIntent.js';

function fakeStorage() {
  const store = {};
  return {
    store,
    async get(keys) {
      const out = {};
      for (const k of [].concat(keys)) if (k in store) out[k] = store[k];
      return out;
    },
    async set(obj) { Object.assign(store, obj); },
    async remove(keys) { for (const k of [].concat(keys)) delete store[k]; },
  };
}

const I = { instanceId: 'a.b', origin: 'https://a.b.workfront.com', version: 'v23.0' };
function setup() {
  const s = { t: 0 };
  s.intent = createPullIntent(fakeStorage(), { now: () => s.t });
  return s;
}

test('TTL is 10 minutes', () => assert.equal(INTENT_TTL_MS, 600_000));

test('take without markConnected returns null (connect did not succeed)', async () => {
  const s = setup();
  await s.intent.set(I);
  assert.equal(await s.intent.take(), null);
});

test('set, markConnected, take returns the intent once', async () => {
  const s = setup();
  await s.intent.set(I);
  assert.equal(await s.intent.markConnected('a.b'), true);
  assert.deepEqual(await s.intent.take(), I);
  assert.equal(await s.intent.take(), null);
});

test('markConnected for another instance is refused', async () => {
  const s = setup();
  await s.intent.set(I);
  assert.equal(await s.intent.markConnected('c.d'), false);
  assert.equal(await s.intent.take(), null);
});

test('an intent older than 10 minutes does not start a pull', async () => {
  const s = setup();
  await s.intent.set(I);
  s.t = 600_001;
  assert.equal(await s.intent.markConnected('a.b'), false);
  await s.intent.set(I);
  s.t = 600_001 + 1;
  await s.intent.markConnected('a.b');
  s.t = 600_001 + 600_002;
  assert.equal(await s.intent.take(), null);
});

test('connect done in time but taken late is dropped', async () => {
  const s = setup();
  await s.intent.set(I);
  s.t = 1;
  await s.intent.markConnected('a.b');
  s.t = 600_001;
  assert.equal(await s.intent.take(), null);
});

test('a second set replaces the first', async () => {
  const s = setup();
  await s.intent.set(I);
  const J = { ...I, instanceId: 'c.d', origin: 'https://c.d.workfront.com' };
  await s.intent.set(J);
  assert.equal(await s.intent.markConnected('a.b'), false);
  assert.equal(await s.intent.markConnected('c.d'), true);
  assert.deepEqual(await s.intent.take(), J);
});

test('clear drops the intent', async () => {
  const s = setup();
  await s.intent.set(I);
  await s.intent.markConnected('a.b');
  await s.intent.clear();
  assert.equal(await s.intent.take(), null);
});
