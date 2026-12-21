import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayTypeName, parseWfDate, describeCustomField, DISPLAY_TYPES } from '../extension/lib/fieldPresentation.js';

test('displayTypeName maps known codes', () => {
  assert.equal(displayTypeName('SLCT'), 'Dropdown');
  assert.equal(displayTypeName('MULTEXTRNL'), 'External lookup (multiple)');
  assert.equal(displayTypeName('UIEXTNSION'), 'UI extension');
});

test('displayTypeName shows an unknown code as the code', () => {
  assert.equal(displayTypeName('ZZZZ'), 'ZZZZ');
});

test('displayTypeName shows - for null and undefined', () => {
  assert.equal(displayTypeName(null), '-');
  assert.equal(displayTypeName(undefined), '-');
});

test('DISPLAY_TYPES holds every code of spec sec 8', () => {
  const codes = ['TEXT', 'TXTA', 'SLCT', 'MULT', 'RDIO', 'CHCK', 'CALC', 'TYAH', 'DTXT', 'RICH',
    'EXTRNL', 'MULTEXTRNL', 'INTRNL', 'MULTINTRNL', 'WFNATIVE', 'WFPLANNING', 'IMAGE', 'UIEXTNSION'];
  assert.deepEqual(Object.keys(DISPLAY_TYPES).sort(), codes.sort());
});

test('parseWfDate reads the colon-before-milliseconds format', () => {
  assert.equal(parseWfDate('2026-10-05T14:18:20:908+0200').toISOString(), '2026-10-05T12:18:20.908Z');
});

test('parseWfDate returns null for garbage, null and undefined', () => {
  assert.equal(parseWfDate('garbage'), null);
  assert.equal(parseWfDate(null), null);
  assert.equal(parseWfDate(undefined), null);
});

const field = (over = {}) => ({
  id: 'P1', name: 'DE:x', label: 'X', displayType: 'SLCT', dataType: 'TEXT',
  definition: { url: 'https://x', jsonPath: '$.a', empty: null, blank: '', obj: { a: 1 } },
  lastUpdate: '2026-10-05T14:18:20:908+0200',
  forms: [{ id: 'f1id', name: 'F1', expression: 'a+b' }, { id: null, name: 'F2', expression: null }],
  ...over,
});

test('describeCustomField gives type text, forms, expressions, definition, date and id', () => {
  const d = describeCustomField(field());
  assert.equal(d.typeText, 'Dropdown (TEXT)');
  assert.deepEqual(d.forms, [{ id: 'f1id', name: 'F1' }, { id: null, name: 'F2' }]);
  assert.deepEqual(d.expressions, [{ form: 'F1', expression: 'a+b' }]);
  assert.deepEqual(d.definition, [['url', 'https://x'], ['jsonPath', '$.a'], ['obj', '{"a":1}']]);
  assert.equal(d.lastModified.toISOString(), '2026-10-05T12:18:20.908Z');
  assert.equal(d.id, 'P1');
});

test('describeCustomField: null display type shows -', () => {
  assert.equal(describeCustomField(field({ displayType: null })).typeText, '- (TEXT)');
});

test('describeCustomField: unknown display type shows the code', () => {
  assert.equal(describeCustomField(field({ displayType: 'ZZZZ' })).typeText, 'ZZZZ (TEXT)');
});

test('describeCustomField: no data type leaves the name alone', () => {
  assert.equal(describeCustomField(field({ dataType: null })).typeText, 'Dropdown');
});

test('describeCustomField: missing definition, bad date and no forms do not throw', () => {
  const d = describeCustomField(field({ definition: null, lastUpdate: 'garbage', forms: [] }));
  assert.deepEqual(d.definition, []);
  assert.equal(d.lastModified, null);
  assert.deepEqual(d.forms, []);
});
