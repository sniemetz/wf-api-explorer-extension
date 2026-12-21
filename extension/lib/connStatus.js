export const TTL_MS = 60_000;

// Connection status per instance. check(inst) -> Promise<boolean>. Held in popup memory only (spec v2 sec 3).
export function createStatusCache({ check, now = Date.now, ttl = TTL_MS }) {
  const entries = new Map();
  const inFlight = new Map();
  const word = (connected) => (connected ? 'connected' : 'disconnected');

  function peek(id) {
    const e = entries.get(id);
    return e && now() - e.at <= ttl ? word(e.connected) : null;
  }

  function set(id, connected) {
    entries.set(id, { connected, at: now() });
  }

  function get(inst) {
    const hit = peek(inst.id);
    if (hit) return Promise.resolve(hit);
    if (inFlight.has(inst.id)) return inFlight.get(inst.id);
    const p = (async () => {
      try {
        const connected = Boolean(await check(inst));
        set(inst.id, connected);
        return word(connected);
      } catch {
        return 'disconnected';
      }
    })().finally(() => inFlight.delete(inst.id));
    inFlight.set(inst.id, p);
    return p;
  }

  return { peek, get, set };
}

const DOTS = {
  connected: { cls: 'dot connected', label: 'Connected' },
  disconnected: { cls: 'dot disconnected', label: 'Not connected' },
};

export function dotInfo(state) {
  return { ...(DOTS[state] ?? { cls: 'dot checking', label: 'Checking' }) };
}
