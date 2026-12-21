import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeInstance, probeUrl, toApiVersion, formBuilderUrl, ORIGIN_RE, VERSION_RE } from '../extension/lib/instance.js';

test('makeInstance trims and lowercases', () => {
  assert.deepEqual(makeInstance(' Acme ', 'SB02'), {
    id: 'acme.sb02', domain: 'acme', env: 'sb02', origin: 'https://acme.sb02.workfront.com',
  });
});

test('makeInstance rejects a dot in the domain', () => {
  assert.equal(makeInstance('a.b', 'sb02'), null);
});

test('makeInstance rejects an empty env', () => {
  assert.equal(makeInstance('acme', ''), null);
});

test('makeInstance rejects a space in the domain', () => {
  assert.equal(makeInstance('ac me', 'sb'), null);
});

test('makeInstance rejects non-strings', () => {
  assert.equal(makeInstance(undefined, 'sb02'), null);
});

test('probeUrl builds the param/count URL', () => {
  assert.equal(
    probeUrl('https://a.b.workfront.com', 'v23.0'),
    'https://a.b.workfront.com/attask/api/v23.0/param/count?isActive=true',
  );
});

test('probeUrl throws on a foreign origin', () => {
  assert.throws(() => probeUrl('https://evil.com', 'v23.0'));
  assert.throws(() => probeUrl('https://a.b.workfront.com.evil.com', 'v23.0'));
});

test('probeUrl throws on a version without the v prefix', () => {
  assert.throws(() => probeUrl('https://a.b.workfront.com', '23.0'));
});

test('regexes match the spec', () => {
  assert.ok(ORIGIN_RE.test('https://a-1.sb02.workfront.com'));
  assert.ok(!ORIGIN_RE.test('http://a.b.workfront.com'));
  assert.ok(VERSION_RE.test('v22.0'));
});

test('toApiVersion drops the leading slash of the extension version value', () => {
  assert.equal(toApiVersion('/v23.0'), 'v23.0');
  assert.equal(toApiVersion('-unsupported'), null);
  assert.equal(toApiVersion('v23.0'), null);
  assert.equal(toApiVersion(undefined), null);
});

test('formBuilderUrl links to the form in Workfront', () => {
  assert.equal(formBuilderUrl('https://a.b.workfront.com', 'abc123'), 'https://a.b.workfront.com/form-builder/abc123');
});

test('formBuilderUrl gives null for a bad origin or ID', () => {
  assert.equal(formBuilderUrl('https://evil.com', 'abc123'), null);
  assert.equal(formBuilderUrl('https://a.b.workfront.com', '../x'), null);
  assert.equal(formBuilderUrl('https://a.b.workfront.com', null), null);
  assert.equal(formBuilderUrl(undefined, 'abc123'), null);
});
