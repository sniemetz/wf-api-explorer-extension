// Sort key: the plain field name (no DE: prefix), so custom fields sit among the built-in ones.
const keyOf = ([name, attrs]) => String(attrs?.sortKey ?? name).toLowerCase();
const byName = (a, b) => {
  const x = keyOf(a);
  const y = keyOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

// API name of a custom field as used in API calls: DE:name.
const apiName = (name) => (name.startsWith('DE:') ? name : `DE:${name}`);

// Built-in [name, attrs] entries plus the custom fields of one object, one list sorted by name.
// The sort is stable: on equal keys the built-in entry comes first.
export function mergeFields(builtIn, record, objCode) {
  // Own-property reads only: objCode and IDs are remote strings (`constructor`, `__proto__`).
  const ids = record?.byObject && Object.hasOwn(record.byObject, objCode) ? record.byObject[objCode] : [];
  const custom = ids
    .filter((id) => Object.hasOwn(record.fields, id))
    .map((id) => record.fields[id])
    .map((f) => [apiName(f.name), { label: f.label ?? f.name, custom: true, paramId: f.id, sortKey: f.name }]);
  return [...builtIn, ...custom].sort(byName);
}
