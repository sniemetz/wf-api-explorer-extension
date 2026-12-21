import { ApiError } from './api.js';
import { ORIGIN_RE, VERSION_RE, probeUrl } from './instance.js';

export class AuthError extends ApiError {
  constructor(url) {
    super('HTTP 401', 401, url);
    this.name = 'AuthError';
  }
}

// Spec sec 7. `configurations` is always empty; options load lazily (see optionsUrl).
const CATEGORY_FIELDS = [
  'ID', 'name', 'catObjCode', 'objTypes',
  'categoryParameters:customExpression',
  'categoryParameters:parameter:name',
  'categoryParameters:parameter:ID',
  'categoryParameters:parameter:displayType',
  'categoryParameters:parameter:dataType',
  'categoryParameters:parameter:isActive',
  'categoryParameters:parameter:label',
  'categoryParameters:parameter:lastUpdateDate',
  'categoryParameters:parameter:fieldDefinition:*',
].join(',');

function base(origin, version) {
  if (!ORIGIN_RE.test(origin)) throw new Error('invalid origin');
  if (!VERSION_RE.test(version)) throw new Error('invalid version');
  return `${origin}/attask/api/${version}`;
}

export const categoryUrl = (origin, version, first, limit) =>
  `${base(origin, version)}/category/search?fields=${CATEGORY_FIELDS}&$$FIRST=${first}&$$LIMIT=${limit}`;

export const optionsUrl = (origin, version, id) =>
  `${base(origin, version)}/param/${encodeURIComponent(id)}?fields=parameterOptions:label,parameterOptions:value`;

// Largest page seen (100 forms with options) is 2.7 MB. A body above the cap is dropped before parsing.
export const MAX_BODY_CHARS = 25_000_000;

// fetchFn(url) must send the session cookie (credentials: 'include') and enforce a timeout.
export function createInstanceApi(fetchFn, { maxBodyChars = MAX_BODY_CHARS } = {}) {
  async function getData(url) {
    let res;
    try {
      res = await fetchFn(url);
    } catch (err) {
      throw new ApiError(`Network error: ${err.message}`, null, url);
    }
    if (res.status === 401) throw new AuthError(url);
    if (!res.ok) throw new ApiError(`HTTP ${res.status}`, res.status, url);
    let text;
    try {
      text = await res.text();
    } catch (err) {
      throw new ApiError(`Network error: ${err.message}`, null, url);
    }
    if (text.length > maxBodyChars) throw new ApiError('Response too large', res.status, url);
    try {
      return JSON.parse(text).data;
    } catch {
      throw new ApiError('Unexpected response (not JSON)', res.status, url);
    }
  }

  return {
    async probe(origin, version) {
      try {
        const res = await fetchFn(probeUrl(origin, version));
        let count = null;
        if (res.status === 200) {
          try { count = JSON.parse(await res.text())?.data?.count ?? null; } catch { /* not JSON */ }
        }
        return { status: res.status, count };
      } catch {
        return { status: 0, count: null };
      }
    },
    async fetchFormsPage(origin, version, first, limit = 100) {
      const url = categoryUrl(origin, version, first, limit);
      const data = await getData(url);
      if (!Array.isArray(data)) throw new ApiError('Unexpected response (wrong shape)', 200, url);
      return data;
    },
    async fetchOptions(origin, version, id) {
      const url = optionsUrl(origin, version, id);
      const data = await getData(url);
      if (data === null || typeof data !== 'object') throw new ApiError('Unexpected response (wrong shape)', 200, url);
      return (data.parameterOptions ?? []).map(({ label, value }) => ({ label, value }));
    },
  };
}
