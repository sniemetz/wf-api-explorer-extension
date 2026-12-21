import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAFE_CUSTOM_NAME, SAFE_NAME } from '../extension/popup/render.js';

test('SAFE_CUSTOM_NAME accepts letters, digits, spaces and _ : . -', () => {
  for (const n of ['DE:Cost center', 'DE:Größe', 'DE:My_Field-1.2', 'DE:Приоритет']) assert.ok(SAFE_CUSTOM_NAME.test(n), n);
});

test('SAFE_CUSTOM_NAME refuses shell metacharacters, quotes, control characters and a leading dash', () => {
  for (const n of ['a;b', 'a|b', 'a&b', '$x', '`x`', 'a(b)', 'a<b', 'a>b', '"x"', "a'b", 'a\\b', 'a\nb', 'a\tb', '-rf', ' -rf', ' x', 'x ', '', 'x'.repeat(201)]) {
    assert.equal(SAFE_CUSTOM_NAME.test(n), false, JSON.stringify(n));
  }
});

test('SAFE_NAME (built-in API names) is unchanged', () => {
  assert.ok(SAFE_NAME.test('actualCost'));
  assert.equal(SAFE_NAME.test('a b'), false);
});
