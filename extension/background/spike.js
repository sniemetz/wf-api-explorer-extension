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
const BUILD = 7;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function log(msg) {
  const { [LOG]: old = [] } = await chrome.storage.local.get(LOG);
  const line = `${new Date().toLocaleTimeString()} ${msg}`;
  console.log('[spike]', line);
  await chrome.storage.local.set({ [LOG]: [...old, line].slice(-80) });
}

export async function check({ origin, version }) {
  if (!valid({ origin, version })) throw new Error('invalid origin or version');
  const url = `${origin}/attask/api/${version}/proj/count`;
  try {
    const res = await fetch(url, { credentials: 'include', redirect: 'manual' });
    const ct = res.headers.get('content-type') || '';
    let body = '';
    try { body = (await res.text()).slice(0, 120).replace(/\s+/g, ' '); } catch { /* opaque */ }
    await log(`CHECK ${redact(url)} -> status=${res.status} type=${res.type} ct=${ct} body="${body}"`);
    return res.status === 200 && ct.includes('json');
  } catch (e) {
    await log(`CHECK ${redact(url)} -> ERROR ${e.message}`);
    return false;
  }
}

export async function openLogin({ origin, version, screenW, screenH, overlap = 60 }, hostWindowId) {
  if (!valid({ origin, version })) throw new Error('invalid origin or version');
  if (![screenW, screenH, overlap].every(Number.isFinite)) throw new Error('invalid geometry');
  const width = 480;
  const height = Math.round(screenH * 0.9);
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
  const host = hostWindowId ? await chrome.windows.get(hostWindowId).catch(() => null) : null;
  const closeHostAfter = host?.type === 'popup' ? host.id : null;
  const left = Math.max(0, Math.min((win.left ?? 0) + (win.width ?? screenW) - overlap, screenW - width));
  const top = Math.round(screenH * 0.05);
  const created = await chrome.windows.create({
    url: `${origin}/login`, type: 'popup', width, height, left, top, focused: true,
  });
  await chrome.storage.local.set({ [KEY]: { parentWindowId: win.id, closeHostAfter, windowId: created.id, tabId: created.tabs[0].id, origin, version } });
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
    let lastErr;
    let opened = false;
    for (let i = 1; i <= 5 && !opened; i++) {
      try {
        await chrome.windows.update(st.parentWindowId, { focused: true });
        await chrome.action.openPopup({ windowId: st.parentWindowId });
        opened = true;
        await log(`OPENPOPUP ok (window ${st.parentWindowId}, attempt ${i})`);
      } catch (e) {
        lastErr = e;
        await sleep(200);
      }
    }
    try {
      if (!opened) throw lastErr;
      if (st.closeHostAfter) {
        await chrome.windows.remove(st.closeHostAfter).catch(() => {});
        await log(`closed host window ${st.closeHostAfter}`);
      }
    } catch (e) {
      await log(`OPENPOPUP failed (window ${st.parentWindowId}): ${e.message}`);
    }
  } else if (onAdobe && !st.retried) {
    const { [KEY]: cur } = await chrome.storage.local.get(KEY);
    const tab = await chrome.tabs.get(st.tabId).catch(() => null);
    if (!cur || cur.tabId !== st.tabId || cur.windowId !== st.windowId || !tab || tab.windowId !== st.windowId) return;
    await chrome.storage.local.set({ [KEY]: { ...cur, retried: true } });
    await log(`RETRY: landed on Adobe, still 401; navigating to ${st.origin}/login`);
    await chrome.tabs.update(st.tabId, { url: `${st.origin}/login` });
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
  }
});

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
    check(msg).then((ok) => sendResponse({ ok })).catch((e) => { log(`CHECK ERROR ${e.message}`); sendResponse({ ok: false }); });
    return true;
  }
  if (msg?.type === 'spike-login') {
    openLogin(msg, sender.tab?.windowId).then(() => sendResponse({ ok: true })).catch((e) => { log(`LOGIN ERROR ${e.message}`); sendResponse({ ok: false }); });
    return true;
  }
  return false;
}
