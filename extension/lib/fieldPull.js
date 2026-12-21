import { normalizeForms } from './normalizeFields.js';
import { ApiError } from './api.js';

// The largest instance seen needs 6 pages of 100. The cap stops a server that never ends the list.
export const MAX_PAGES = 200;

// Pages run one after the other. A page with fewer than `pageSize` forms is the last one.
// Any error rejects: no partial result is returned.
export async function pullFields({ api, origin, version, pageSize = 100, onPage }) {
  const forms = [];
  let pages = 0;
  for (let first = 0; ; first += pageSize) {
    if (pages >= MAX_PAGES) throw new ApiError('Too many pages', null, origin);
    const page = await api.fetchFormsPage(origin, version, first, pageSize);
    if (page.length > pageSize) throw new ApiError('Unexpected response (page larger than the limit)', null, origin);
    pages++;
    onPage?.(pages);
    forms.push(...page);
    if (page.length < pageSize) break;
  }
  return { ...normalizeForms(forms), pages };
}
