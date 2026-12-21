export const TIMEOUT_MS = 15000;

// fetch with a hard per-request timeout (covers the body read too). A timeout rejects like a network error.
export const fetchWithTimeout = (ms = TIMEOUT_MS) => (url) => fetch(url, { signal: AbortSignal.timeout(ms) });

// Instance requests ride on the user's Workfront session cookie. Redirects are not followed
// (an expired session must show as an error, not as a login page).
export const fetchSession = (ms = TIMEOUT_MS) => (url) =>
  fetch(url, { credentials: 'include', redirect: 'manual', signal: AbortSignal.timeout(ms) });
