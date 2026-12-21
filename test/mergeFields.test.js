import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeFields } from '../extension/lib/mergeFields.js';
import { filterItems } from '../extension/lib/filter.js';

const builtIn = () => [['name', { label: 'Name' }], ['ID', { label: 'ID' }], ['actualCost', { label: 'Actual Cost' }]];
const record = (fields, byObject) => ({ fields, byObject, fetchedAt: 1, version: 'v23.0', hash: 'h' });
const F = (id, name, label) => ({ id, name, label });

test('built-in and custom entries are merged and sorted by name, case-insensitive', () => {
  const r = record({ P1: F('P1', 'DE:Zeta', 'Zeta'), P2: F('P2', 'budget', 'Budget') }, { PROJ: ['P1', 'P2'] });
  const out = mergeFields(builtIn(), r, 'PROJ');
  assert.deepEqual(out.map(([n]) => n), ['actualCost', 'DE:budget', 'DE:Zeta', 'ID', 'name']);
});

test('custom entry carries label, custom flag and paramId', () => {
  const r = record({ P1: F('P1', 'budget', 'Budget') }, { PROJ: ['P1'] });
  const entry = mergeFields([], r, 'PROJ')[0];
  assert.deepEqual(entry, ['DE:budget', { label: 'Budget', custom: true, paramId: 'P1', sortKey: 'budget' }]);
});

test('null label falls back to the name', () => {
  const r = record({ P1: F('P1', 'DE:note', null) }, { PROJ: ['P1'] });
  assert.equal(mergeFields([], r, 'PROJ')[0][1].label, 'DE:note');
});

test('a custom field named like a built-in one shows as DE:name next to it, flagged', () => {
  const r = record({ P1: F('P1', 'name', 'My name') }, { PROJ: ['P1'] });
  const out = mergeFields(builtIn(), r, 'PROJ');
  assert.deepEqual(out.map(([n]) => n), ['actualCost', 'ID', 'name', 'DE:name']);
  assert.equal(out[2][1].custom, undefined);
  assert.equal(out[3][1].custom, true);
});

test('a name that already starts with DE: is not prefixed twice', () => {
  const r = record({ P1: F('P1', 'DE:Zeta', 'Zeta') }, { PROJ: ['P1'] });
  assert.equal(mergeFields([], r, 'PROJ')[0][0], 'DE:Zeta');
});

test('sorting uses the name without the DE: prefix, so custom fields sit among built-in ones', () => {
  const r = record({ P1: F('P1', 'budget', 'Budget'), P2: F('P2', 'zzz', 'Z') }, { PROJ: ['P1', 'P2'] });
  const out = mergeFields([['actualCost', {}], ['cost', {}], ['name', {}]], r, 'PROJ');
  assert.deepEqual(out.map(([n]) => n), ['actualCost', 'DE:budget', 'cost', 'name', 'DE:zzz']);
});

test('on equal sort keys the built-in entry comes first', () => {
  const r = record({ P1: F('P1', 'cost', 'Cost') }, { PROJ: ['P1'] });
  assert.deepEqual(mergeFields([['cost', {}]], r, 'PROJ').map(([n]) => n), ['cost', 'DE:cost']);
});

test('record null returns the built-in entries sorted', () => {
  assert.deepEqual(mergeFields(builtIn(), null, 'PROJ').map(([n]) => n), ['actualCost', 'ID', 'name']);
});

test('an object code absent from byObject returns built-in only, sorted', () => {
  const r = record({ P1: F('P1', 'budget', 'Budget') }, { PROJ: ['P1'] });
  assert.deepEqual(mergeFields(builtIn(), r, 'TASK').map(([n]) => n), ['actualCost', 'ID', 'name']);
});

test('an ID in byObject without a field record is skipped', () => {
  const r = record({}, { PROJ: ['P9'] });
  assert.deepEqual(mergeFields(builtIn(), r, 'PROJ').length, 3);
});

test('the input array is not changed', () => {
  const input = builtIn();
  mergeFields(input, null, 'PROJ');
  assert.deepEqual(input.map(([n]) => n), ['name', 'ID', 'actualCost']);
});

test('filterItems finds a custom field by label and by name', () => {
  const r = record({ P1: F('P1', 'DE:wfCode', 'Release Gate') }, { PROJ: ['P1'] });
  const merged = mergeFields(builtIn(), r, 'PROJ');
  assert.deepEqual(filterItems(merged, 'release').map(([n]) => n), ['DE:wfCode']);
  assert.deepEqual(filterItems(merged, 'wfcode').map(([n]) => n), ['DE:wfCode']);
});

test('an object code named like a prototype member returns built-in only', () => {
  const r = record({ P1: F('P1', 'budget', 'Budget') }, { PROJ: ['P1'] });
  assert.equal(mergeFields(builtIn(), r, '__proto__').length, 3);
  assert.equal(mergeFields(builtIn(), r, 'constructor').length, 3);
});

test('an ID in byObject that is only a prototype member of fields is skipped', () => {
  const r = record({}, { PROJ: ['constructor', 'toString'] });
  assert.equal(mergeFields(builtIn(), r, 'PROJ').length, 3);
});
