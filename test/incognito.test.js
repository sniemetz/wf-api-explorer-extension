import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIncognitoWindow } from '../extension/lib/incognito.js';

test('a normal window is not incognito', () => assert.equal(isIncognitoWindow({ incognito: false }), false));
test('an incognito window is incognito', () => assert.equal(isIncognitoWindow({ incognito: true }), true));
test('unknown window state fails closed (treated as incognito)', () => {
  for (const w of [undefined, null, {}, { incognito: undefined }, { incognito: 'no' }]) assert.equal(isIncognitoWindow(w), true, String(w));
});
