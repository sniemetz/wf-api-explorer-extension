import { probeStatus, afterProbe } from './connectFlow.js';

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

// Builds the probe used by the cache. Throws when the API version is unknown, so that state is never cached (spec v2 sec 3).
// hasAccess(origin) -> Promise<boolean>; probe(origin, version) -> Promise<{ status, count }>.
export function createCheck({ getVersion, hasAccess, probe, originOf }) {
  return async (inst) => {
    const version = getVersion();
    if (!version) throw new Error('API version unknown');
    const origin = originOf(inst);
    if (!(await hasAccess(origin))) return false;
    const r = await probe(origin, version);
    return afterProbe(probeStatus(r ?? { status: 0, count: null })) === 'authed';
  };
}
