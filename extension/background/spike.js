// SPIKE (branch poll-instances): SSO login window + auth probe. Throwaway code.

const ORIGIN_RE = /^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workfront\.com$/;
// Log origin + path + query KEYS only; values can hold tokens or state.
// Hash only for experience.adobe.com (instance lives there); path part only, query values dropped.
const ADOBE = 'https://experience.adobe.com';
const hashPath = (u) => {
  if (u.origin !== ADOBE) return 'hash';
  const h = u.hash.slice(1, 161).split('?')[0];
  // Param-style hash (a=b&c=d) can hold tokens: log keys only. Path-style hash: log the path.
  return h.includes('=') ? `keys:${[...new Set(new URLSearchParams(h).keys())].join(',')}` : h;
};
const redact = (raw) => {
  try {
    const u = new URL(raw);
    const keys = [...new Set(u.searchParams.keys())];
    return `${u.origin}${u.pathname}${keys.length ? ` ?[${keys.join(',')}]` : ''}${u.hash ? ` #[${hashPath(u)}]` : ''}`;
  } catch { return '(unparsable url)'; }
};
const VER_RE = /^v\d+\.\d+$/; // spike form 'v23.0' (no leading slash)
const valid = (m) => ORIGIN_RE.test(m?.origin) && VER_RE.test(m?.version);
const KEY = 'spikeState';
const LOG = 'spikeLog';
const MAX_PROBES = 8;
const BUILD = 9;
const STATUS = 'connectStatus'; // read by spike/connect.js
const CONNECT_WIN = 'connectWin';
const setStatus = (state, extra = {}) => chrome.storage.local.set({ [STATUS]: { state, at: Date.now(), ...extra } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function log(msg) {
  const { [LOG]: old = [] } = await chrome.storage.local.get(LOG);
  const line = `${new Date().toLocaleTimeString()} ${msg}`;
  console.log('[spike]', line);
  await chrome.storage.local.set({ [LOG]: [...old, line].slice(-80) });
}

export async function check(m) { return (await checkFull(m)).ok; }

export async function checkFull({ origin, version }) {
  if (!valid({ origin, version })) throw new Error('invalid origin or version');
  const url = `${origin}/attask/api/${version}/param/count?isActive=true`;
  try {
    const res = await fetch(url, { credentials: 'include', redirect: 'manual' });
    const ct = res.headers.get('content-type') || '';
    let full = '';
    try { full = await res.text(); } catch { /* opaque */ }
    const body = full.slice(0, 120).replace(/\s+/g, ' ');
    let count = null;
    try { count = JSON.parse(full)?.data?.count ?? null; } catch { /* not JSON */ }
    await log(`CHECK ${redact(url)} -> status=${res.status} type=${res.type} ct=${ct} body="${body}"`);
    return { ok: res.status === 200 && ct.includes('json'), status: res.status, count };
  } catch (e) {
    await log(`CHECK ${redact(url)} -> ERROR ${e.message}`);
    return { ok: false, status: 0, count: null };
  }
}

async function reopenPopup(windowId) {
  let lastErr;
  for (let i = 1; i <= 5; i++) {
    try {
      await chrome.windows.update(windowId, { focused: true });
      await chrome.action.openPopup({ windowId });
      await log(`OPENPOPUP ok (window ${windowId}, attempt ${i})`);
      return true;
    } catch (e) { lastErr = e; await sleep(200); }
  }
  await log(`OPENPOPUP failed (window ${windowId}): ${lastErr?.message}`);
  return false;
}

export async function openLogin({ origin, version, screenW, screenH, overlap = 60, connect = false }, hostWindowId) {
  if (!valid({ origin, version })) throw new Error('invalid origin or version');
  if (![screenW, screenH, overlap].every(Number.isFinite)) throw new Error('invalid geometry');
  const width = 480;
  const height = Math.round(screenH * 0.9);
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  const host = hostWindowId ? await chrome.windows.get(hostWindowId).catch(() => null) : null;
  const closeHostAfter = !connect && host?.type === 'popup' ? host.id : null;
  const left = Math.max(0, Math.min((win.left ?? 0) + (win.width ?? screenW) - overlap, screenW - width));
  const top = Math.round(screenH * 0.05);
  await setStatus('pending');
  const created = await chrome.windows.create({
    url: `${origin}/login`, type: 'popup', width, height, left, top, focused: true,
  });
  await chrome.storage.local.set({ [KEY]: { connect, parentWindowId: win.id, closeHostAfter, windowId: created.id, tabId: created.tabs[0].id, origin, version } });
  await log(`LOGIN parent window ${win.id} type=${win.type}; window ${created.id} opened at left=${left} top=${top} ${width}x${height}`);
}

async function onNav(d) {
  if (d.frameId !== 0) return;
  const { [KEY]: st } = await chrome.storage.local.get(KEY);
  if (!st || d.tabId !== st.tabId) return;
  await log(`NAV ${redact(d.url)}`);
  if (new URL(d.url).origin === ADOBE && !new URL(d.url).hash) return; // wait for the hash update
  const u = new URL(d.url);
  const onInstance = u.origin === st.origin && !u.pathname.startsWith('/login');
  const onAdobe = u.origin === ADOBE;
  if (!onInstance && !onAdobe) return;
  // Page-driven history events must not drive unlimited probes: dedupe by URL, cap per attempt.
  const key = redact(d.url); // never store the raw URL
  if (st.lastProbeUrl === key || (st.probes ?? 0) >= MAX_PROBES) return;
  st.lastProbeUrl = key;
  st.probes = (st.probes ?? 0) + 1;
  await chrome.storage.local.set({ [KEY]: st });
  if (await check(st)) {
    await log('AUTHED: closing login window');
    await chrome.storage.local.remove(KEY);
    await chrome.windows.remove(st.windowId).catch(() => {});
    if (st.connect) { await setStatus('authed'); return; } // connect page shows the result
    if (await reopenPopup(st.parentWindowId) && st.closeHostAfter) {
      await chrome.windows.remove(st.closeHostAfter).catch(() => {});
      await log(`closed host window ${st.closeHostAfter}`);
    }
  } else if (onAdobe && !st.retried) {
    const { [KEY]: cur } = await chrome.storage.local.get(KEY);
    const tab = await chrome.tabs.get(st.tabId).catch(() => null);
    if (!cur || cur.tabId !== st.tabId || cur.windowId !== st.windowId || !tab || tab.windowId !== st.windowId) return;
    await chrome.storage.local.set({ [KEY]: { ...cur, retried: true, lastProbeUrl: null } });
    await log(`RETRY: landed on Adobe, still 401; navigating to ${st.origin}/login`);
    await chrome.tabs.update(st.tabId, { url: `${st.origin}/login` });
  } else if (onAdobe && st.retried && st.connect) {
    await log('FAILED: still 401 after retry');
    await chrome.storage.local.remove(KEY);
    await chrome.windows.remove(st.windowId).catch(() => {});
    await setStatus('failed', { reason: 'Still not authenticated after login' });
  }
}

// One chain: events are handled in order, so state read-modify-write cannot interleave.
let chain = Promise.resolve();
const enqueue = (d) => { chain = chain.then(() => onNav(d)).catch(console.error); };
chrome.webNavigation.onCompleted.addListener(enqueue);
// experience.adobe.com is a SPA: the instance shows up in the hash after load.
chrome.webNavigation.onReferenceFragmentUpdated.addListener(enqueue);
chrome.webNavigation.onHistoryStateUpdated.addListener(enqueue);
chrome.webNavigation.onBeforeNavigate.addListener(async (d) => {
  if (d.frameId !== 0) return;
  const { [KEY]: st } = await chrome.storage.local.get(KEY);
  if (st && d.tabId === st.tabId) await log(`BEFORE ${redact(d.url)}`);
});
chrome.windows.onRemoved.addListener(async (id) => {
  const { [KEY]: st } = await chrome.storage.local.get(KEY);
  if (st && st.windowId === id) {
    await chrome.storage.local.remove(KEY);
    await log('LOGIN window closed by user (cancelled)');
    if (st.connect) await setStatus('failed', { reason: 'Login window closed before login finished' });
  }
  const { [CONNECT_WIN]: cw } = await chrome.storage.local.get(CONNECT_WIN);
  if (cw && cw.windowId === id) {
    await chrome.storage.local.remove([CONNECT_WIN, STATUS]);
    await log(`connect window ${id} closed; reopening toolbar popup`);
    await reopenPopup(cw.parentWindowId);
  }
});

async function openConnect({ origin, version }) {
  const parent = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  const url = chrome.runtime.getURL(`spike/connect.html?origin=${encodeURIComponent(origin)}&version=${encodeURIComponent(version)}`);
  await chrome.storage.local.remove(STATUS);
  const w = await chrome.windows.create({ url, type: 'popup', width: 520, height: 420, focused: true });
  await chrome.storage.local.set({ [CONNECT_WIN]: { windowId: w.id, parentWindowId: parent.id } });
  await log(`CONNECT window ${w.id} opened; parent ${parent.id}`);
}

export function handleSpikeMessage(msg, sender, sendResponse) {
  if (!String(msg?.type).startsWith('spike-')) return false;
  const own = sender?.id === chrome.runtime.id && sender.url?.startsWith(`chrome-extension://${chrome.runtime.id}/`);
  if (!own || !valid(msg)) {
    log(`REJECTED own=${own} origin=${msg?.origin} version=${msg?.version}`);
    sendResponse({ ok: false, error: 'rejected' });
    return false;
  }
  log(`MSG ${msg.type} build=${BUILD}`);
  if (msg?.type === 'spike-check') {
    checkFull(msg).then((r) => sendResponse(r)).catch((e) => { log(`CHECK ERROR ${e.message}`); sendResponse({ ok: false }); });
    return true;
  }
  if (msg?.type === 'spike-connect-open') {
    openConnect(msg).then(() => sendResponse({ ok: true })).catch((e) => { log(`CONNECT ERROR ${e.message}`); sendResponse({ ok: false }); });
    return true;
  }
  if (msg?.type === 'spike-login') {
    openLogin(msg, sender.tab?.windowId).then(() => sendResponse({ ok: true })).catch((e) => { log(`LOGIN ERROR ${e.message}`); sendResponse({ ok: false }); });
    return true;
  }
  return false;
}
