const LIST_KEY = 'instances';
const SELECTED_KEY = 'selectedInstance';

// Instance list and the selected instance id. The origin is not stored: rebuild it with makeInstance(domain, env).
export function createInstanceStore(area, { onRemove } = {}) {
  const list = async () => (await area.get(LIST_KEY))[LIST_KEY] ?? [];
  const save = (items) => area.set({ [LIST_KEY]: items });
  const readSelected = async () => (await area.get(SELECTED_KEY))[SELECTED_KEY] ?? null;

  return {
    list,
    async add({ id, domain, env }) {
      const items = await list();
      if (items.some((i) => i.id === id)) return 'exists';
      await save([...items, { id, domain, env, fieldsFetchedAt: null, fieldsVersion: null }]);
      return 'added';
    },
    async remove(id) {
      await save((await list()).filter((i) => i.id !== id));
      if ((await readSelected()) === id) await area.remove(SELECTED_KEY);
      if (onRemove) await onRemove(id);
    },
    async patch(id, fields) {
      await save((await list()).map((i) => (i.id === id ? { ...i, ...fields } : i)));
    },
    async getSelected() {
      const id = await readSelected();
      return id && (await list()).some((i) => i.id === id) ? id : null;
    },
    async setSelected(id) {
      if (id == null) await area.remove(SELECTED_KEY);
      else await area.set({ [SELECTED_KEY]: id });
    },
  };
}
