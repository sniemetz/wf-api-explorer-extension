import { PARAM_ID_RE, OBJ_TYPE_RE } from './instance.js';

// Category pages -> one record per field (by parameter ID) plus object code -> field IDs.
// A form with no usable objTypes contributes nothing: its fields have no object to show under.
// IDs and object types come from remote JSON: both must match a strict pattern, and own-property
// checks keep names like `constructor` from reaching Object.prototype.
export function normalizeForms(forms) {
  const fields = {};
  const objects = new Map();
  for (const form of forms) {
    const types = (Array.isArray(form?.objTypes) ? form.objTypes : []).filter((t) => typeof t === 'string' && OBJ_TYPE_RE.test(t));
    if (!types.length) continue;
    const formId = typeof form.ID === 'string' && PARAM_ID_RE.test(form.ID) ? form.ID : null;
    for (const cp of form.categoryParameters ?? []) {
      const p = cp?.parameter;
      if (typeof p?.ID !== 'string' || !PARAM_ID_RE.test(p.ID) || typeof p.name !== 'string' || p.isActive === false) continue;
      if (!Object.hasOwn(fields, p.ID)) {
        fields[p.ID] = {
          id: p.ID, name: p.name, label: p.label ?? null, displayType: p.displayType ?? null,
          dataType: p.dataType ?? null, definition: p.fieldDefinition ?? null,
          lastUpdate: p.lastUpdateDate ?? null, isActive: p.isActive ?? true, forms: [],
        };
      }
      const f = fields[p.ID];
      // A form is told apart by its ID; without one, by its name.
      if (!f.forms.some((x) => (formId ? x.id === formId : x.id === null && x.name === form.name))) {
        f.forms.push({ id: formId, name: form.name, expression: cp.customExpression ?? null });
      }
      for (const t of types) {
        if (!objects.has(t)) objects.set(t, new Set());
        objects.get(t).add(p.ID);
      }
    }
  }
  const key = (id) => fields[id].name.toLowerCase();
  const byObject = Object.fromEntries(
    [...objects].map(([t, ids]) => [t, [...ids].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))]),
  );
  return { fields, byObject };
}
