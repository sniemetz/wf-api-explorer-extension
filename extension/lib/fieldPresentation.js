// Friendly names for custom field display types (spec sec 8). One table: a change is one edit.
export const DISPLAY_TYPES = {
  TEXT: 'Text',
  TXTA: 'Text area',
  SLCT: 'Dropdown',
  MULT: 'Multi-select',
  RDIO: 'Radio',
  CHCK: 'Checkbox',
  CALC: 'Calculated',
  TYAH: 'Typeahead',
  DTXT: 'Descriptive text',
  RICH: 'Rich text',
  EXTRNL: 'External lookup',
  MULTEXTRNL: 'External lookup (multiple)',
  INTRNL: 'Internal lookup',
  MULTINTRNL: 'Internal lookup (multiple)',
  WFNATIVE: 'Workfront native field',
  WFPLANNING: 'Workfront planning',
  IMAGE: 'Image',
  UIEXTNSION: 'UI extension',
};

export function displayTypeName(code) {
  if (code == null) return '-';
  return Object.hasOwn(DISPLAY_TYPES, code) ? DISPLAY_TYPES[code] : String(code);
}

// Workfront format: 2026-10-05T14:18:20:908+0200 (colon before the milliseconds).
const WF_DATE = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}):(\d{3})([+-])(\d{2})(\d{2})$/;

export function parseWfDate(s) {
  const m = typeof s === 'string' ? WF_DATE.exec(s) : null;
  if (!m) return null;
  const d = new Date(`${m[1]}.${m[2]}${m[3]}${m[4]}:${m[5]}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const asText = (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));

// What the detail view of one stored custom field shows. The field definition keys are listed as
// they come (non-empty only): their names are not fixed by the spec, so nothing is guessed here.
export function describeCustomField(field) {
  const type = displayTypeName(field.displayType);
  const forms = field.forms ?? [];
  return {
    id: field.id,
    typeText: field.dataType ? `${type} (${field.dataType})` : type,
    forms: forms.map((f) => ({ id: f.id ?? null, name: f.name })),
    expressions: forms.filter((f) => f.expression).map((f) => ({ form: f.name, expression: f.expression })),
    definition: Object.entries(field.definition ?? {}).filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [k, asText(v)]),
    lastModified: parseWfDate(field.lastUpdate),
  };
}
