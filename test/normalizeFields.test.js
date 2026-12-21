import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeForms } from '../extension/lib/normalizeFields.js';

const param = (over = {}) => ({
  ID: 'P1', name: 'Alpha', label: 'Alpha label', displayType: 'TEXT', dataType: 'TEXT', isActive: true,
  lastUpdateDate: '2026-10-05T14:18:20:908+0200', fieldDefinition: { x: 1 }, ...over,
});
const cp = (p, customExpression = null) => ({ customExpression, parameter: p });
const form = (name, objTypes, categoryParameters) => ({ name, catObjCode: objTypes[0], objTypes, categoryParameters });

test('one field on two forms becomes one field with two forms and three object entries', () => {
  const { fields, byObject } = normalizeForms([
    form('F1', ['PROJ'], [cp(param(), 'e1')]),
    form('F2', ['TASK', 'OPTASK'], [cp(param(), 'e2')]),
  ]);
  assert.deepEqual(Object.keys(fields), ['P1']);
  assert.deepEqual(fields.P1.forms, [{ name: 'F1', expression: 'e1' }, { name: 'F2', expression: 'e2' }]);
  assert.deepEqual(byObject, { PROJ: ['P1'], TASK: ['P1'], OPTASK: ['P1'] });
});

test('field maps the parameter attributes', () => {
  const { fields } = normalizeForms([form('F1', ['PROJ'], [cp(param())])]);
  assert.deepEqual(fields.P1, {
    id: 'P1', name: 'Alpha', label: 'Alpha label', displayType: 'TEXT', dataType: 'TEXT',
    definition: { x: 1 }, lastUpdate: '2026-10-05T14:18:20:908+0200', isActive: true,
    forms: [{ name: 'F1', expression: null }],
  });
});

test('same field twice on one form lists the form and the ID once', () => {
  const { fields, byObject } = normalizeForms([form('F1', ['PROJ'], [cp(param()), cp(param())])]);
  assert.equal(fields.P1.forms.length, 1);
  assert.deepEqual(byObject.PROJ, ['P1']);
});

test('null label stays null', () => {
  const { fields } = normalizeForms([form('F1', ['PROJ'], [cp(param({ label: null }))])]);
  assert.equal(fields.P1.label, null);
});

test('form without categoryParameters or without objTypes yields no entries and does not throw', () => {
  const r = normalizeForms([
    { name: 'A', objTypes: ['PROJ'] },
    form('B', [], [cp(param())]),
    { name: 'C' },
  ]);
  assert.deepEqual(r, { fields: {}, byObject: {} });
});

test('inactive fields are dropped', () => {
  const r = normalizeForms([form('F1', ['PROJ'], [cp(param({ isActive: false }))])]);
  assert.deepEqual(r, { fields: {}, byObject: {} });
});

test('IDs per object are sorted by field name, case-insensitive', () => {
  const { byObject } = normalizeForms([form('F1', ['PROJ'], [
    cp(param({ ID: 'P1', name: 'beta' })), cp(param({ ID: 'P2', name: 'Alpha' })), cp(param({ ID: 'P3', name: 'gamma' })),
  ])]);
  assert.deepEqual(byObject.PROJ, ['P2', 'P1', 'P3']);
});

test('empty input gives empty result', () => {
  assert.deepEqual(normalizeForms([]), { fields: {}, byObject: {} });
});
