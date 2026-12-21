// Category pages -> one record per field (by parameter ID) plus object code -> field IDs.
// A form with no objTypes contributes nothing: its fields have no object to show under.
export function normalizeForms(forms) {
  const fields = {};
  const objects = {};
  for (const form of forms) {
    const types = Array.isArray(form?.objTypes) ? form.objTypes : [];
    if (!types.length) continue;
    for (const cp of form.categoryParameters ?? []) {
      const p = cp?.parameter;
      if (!p?.ID || p.isActive === false) continue;
      const f = fields[p.ID] ??= {
        id: p.ID, name: p.name, label: p.label ?? null, displayType: p.displayType ?? null,
        dataType: p.dataType ?? null, definition: p.fieldDefinition ?? null,
        lastUpdate: p.lastUpdateDate ?? null, isActive: p.isActive ?? true, forms: [],
      };
      if (!f.forms.some((x) => x.name === form.name)) f.forms.push({ name: form.name, expression: cp.customExpression ?? null });
      for (const t of types) (objects[t] ??= new Set()).add(p.ID);
    }
  }
  const key = (id) => String(fields[id].name).toLowerCase();
  const byObject = Object.fromEntries(
    Object.entries(objects).map(([t, ids]) => [t, [...ids].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))]),
  );
  return { fields, byObject };
}
