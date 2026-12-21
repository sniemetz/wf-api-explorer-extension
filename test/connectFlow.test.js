import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact, decideNav, afterProbe, probeStatus, MAX_PROBES } from '../extension/lib/connectFlow.js';

const ORIGIN = 'https://acme.sb02.workfront.com';
const ADOBE = 'https://experience.adobe.com/#/@123@AdobeOrg/so:acme-Sandbox2/workfront/home/workspaces';
const st = (over = {}) => ({ origin: ORIGIN, probes: 0, lastProbeUrl: null, ...over });

test('Adobe URL without a hash does not probe', () => {
  assert.deepEqual(decideNav(st(), 'https://experience.adobe.com/'), { probe: false });
});

test('Adobe URL with a hash probes and returns the redacted key', () => {
  const r = decideNav(st(), ADOBE);
  assert.equal(r.probe, true);
  assert.equal(r.key, redact(ADOBE));
});

test('instance /login does not probe, another instance path does', () => {
  assert.equal(decideNav(st(), `${ORIGIN}/login`).probe, false);
  assert.equal(decideNav(st(), `${ORIGIN}/login?x=1`).probe, false);
  assert.equal(decideNav(st(), `${ORIGIN}/home`).probe, true);
});

test('other hosts do not probe', () => {
  assert.equal(decideNav(st(), 'https://auth.services.adobe.com/en_US/index.html').probe, false);
  assert.equal(decideNav(st(), 'https://acme.sb01.workfront.com/home').probe, false);
});

test('the same URL twice probes once', () => {
  const first = decideNav(st(), ADOBE);
  assert.equal(decideNav(st({ lastProbeUrl: first.key }), ADOBE).probe, false);
});

test('after MAX_PROBES probes nothing probes', () => {
  assert.equal(MAX_PROBES, 8);
  assert.equal(decideNav(st({ probes: 7 }), `${ORIGIN}/home`).probe, true);
  assert.equal(decideNav(st({ probes: 8 }), `${ORIGIN}/home`).probe, false);
});

test('an unparsable URL does not probe and does not throw', () => {
  assert.deepEqual(decideNav(st(), 'not a url'), { probe: false });
});

test('redact drops query values', () => {
  assert.equal(redact(`${ORIGIN}/login?token=SECRET&state=ABC`), `${ORIGIN}/login ?[token,state]`);
});

test('redact hides a hash on a non-Adobe origin', () => {
  const out = redact(`${ORIGIN}/cb#access_token=SECRET`);
  assert.ok(!out.includes('SECRET'));
  assert.equal(out, `${ORIGIN}/cb #[hash]`);
});

test('redact keeps the path-style Adobe hash and only the keys of a param-style one', () => {
  assert.ok(redact(ADOBE).includes('#[/@123@AdobeOrg/so:acme-Sandbox2/workfront/home/workspaces]'));
  const out = redact('https://experience.adobe.com/#access_token=SECRET&state=X');
  assert.ok(!out.includes('SECRET'));
  assert.ok(out.includes('#[keys:access_token,state]'));
});

test('redact answers for garbage', () => {
  assert.equal(redact('nope'), '(unparsable url)');
});

test('afterProbe: 200 is authed, everything else waits', () => {
  assert.equal(afterProbe(200, true), 'authed');
  assert.equal(afterProbe(200, false), 'authed');
  assert.equal(afterProbe(401, true), 'wait');
  assert.equal(afterProbe(0, false), 'wait');
});

test('probeStatus treats a 200 without a JSON count as not authenticated', () => {
  assert.equal(probeStatus({ status: 200, count: 7 }), 200);
  assert.equal(probeStatus({ status: 200, count: 0 }), 200);
  assert.equal(probeStatus({ status: 200, count: null }), 0);
  assert.equal(probeStatus({ status: 401, count: null }), 401);
});
