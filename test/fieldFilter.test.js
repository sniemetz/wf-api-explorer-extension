import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FIELD_FILTERS, nextFieldFilter, readFieldFilter, applyFieldFilter } from '../extension/lib/fieldFilter.js';

const ENTRIES = [
  ['name', { custom: false }],
  ['DE:Color', { custom: true }],
  ['ID', undefined],
];

test('cycle order is all, standard, custom, all', () => {
  assert.deepEqual(FIELD_FILTERS, ['all', 'standard', 'custom']);
  assert.equal(nextFieldFilter('all'), 'standard');
  assert.equal(nextFieldFilter('standard'), 'custom');
  assert.equal(nextFieldFilter('custom'), 'all');
});

test('an unknown value cycles from all', () => {
  assert.equal(nextFieldFilter('bogus'), 'standard');
});

test('stored view: fieldFilter wins when valid', () => {
  assert.equal(readFieldFilter({ fieldFilter: 'standard' }), 'standard');
});

test('stored view: legacy customOnly true maps to custom, false to all', () => {
  assert.equal(readFieldFilter({ customOnly: true }), 'custom');
  assert.equal(readFieldFilter({ customOnly: false }), 'all');
});

test('stored view: missing, null or invalid maps to all', () => {
  assert.equal(readFieldFilter(undefined), 'all');
  assert.equal(readFieldFilter(null), 'all');
  assert.equal(readFieldFilter({ fieldFilter: 'bogus' }), 'all');
});

test('all keeps every entry', () => {
  assert.equal(applyFieldFilter(ENTRIES, 'all').length, 3);
});

test('custom keeps custom entries only', () => {
  assert.deepEqual(applyFieldFilter(ENTRIES, 'custom').map(([k]) => k), ['DE:Color']);
});

test('standard keeps non-custom entries, including entries without attributes', () => {
  assert.deepEqual(applyFieldFilter(ENTRIES, 'standard').map(([k]) => k), ['name', 'ID']);
});
