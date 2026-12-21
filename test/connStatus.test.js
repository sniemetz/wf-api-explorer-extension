import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStatusCache, dotInfo, TTL_MS } from '../extension/lib/connStatus.js';

const inst = { id: 'a.b' };
function setup(result = true) {
  const s = { t: 0, calls: 0, result };
  const check = async () => { s.calls += 1; if (s.result instanceof Error) throw s.result; return s.result; };
  s.cache = createStatusCache({ check, now: () => s.t });
  return s;
}

test('TTL is 60 s', () => assert.equal(TTL_MS, 60_000));

test('get caches for 60 s', async () => {
  const s = setup(true);
  assert.equal(await s.cache.get(inst), 'connected');
  s.t = 59_999;
  assert.equal(await s.cache.get(inst), 'connected');
  assert.equal(s.calls, 1);
  s.t = 60_001;
  await s.cache.get(inst);
  assert.equal(s.calls, 2);
});

test('peek is null before, state after, null when expired', async () => {
  const s = setup(true);
  assert.equal(s.cache.peek('a.b'), null);
  await s.cache.get(inst);
  assert.equal(s.cache.peek('a.b'), 'connected');
  s.t = 60_001;
  assert.equal(s.cache.peek('a.b'), null);
});

test('false gives disconnected', async () => {
  assert.equal(await setup(false).cache.get(inst), 'disconnected');
});

test('two simultaneous gets send one check', async () => {
  const s = setup(true);
  const [x, y] = await Promise.all([s.cache.get(inst), s.cache.get(inst)]);
  assert.equal(s.calls, 1);
  assert.equal(x, 'connected');
  assert.equal(y, 'connected');
});

test('a check that throws shows disconnected and is not cached', async () => {
  const s = setup(new Error('boom'));
  assert.equal(await s.cache.get(inst), 'disconnected');
  assert.equal(s.cache.peek('a.b'), null);
  await s.cache.get(inst);
  assert.equal(s.calls, 2);
});

test('set stores a state', () => {
  const s = setup();
  s.cache.set('a.b', false);
  assert.equal(s.cache.peek('a.b'), 'disconnected');
});

test('dotInfo', () => {
  assert.deepEqual(dotInfo('connected'), { cls: 'dot connected', label: 'Connected' });
  assert.deepEqual(dotInfo('disconnected'), { cls: 'dot disconnected', label: 'Not connected' });
  assert.deepEqual(dotInfo('checking'), { cls: 'dot checking', label: 'Checking' });
  assert.deepEqual(dotInfo(undefined), { cls: 'dot checking', label: 'Checking' });
});

import { createCheck } from '../extension/lib/connStatus.js';

const deps = (o = {}) => ({
  getVersion: () => 'v23.0', hasAccess: async () => true, probe: async () => ({ status: 200, count: 3 }), originOf: () => 'https://a.b.workfront.com', ...o,
});

test('createCheck: unknown version throws, so the cache does not keep a red', async () => {
  const check = createCheck(deps({ getVersion: () => null }));
  await assert.rejects(() => check(inst));
  const cache = createStatusCache({ check });
  assert.equal(await cache.get(inst), 'disconnected');
  assert.equal(cache.peek('a.b'), null);
});

test('createCheck: no access gives false, probe 200 gives true, 401 gives false', async () => {
  assert.equal(await createCheck(deps({ hasAccess: async () => false }))(inst), false);
  assert.equal(await createCheck(deps())(inst), true);
  assert.equal(await createCheck(deps({ probe: async () => ({ status: 401, count: null }) }))(inst), false);
});
