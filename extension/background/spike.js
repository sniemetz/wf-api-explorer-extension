// SPIKE (branch poll-instances): SSO login window + auth probe. Throwaway code.
const KEY = 'spikeState';
const LOG = 'spikeLog';

async function log(msg) {
  const { [LOG]: old = [] } = await chrome.storage.local.get(LOG);
  const line = `${new Date().toLocaleTimeString()} ${msg}`;
  console.log('[spike]', line);
  await chrome.storage.local.set({ [LOG]: [...old, line].slice(-80) });
}

export async function check({ origin, version }) {
  const url = `${origin}/attask/api/${version}/proj/count`;
  try {
    const res = await fetch(url, { credentials: 'include', redirect: 'manual' });
    const ct = res.headers.get('content-type') || '';
    let body = '';
    try { body = (await res.text()).slice(0, 120).replace(/\s+/g, ' '); } catch { /* opaque */ }
    await log(`CHECK ${url} -> status=${res.status} type=${res.type} ct=${ct} body="${body}"`);
    return res.status === 200 && ct.includes('json');
  } catch (e) {
    await log(`CHECK ${url} -> ERROR ${e.message}`);
    return false;
  }
}

export async function openLogin({ origin, version, screenW, screenH, overlap = 60 }) {
  const width = 480;
  const height = Math.round(screenH * 0.9);
  const win = await chrome.windows.getLastFocused();
  const left = Math.max(0, Math.min((win.left ?? 0) + (win.width ?? screenW) - overlap, screenW - width));
  const top = Math.round(screenH * 0.05);
  const created = await chrome.windows.create({
    url: `${origin}/login`, type: 'popup', width, height, left, top, focused: true,
  });
  await chrome.storage.local.set({ [KEY]: { windowId: created.id, tabId: created.tabs[0].id, origin, version } });
  await log(`LOGIN window ${created.id} opened at left=${left} top=${top} ${width}x${height}`);
}

async function onNav(d) {
  if (d.frameId !== 0) return;
  const { [KEY]: st } = await chrome.storage.local.get(KEY);
  if (!st || d.tabId !== st.tabId) return;
  await log(`NAV ${d.url}`);
  const u = new URL(d.url);
  if (u.origin === st.origin && !u.pathname.startsWith('/login')) {
    if (await check(st)) {
      await log('AUTHED: closing login window');
      await chrome.storage.local.remove(KEY);
      await chrome.windows.remove(st.windowId).catch(() => {});
    }
  }
}

chrome.webNavigation.onCompleted.addListener((d) => { onNav(d).catch(console.error); });
chrome.webNavigation.onBeforeNavigate.addListener(async (d) => {
  if (d.frameId !== 0) return;
  const { [KEY]: st } = await chrome.storage.local.get(KEY);
  if (st && d.tabId === st.tabId) await log(`BEFORE ${d.url}`);
});
chrome.windows.onRemoved.addListener(async (id) => {
  const { [KEY]: st } = await chrome.storage.local.get(KEY);
  if (st && st.windowId === id) {
    await chrome.storage.local.remove(KEY);
    await log('LOGIN window closed by user (cancelled)');
  }
});

export function handleSpikeMessage(msg, sendResponse) {
  if (msg?.type === 'spike-check') {
    check(msg).then((ok) => sendResponse({ ok }));
    return true;
  }
  if (msg?.type === 'spike-login') {
    openLogin(msg).then(() => sendResponse({ ok: true })).catch((e) => log(`LOGIN ERROR ${e.message}`));
    return true;
  }
  return false;
}
