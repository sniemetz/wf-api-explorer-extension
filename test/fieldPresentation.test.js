import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayTypeName, parseWfDate, DISPLAY_TYPES } from '../extension/lib/fieldPresentation.js';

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
