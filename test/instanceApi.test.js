import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInstanceApi, AuthError, categoryUrl, optionsUrl } from '../extension/lib/instanceApi.js';
import { ApiError } from '../extension/lib/api.js';

const O = 'https://a.b.workfront.com';
const V = 'v23.0';
const res = (status, body = '') => ({ status, ok: status >= 200 && status < 300, text: async () => body });

test('categoryUrl has the paging parameters and the spec field list', () => {
  const u = categoryUrl(O, V, 0, 100);
  assert.ok(u.startsWith(`${O}/attask/api/${V}/category/search?fields=`));
  assert.ok(u.includes('$$FIRST=0&$$LIMIT=100'));
  for (const f of ['ID', 'name', 'catObjCode', 'objTypes', 'categoryParameters:customExpression',
    'categoryParameters:parameter:name', 'categoryParameters:parameter:ID', 'categoryParameters:parameter:displayType',
    'categoryParameters:parameter:dataType', 'categoryParameters:parameter:isActive', 'categoryParameters:parameter:label',
    'categoryParameters:parameter:lastUpdateDate', 'categoryParameters:parameter:fieldDefinition:*']) {
    assert.ok(u.split('&')[0].split('fields=')[1].split(',').includes(f), f);
  }
  assert.ok(!u.includes('configurations'));
  assert.ok(!u.includes('parameterOptions'));
  assert.ok(!u.includes(' '));
});

test('categoryUrl passes the offset', () => {
  assert.ok(categoryUrl(O, V, 200, 100).includes('$$FIRST=200&$$LIMIT=100'));
});

test('optionsUrl asks for label and value only', () => {
  assert.equal(optionsUrl(O, V, 'P1'), `${O}/attask/api/${V}/param/P1?fields=parameterOptions:label,parameterOptions:value`);
});

test('urls refuse a foreign origin', () => {
  assert.throws(() => categoryUrl('https://evil.com', V, 0, 100));
  assert.throws(() => optionsUrl('https://evil.com', V, 'P1'));
});

test('probe returns status and null count on 401', async () => {
  const api = createInstanceApi(async () => res(401, '{"error":{}}'));
  assert.deepEqual(await api.probe(O, V), { status: 401, count: null });
});

test('probe returns the count on 200', async () => {
  const urls = [];
  const api = createInstanceApi(async (u) => { urls.push(u); return res(200, '{"data":{"count":7}}'); });
  assert.deepEqual(await api.probe(O, V), { status: 200, count: 7 });
  assert.deepEqual(urls, [`${O}/attask/api/${V}/param/count?isActive=true`]);
});

test('probe on a 200 with a non-JSON body gives a null count', async () => {
  const api = createInstanceApi(async () => res(200, '<html>'));
  assert.deepEqual(await api.probe(O, V), { status: 200, count: null });
});

test('probe maps a network error to status 0', async () => {
  const api = createInstanceApi(async () => { throw new Error('offline'); });
  assert.deepEqual(await api.probe(O, V), { status: 0, count: null });
});

test('fetchFormsPage returns the data array', async () => {
  const api = createInstanceApi(async () => res(200, '{"data":[{"name":"F1"}]}'));
  assert.deepEqual(await api.fetchFormsPage(O, V, 0), [{ name: 'F1' }]);
});

test('fetchFormsPage uses the given limit', async () => {
  const urls = [];
  const api = createInstanceApi(async (u) => { urls.push(u); return res(200, '{"data":[]}'); });
  await api.fetchFormsPage(O, V, 100, 50);
  assert.ok(urls[0].includes('$$FIRST=100&$$LIMIT=50'));
});

test('fetchFormsPage rejects with AuthError on 401', async () => {
  const api = createInstanceApi(async () => res(401));
  await assert.rejects(api.fetchFormsPage(O, V, 0), (e) => e instanceof AuthError && e.status === 401);
});

test('fetchFormsPage rejects with ApiError on 500 and on a bad body', async () => {
  await assert.rejects(createInstanceApi(async () => res(500)).fetchFormsPage(O, V, 0), (e) => e instanceof ApiError && e.status === 500);
  await assert.rejects(createInstanceApi(async () => res(200, 'nope')).fetchFormsPage(O, V, 0), (e) => e instanceof ApiError);
  await assert.rejects(createInstanceApi(async () => res(200, '{"data":{}}')).fetchFormsPage(O, V, 0), (e) => e instanceof ApiError);
});

test('fetchFormsPage maps a network error to ApiError with status null', async () => {
  const api = createInstanceApi(async () => { throw new Error('offline'); });
  await assert.rejects(api.fetchFormsPage(O, V, 0), (e) => e instanceof ApiError && e.status === null);
});

test('fetchOptions strips ID and objCode', async () => {
  const body = JSON.stringify({ data: { parameterOptions: [{ ID: '1', objCode: 'PAROPT', label: 'A', value: 'a' }, { ID: '2', objCode: 'PAROPT', label: 'B', value: 'B' }] } });
  const api = createInstanceApi(async () => res(200, body));
  assert.deepEqual(await api.fetchOptions(O, V, 'P1'), [{ label: 'A', value: 'a' }, { label: 'B', value: 'B' }]);
});

test('fetchOptions returns an empty list when the field has no options', async () => {
  const api = createInstanceApi(async () => res(200, '{"data":{}}'));
  assert.deepEqual(await api.fetchOptions(O, V, 'P1'), []);
});

test('fetchOptions rejects with AuthError on 401', async () => {
  const api = createInstanceApi(async () => res(401));
  await assert.rejects(api.fetchOptions(O, V, 'P1'), AuthError);
});

test('a response body over maxBodyChars is rejected with ApiError', async () => {
  const body = JSON.stringify({ data: [{ name: 'F1' }] });
  const small = createInstanceApi(async () => res(200, body), { maxBodyChars: body.length });
  assert.deepEqual(await small.fetchFormsPage(O, V, 0), [{ name: 'F1' }]);
  const tight = createInstanceApi(async () => res(200, body), { maxBodyChars: body.length - 1 });
  await assert.rejects(tight.fetchFormsPage(O, V, 0), (e) => e instanceof ApiError && /too large/i.test(e.message));
  await assert.rejects(tight.fetchOptions(O, V, 'P1'), (e) => e instanceof ApiError && /too large/i.test(e.message));
});
