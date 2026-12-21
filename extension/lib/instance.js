export const ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workfront\.com$/;
export const VERSION_RE = /^v\d+\.\d+$/;
// Workfront IDs are alphanumeric. Remote data must not name a key like `constructor` unchecked: callers read with Object.hasOwn.
export const PARAM_ID_RE = /^[A-Za-z0-9]{1,64}$/;
export const OBJ_TYPE_RE = /^[A-Za-z0-9_]{1,32}$/;

const norm = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');

export function makeInstance(domain, env) {
  const d = norm(domain);
  const e = norm(env);
  const origin = `https://${d}.${e}.workfront.com`;
  if (!ORIGIN_RE.test(origin) || d.includes('.') || e.includes('.')) return null;
  return { id: `${d}.${e}`, domain: d, env: e, origin };
}

export function probeUrl(origin, version) {
  if (!ORIGIN_RE.test(origin)) throw new Error('invalid origin');
  if (!VERSION_RE.test(version)) throw new Error('invalid version');
  return `${origin}/attask/api/${version}/param/count?isActive=true`;
}

// The extension keeps API versions as '/v23.0'; instance requests use 'v23.0'. Anything else (for example '-unsupported') gives null.
export function toApiVersion(value) {
  return typeof value === 'string' && value.startsWith('/') && VERSION_RE.test(value.slice(1)) ? value.slice(1) : null;
}

// Link to a form (category) in the Workfront form builder. Null when the origin or the ID is not well formed.
export function formBuilderUrl(origin, id) {
  return ORIGIN_RE.test(origin ?? '') && PARAM_ID_RE.test(id ?? '') ? `${origin}/form-builder/${id}` : null;
}
