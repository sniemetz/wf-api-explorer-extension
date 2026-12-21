import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pullFields, MAX_PAGES } from '../extension/lib/fieldPull.js';
import { ApiError } from '../extension/lib/api.js';
import { AuthError } from '../extension/lib/instanceApi.js';

const O = 'https://a.b.workfront.com';
const V = 'v23.0';

// n forms; form i holds field i.
const forms = (start, n) => Array.from({ length: n }, (_, i) => ({
  name: `F${start + i}`, objTypes: ['PROJ'],
  categoryParameters: [{ customExpression: null, parameter: { ID: `P${start + i}`, name: `n${start + i}`, isActive: true } }],
}));

function fakeApi(sizes, { failOn } = {}) {
  const calls = [];
  let active = 0;
  let overlap = false;
  return {
    calls,
    get overlap() { return overlap; },
    async fetchFormsPage(origin, version, first, limit) {
      if (active) overlap = true;
      active++;
      calls.push({ origin, version, first, limit });
      await new Promise((r) => setTimeout(r, 1));
      active--;
      if (calls.length === failOn) throw new AuthError('HTTP 401', 401, 'u');
      return forms(first, sizes[calls.length - 1] ?? 0);
    },
  };
}

test('three pages: 100, 100, 37 forms', async () => {
  const api = fakeApi([100, 100, 37]);
  const seen = [];
  const r = await pullFields({ api, origin: O, version: V, onPage: (n) => seen.push(n) });
  assert.deepEqual(api.calls.map((c) => c.first), [0, 100, 200]);
  assert.ok(api.calls.every((c) => c.limit === 100 && c.origin === O && c.version === V));
  assert.equal(api.overlap, false);
  assert.deepEqual(seen, [1, 2, 3]);
  assert.equal(r.pages, 3);
  assert.equal(Object.keys(r.fields).length, 237);
  assert.equal(r.byObject.PROJ.length, 237);
});

test('an empty first page makes one call and returns an empty result', async () => {
  const api = fakeApi([0]);
  const r = await pullFields({ api, origin: O, version: V });
  assert.equal(api.calls.length, 1);
  assert.deepEqual(r, { fields: {}, byObject: {}, pages: 1 });
});

test('a full last page asks once more and stops on the empty page', async () => {
  const api = fakeApi([100, 0]);
  const r = await pullFields({ api, origin: O, version: V });
  assert.equal(api.calls.length, 2);
  assert.equal(r.pages, 2);
});

test('a custom page size is used for the limit and the stop rule', async () => {
  const api = fakeApi([10, 3]);
  await pullFields({ api, origin: O, version: V, pageSize: 10 });
  assert.deepEqual(api.calls.map((c) => [c.first, c.limit]), [[0, 10], [10, 10]]);
});

test('AuthError on page 2 rejects with no partial result', async () => {
  const api = fakeApi([100, 100], { failOn: 2 });
  await assert.rejects(pullFields({ api, origin: O, version: V }), AuthError);
});

test('a server that never returns a short page stops at MAX_PAGES with an ApiError', async () => {
  let n = 0;
  const api = { async fetchFormsPage(o, v, first) { n++; return forms(first, 100); } };
  await assert.rejects(pullFields({ api, origin: O, version: V }), (e) => e instanceof ApiError && /too many pages/i.test(e.message));
  assert.equal(n, MAX_PAGES);
});

test('a page larger than the limit is rejected', async () => {
  const api = { async fetchFormsPage(o, v, first) { return forms(first, 101); } };
  await assert.rejects(pullFields({ api, origin: O, version: V }), (e) => e instanceof ApiError);
});

test('more distinct fields than maxFields rejects with an ApiError', async () => {
  const api = fakeApi([3]);
  await assert.rejects(pullFields({ api, origin: O, version: V, maxFields: 2 }), (e) => e instanceof ApiError && /too many fields/i.test(e.message));
  const ok = fakeApi([3]);
  assert.equal(Object.keys((await pullFields({ api: ok, origin: O, version: V, maxFields: 3 })).fields).length, 3);
});
