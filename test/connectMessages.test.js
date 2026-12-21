import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateConnectMessage } from '../extension/background/connect.js';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const own = { id: ID, url: `chrome-extension://${ID}/connect/connect.html?x=1` };
const good = { type: 'inst-probe', origin: 'https://a.b.workfront.com', version: 'v23.0' };

test('accepts a good message from an own extension page', () => {
  assert.equal(validateConnectMessage(good, own, ID), true);
});

test('rejects a sender from another extension or a web page', () => {
  assert.equal(validateConnectMessage(good, { id: 'other', url: `chrome-extension://other/x.html` }, ID), false);
  assert.equal(validateConnectMessage(good, { id: ID, url: 'https://evil.com/' }, ID), false);
  assert.equal(validateConnectMessage(good, { id: ID }, ID), false);
  assert.equal(validateConnectMessage(good, undefined, ID), false);
});

test('accepts an own extension page that runs in a tab (the connect window)', () => {
  assert.equal(validateConnectMessage(good, { ...own, tab: { id: 1 } }, ID), true);
});

test('rejects a bad origin', () => {
  for (const origin of ['https://a.b.workfront.com.evil.com', 'http://a.b.workfront.com', 'https://a.workfront.com', 'https://a.b.workfront.com/', undefined]) {
    assert.equal(validateConnectMessage({ ...good, origin }, own, ID), false, String(origin));
  }
});

test('rejects a bad version', () => {
  for (const version of ['23.0', '/v23.0', 'v23', 'v23.0; x', undefined]) {
    assert.equal(validateConnectMessage({ ...good, version }, own, ID), false, String(version));
  }
});

test('rejects an unknown type', () => {
  assert.equal(validateConnectMessage({ ...good, type: 'spike-check' }, own, ID), false);
  assert.equal(validateConnectMessage({ ...good, type: 'inst-nope' }, own, ID), false);
  assert.equal(validateConnectMessage(null, own, ID), false);
});

test('inst-login needs finite screen sizes', () => {
  const m = { ...good, type: 'inst-login', screenW: 1920, screenH: 1080 };
  assert.equal(validateConnectMessage(m, own, ID), true);
  assert.equal(validateConnectMessage({ ...m, screenH: 'x' }, own, ID), false);
  assert.equal(validateConnectMessage({ ...m, screenW: NaN }, own, ID), false);
});

test('inst-pull needs an instanceId that matches the origin', () => {
  const m = { ...good, type: 'inst-pull', instanceId: 'a.b' };
  assert.equal(validateConnectMessage(m, own, ID), true);
  assert.equal(validateConnectMessage({ ...m, instanceId: 'x.y' }, own, ID), false);
  assert.equal(validateConnectMessage({ ...m, instanceId: undefined }, own, ID), false);
});

test('inst-options needs a safe param id', () => {
  const m = { ...good, type: 'inst-options', instanceId: 'a.b', paramId: 'abc123' };
  assert.equal(validateConnectMessage(m, own, ID), true);
  assert.equal(validateConnectMessage({ ...m, paramId: '../x' }, own, ID), false);
  assert.equal(validateConnectMessage({ ...m, paramId: '' }, own, ID), false);
});

test('inst-connect-open with pull needs an instanceId equal to the origin host', () => {
  const open = { ...good, type: 'inst-connect-open' };
  assert.equal(validateConnectMessage({ ...open, pull: true, instanceId: 'a.b' }, own, ID), true);
  assert.equal(validateConnectMessage({ ...open, pull: true, instanceId: 'x.y' }, own, ID), false);
  assert.equal(validateConnectMessage({ ...open, pull: true }, own, ID), false);
  assert.equal(validateConnectMessage(open, own, ID), true);
});

test('inst-connected needs an instanceId equal to the origin host', () => {
  const done = { ...good, type: 'inst-connected' };
  assert.equal(validateConnectMessage({ ...done, instanceId: 'a.b' }, own, ID), true);
  assert.equal(validateConnectMessage({ ...done, instanceId: 'x.y' }, own, ID), false);
  assert.equal(validateConnectMessage(done, own, ID), false);
});
