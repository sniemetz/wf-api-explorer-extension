import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAFE_CUSTOM_NAME, SAFE_NAME } from '../extension/popup/render.js';

test('SAFE_CUSTOM_NAME accepts a name verbatim: letters, digits, spaces, punctuation, brackets, umlauts', () => {
  for (const n of ['DE:Cost center', 'DE:Größe', 'DE:My_Field-1.2', 'DE:Приоритет', 'DE:Cost (EUR)', 'DE:A/B [x] & "y"']) assert.ok(SAFE_CUSTOM_NAME.test(n), n);
});

test('SAFE_CUSTOM_NAME refuses control and format characters and bad lengths', () => {
  for (const n of ['a\nb', 'a\rb', 'a\tb', 'a\u001bb', 'a\u202eb', '', 'x'.repeat(201)]) {
    assert.equal(SAFE_CUSTOM_NAME.test(n), false, JSON.stringify(n));
  }
});

test('SAFE_NAME (built-in API names) is unchanged', () => {
  assert.ok(SAFE_NAME.test('actualCost'));
  assert.equal(SAFE_NAME.test('a b'), false);
});
