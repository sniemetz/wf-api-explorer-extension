// Fields tab filter: all > standard > custom > all. Standard = non-custom only.
export const FIELD_FILTERS = ['all', 'standard', 'custom'];

export function nextFieldFilter(mode) {
  const i = Math.max(0, FIELD_FILTERS.indexOf(mode)); // unknown counts as all
  return FIELD_FILTERS[(i + 1) % FIELD_FILTERS.length];
}

// Reads the stored view. Version 2.0.1 stored a boolean `customOnly`.
export function readFieldFilter(view) {
  if (FIELD_FILTERS.includes(view?.fieldFilter)) return view.fieldFilter;
  return view?.customOnly === true ? 'custom' : 'all';
}

export function applyFieldFilter(entries, mode) {
  if (mode === 'custom') return entries.filter(([, a]) => a?.custom);
  if (mode === 'standard') return entries.filter(([, a]) => !a?.custom);
  return entries;
}
