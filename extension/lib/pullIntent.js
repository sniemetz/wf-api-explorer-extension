export const INTENT_KEY = 'pullIntent';
export const INTENT_TTL_MS = 600_000;

// "Pull after connect" request for one connect attempt. The popup closes during connect, so the worker keeps it (spec v2 sec 5).
// storage has get/set/remove like chrome.storage (the worker passes chrome.storage.session).
export function createPullIntent(storage, { now = Date.now, ttl = INTENT_TTL_MS } = {}) {
  const read = async () => (await storage.get(INTENT_KEY))[INTENT_KEY] ?? null;
  const fresh = (i) => i && now() - i.at <= ttl;

  return {
    async set({ instanceId, origin, version }) {
      await storage.set({ [INTENT_KEY]: { instanceId, origin, version, at: now(), connected: false } });
    },
    async markConnected(instanceId) {
      const i = await read();
      if (!i || i.instanceId !== instanceId || !fresh(i)) return false;
      await storage.set({ [INTENT_KEY]: { ...i, connected: true } });
      return true;
    },
    async take() {
      const i = await read();
      await storage.remove(INTENT_KEY);
      if (!i || !i.connected || !fresh(i)) return null;
      return { instanceId: i.instanceId, origin: i.origin, version: i.version };
    },
    async clear() {
      await storage.remove(INTENT_KEY);
    },
  };
}
