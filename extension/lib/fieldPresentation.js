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
