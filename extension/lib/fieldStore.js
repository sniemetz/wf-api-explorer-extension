import { sha256, stableStringify } from './hash.js';

const fieldsKey = (id) => `instanceFields:${id}`;
const optionsPrefix = (id) => `instanceOptions:${id}:`;
const optionsKey = (id, paramId) => `${optionsPrefix(id)}${paramId}`;

// Custom fields per instance (one record) and lazily loaded options (one key per field).
export function createFieldStore(area) {
  const get = async (id) => (await area.get(fieldsKey(id)))[fieldsKey(id)];

  async function optionKeys(id) {
    const keys = area.getKeys ? await area.getKeys() : Object.keys(await area.get(null));
    return keys.filter((k) => k.startsWith(optionsPrefix(id)));
  }

  async function clearOptions(id) {
    const keys = await optionKeys(id);
    if (keys.length) await area.remove(keys);
  }

  return {
    get,
    // Content that is unchanged (by hash) keeps its options cache; only fetchedAt and version move.
    async save(id, { fields, byObject, version }, now) {
      const hash = await sha256(stableStringify({ fields, byObject }));
      const stored = await get(id);
      if (stored?.hash === hash) {
        await area.set({ [fieldsKey(id)]: { ...stored, fetchedAt: now, version } });
        return { changed: false };
      }
      await area.set({ [fieldsKey(id)]: { fields, byObject, fetchedAt: now, version, hash } });
      await clearOptions(id);
      return { changed: true };
    },
    async getOptions(id, paramId) {
      const key = optionsKey(id, paramId);
      return (await area.get(key))[key];
    },
    setOptions: (id, paramId, options) => area.set({ [optionsKey(id, paramId)]: options }),
    clearOptions,
    async remove(id) {
      await area.remove([fieldsKey(id), ...(await optionKeys(id))]);
    },
  };
}
