import { AuthError } from './instanceApi.js';

// Options of one custom field: from the cache when present, else one request, then cached.
// An empty list is cached too, so a field without options is not requested again.
export async function loadOptions({ fieldStore, api, instanceId, origin, version, paramId }) {
  const cached = await fieldStore.getOptions(instanceId, paramId);
  if (cached !== undefined) return { ok: true, options: cached };
  try {
    const options = await api.fetchOptions(origin, version, paramId);
    await fieldStore.setOptions(instanceId, paramId, options);
    return { ok: true, options };
  } catch (err) {
    return { ok: false, reason: err instanceof AuthError ? 'auth' : 'network' };
  }
}
