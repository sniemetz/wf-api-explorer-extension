// Login tracking decisions. Pure: the worker feeds it navigation URLs and acts on the answer.
export const ADOBE = 'https://experience.adobe.com';
export const MAX_PROBES = 8;

// Hash is shown for experience.adobe.com only (the instance lives there); never a param-style hash value.
const hashPath = (u) => {
  if (u.origin !== ADOBE) return 'hash';
  const h = u.hash.slice(1, 161).split('?')[0];
  return h.includes('=') ? `keys:${[...new Set(new URLSearchParams(h).keys())].join(',')}` : h;
};

// Origin + path + query KEYS + hash marker. Values can hold tokens or state: never log them.
export function redact(raw) {
  try {
    const u = new URL(raw);
    const keys = [...new Set(u.searchParams.keys())];
    return `${u.origin}${u.pathname}${keys.length ? ` ?[${keys.join(',')}]` : ''}${u.hash ? ` #[${hashPath(u)}]` : ''}`;
  } catch {
    return '(unparsable url)';
  }
}

// Probe on the Adobe landing (the hash is set after load) and on the instance outside /login.
// Page-driven history events must not drive unlimited probes: dedupe by redacted URL, cap per attempt.
export function decideNav(st, url) {
  let u;
  try { u = new URL(url); } catch { return { probe: false }; }
  const onAdobe = u.origin === ADOBE && Boolean(u.hash);
  const onInstance = u.origin === st.origin && !u.pathname.startsWith('/login');
  if (!onAdobe && !onInstance) return { probe: false };
  const key = redact(url);
  if (key === st.lastProbeUrl || (st.probes ?? 0) >= MAX_PROBES) return { probe: false };
  return { probe: true, key };
}

// No /login retry navigation (spec sec 10): a 401 waits for the next landing or for the user to close the window.
export function afterProbe(status) {
  return status === 200 ? 'authed' : 'wait';
}

// A 200 that is not the JSON count answer (for example an HTML login page) is not an authenticated API session.
export const probeStatus = ({ status, count }) => (status === 200 && count === null ? 0 : status);
