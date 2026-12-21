const byName = ([a], [b]) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

// Built-in [name, attrs] entries plus the custom fields of one object, one list sorted by name.
// The sort is stable: on a name clash the built-in entry comes first.
export function mergeFields(builtIn, record, objCode) {
  // Own-property reads only: objCode and IDs are remote strings (`constructor`, `__proto__`).
  const ids = record?.byObject && Object.hasOwn(record.byObject, objCode) ? record.byObject[objCode] : [];
  const custom = ids
    .filter((id) => Object.hasOwn(record.fields, id))
    .map((id) => record.fields[id])
    .map((f) => [f.name, { label: f.label ?? f.name, custom: true, paramId: f.id }]);
  return [...builtIn, ...custom].sort(byName);
}
