import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeForms } from '../extension/lib/normalizeFields.js';

const param = (over = {}) => ({
  ID: 'P1', name: 'Alpha', label: 'Alpha label', displayType: 'TEXT', dataType: 'TEXT', isActive: true,
  lastUpdateDate: '2026-10-05T14:18:20:908+0200', fieldDefinition: { x: 1 }, ...over,
});
const cp = (p, customExpression = null) => ({ customExpression, parameter: p });
const form = (name, objTypes, categoryParameters, ID) => ({ ID, name, catObjCode: objTypes[0], objTypes, categoryParameters });

test('one field on two forms becomes one field with two forms and three object entries', () => {
  const { fields, byObject } = normalizeForms([
    form('F1', ['PROJ'], [cp(param(), 'e1')]),
    form('F2', ['TASK', 'OPTASK'], [cp(param(), 'e2')]),
  ]);
  assert.deepEqual(Object.keys(fields), ['P1']);
  assert.deepEqual(fields.P1.forms, [{ id: null, name: 'F1', expression: 'e1' }, { id: null, name: 'F2', expression: 'e2' }]);
  assert.deepEqual(byObject, { PROJ: ['P1'], TASK: ['P1'], OPTASK: ['P1'] });
});

test('field maps the parameter attributes', () => {
  const { fields } = normalizeForms([form('F1', ['PROJ'], [cp(param())])]);
  assert.deepEqual(fields.P1, {
    id: 'P1', name: 'Alpha', label: 'Alpha label', displayType: 'TEXT', dataType: 'TEXT',
    definition: { x: 1 }, lastUpdate: '2026-10-05T14:18:20:908+0200', isActive: true,
    forms: [{ id: null, name: 'F1', expression: null }],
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

test('an ID that is not alphanumeric is skipped', () => {
  for (const ID of ['__proto__', 'a b', '', 'x'.repeat(65), 5, null]) {
    assert.deepEqual(normalizeForms([form('F1', ['PROJ'], [cp(param({ ID }))])]), { fields: {}, byObject: {} }, String(ID));
  }
});

test('IDs named like Object.prototype members are ordinary fields', () => {
  const { fields, byObject } = normalizeForms([form('F1', ['PROJ'], [
    cp(param({ ID: 'constructor', name: 'a' })), cp(param({ ID: 'toString', name: 'b' })),
  ])]);
  assert.ok(Object.hasOwn(fields, 'constructor'));
  assert.ok(Object.hasOwn(fields, 'toString'));
  assert.equal(fields.constructor.forms.length, 1);
  assert.deepEqual(byObject.PROJ, ['constructor', 'toString']);
});

test('object types named like prototype members become own keys; bad types are skipped', () => {
  const { byObject } = normalizeForms([
    form('F1', ['__proto__', 'constructor'], [cp(param())]),
    form('F2', ['bad name', 5, null], [cp(param({ ID: 'P2' }))]),
  ]);
  assert.ok(Object.hasOwn(byObject, '__proto__'));
  assert.ok(Object.hasOwn(byObject, 'constructor'));
  assert.deepEqual(Object.keys(byObject).sort(), ['__proto__', 'constructor']);
  assert.equal(Object.getPrototypeOf(byObject), Object.prototype);
});

test('a field without a string name is skipped', () => {
  for (const name of [undefined, null, 5, {}]) {
    assert.deepEqual(normalizeForms([form('F1', ['PROJ'], [cp(param({ name }))])]), { fields: {}, byObject: {} }, String(name));
  }
});

test('the form ID is kept on the field form entry', () => {
  const { fields } = normalizeForms([form('F1', ['PROJ'], [cp(param(), 'e1')], 'abc123')]);
  assert.deepEqual(fields.P1.forms, [{ id: 'abc123', name: 'F1', expression: 'e1' }]);
});

test('two forms with the same name but different IDs stay two entries', () => {
  const { fields } = normalizeForms([
    form('Same', ['PROJ'], [cp(param(), 'e1')], 'id1'),
    form('Same', ['TASK'], [cp(param(), 'e2')], 'id2'),
  ]);
  assert.deepEqual(fields.P1.forms.map((f) => f.id), ['id1', 'id2']);
});

test('the same form ID twice is one entry', () => {
  const { fields } = normalizeForms([
    form('F1', ['PROJ'], [cp(param())], 'id1'),
    form('F1', ['TASK'], [cp(param())], 'id1'),
  ]);
  assert.equal(fields.P1.forms.length, 1);
});

test('a form ID that is not alphanumeric becomes null', () => {
  for (const ID of ['../x', 'a b', '', 5, undefined]) {
    const { fields } = normalizeForms([form('F1', ['PROJ'], [cp(param())], ID)]);
    assert.equal(fields.P1.forms[0].id, null, String(ID));
  }
});
