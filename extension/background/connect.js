// Worker side of the instance connect flow: connect window, login window, login tracking.
import { ORIGIN_RE, VERSION_RE, PARAM_ID_RE } from '../lib/instance.js';
import { decideNav, afterProbe, probeStatus, MAX_PROBES } from '../lib/connectFlow.js';

const LOGIN = 'loginState';
const STATUS = 'connectStatus'; // read by connect/connect.js
const CONNECT_WIN = 'connectWin';
const INST_ID_RE = /^[a-z0-9-]+\.[a-z0-9-]+$/;
const TYPES = ['inst-connect-open', 'inst-probe', 'inst-login', 'inst-pull', 'inst-options', 'inst-connected'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pure: true only for a well-formed message from one of our own extension pages.
export function validateConnectMessage(msg, sender, runtimeId) {
  if (!msg || !TYPES.includes(msg.type)) return false;
  if (sender?.id !== runtimeId || !sender.url?.startsWith(`chrome-extension://${runtimeId}/`)) return false;
  if (!ORIGIN_RE.test(msg.origin) || !VERSION_RE.test(msg.version)) return false;
  const host = msg.origin.slice('https://'.length, -'.workfront.com'.length);
  if (msg.type === 'inst-login' && !(Number.isFinite(msg.screenW) && Number.isFinite(msg.screenH))) return false;
  const needsId = msg.type === 'inst-pull' || msg.type === 'inst-options' || msg.type === 'inst-connected'
    || (msg.type === 'inst-connect-open' && msg.pull === true);
  if (needsId) {
    if (!INST_ID_RE.test(msg.instanceId ?? '') || msg.instanceId !== host) return false;
  }
  if (msg.type === 'inst-options' && !PARAM_ID_RE.test(msg.paramId ?? '')) return false;
  return true;
}

// handlers: extra message handlers by type (inst-pull, inst-options), each (msg) => Promise<response>.
// pullIntent: lib/pullIntent.js. startPull({ instanceId, origin, version }) runs after a successful connect closes (spec v2 sec 5).
export function registerConnect({ api, handlers = {}, pullIntent, startPull }) {
  const setStatus = (state, extra = {}) => chrome.storage.local.set({ [STATUS]: { state, at: Date.now(), ...extra } });
  const readLogin = async () => (await chrome.storage.local.get(LOGIN))[LOGIN];

  async function reopenPopup(windowId) {
    for (let i = 0; i < 5; i++) {
      try {
        await chrome.windows.update(windowId, { focused: true });
        await chrome.action.openPopup({ windowId });
        return true;
      } catch { await sleep(200); }
    }
    return false;
  }

  async function openConnect({ origin, version }) {
    const parent = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    const url = chrome.runtime.getURL(`connect/connect.html?origin=${encodeURIComponent(origin)}&version=${encodeURIComponent(version)}`);
    await chrome.storage.local.remove(STATUS);
    const w = await chrome.windows.create({ url, type: 'popup', width: 520, height: 420, focused: true });
    await chrome.storage.local.set({ [CONNECT_WIN]: { windowId: w.id, parentWindowId: parent.id } });
  }

  async function openLogin({ origin, version, screenW, screenH }) {
    const overlap = 60;
    const width = 480;
    const { [CONNECT_WIN]: cw } = await chrome.storage.local.get(CONNECT_WIN);
    const parent = (cw && await chrome.windows.get(cw.parentWindowId).catch(() => null))
      ?? await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    const left = Math.max(0, Math.min((parent.left ?? 0) + (parent.width ?? screenW) - overlap, screenW - width));
    await setStatus('pending');
    const created = await chrome.windows.create({
      url: `${origin}/login`, type: 'popup', width, height: Math.round(screenH * 0.9),
      left, top: Math.round(screenH * 0.05), focused: true,
    });
    await chrome.storage.local.set({ [LOGIN]: {
      windowId: created.id, tabId: created.tabs[0].id, origin, version, probes: 0, lastProbeUrl: null,
    } });
  }

  async function finishLogin(st, state, extra) {
    await chrome.storage.local.remove(LOGIN);
    await chrome.windows.remove(st.windowId).catch(() => {});
    await setStatus(state, extra);
  }

  async function onNav(d) {
    if (d.frameId !== 0) return;
    const st = await readLogin();
    if (!st || d.tabId !== st.tabId) return;
    const next = decideNav(st, d.url);
    if (!next.probe) return;
    st.lastProbeUrl = next.key;
    st.probes += 1;
    await chrome.storage.local.set({ [LOGIN]: st });
    const r = await api.probe(st.origin, st.version);
    if (afterProbe(probeStatus(r)) === 'authed') return finishLogin(st, 'authed');
    if (st.probes >= MAX_PROBES) await finishLogin(st, 'failed', { reason: 'Still not authenticated after login' });
  }

  // One chain: events are handled in order, so the state read-modify-write cannot interleave.
  let chain = Promise.resolve();
  const enqueue = (d) => { chain = chain.then(() => onNav(d)).catch(() => {}); };
  chrome.webNavigation.onCompleted.addListener(enqueue);
  // experience.adobe.com is a single-page app: the instance shows up in the hash after load.
  chrome.webNavigation.onReferenceFragmentUpdated.addListener(enqueue);
  chrome.webNavigation.onHistoryStateUpdated.addListener(enqueue);

  chrome.windows.onRemoved.addListener(async (id) => {
    const st = await readLogin();
    if (st?.windowId === id) {
      await chrome.storage.local.remove(LOGIN);
      await setStatus('failed', { reason: 'Login window closed before login finished' });
    }
    const { [CONNECT_WIN]: cw } = await chrome.storage.local.get(CONNECT_WIN);
    if (cw?.windowId === id) {
      await chrome.storage.local.remove([CONNECT_WIN, STATUS]);
      const intent = await pullIntent.take();
      if (intent) await startPull(intent).catch(() => {});
      await reopenPopup(cw.parentWindowId);
    }
  });

  const own = {
    'inst-connect-open': async (m) => {
      // One connect flow at a time: focus the open window and keep its pull note (a second window would orphan the first).
      const { [CONNECT_WIN]: open } = await chrome.storage.local.get(CONNECT_WIN);
      if (open && await chrome.windows.update(open.windowId, { focused: true }).catch(() => null)) return { ok: true, focused: true };
      if (m.pull === true) await pullIntent.set({ instanceId: m.instanceId, origin: m.origin, version: m.version });
      else await pullIntent.clear();
      await openConnect(m);
      return { ok: true };
    },
    'inst-connected': async (m) => ({ ok: await pullIntent.markConnected(m.instanceId) }),
    'inst-probe': async (m) => api.probe(m.origin, m.version),
    'inst-login': async (m) => { await openLogin(m); return { ok: true }; },
  };

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!String(msg?.type).startsWith('inst-')) return false;
    const handler = own[msg.type] ?? handlers[msg.type];
    if (!validateConnectMessage(msg, sender, chrome.runtime.id) || !handler) {
      sendResponse({ ok: false, error: 'rejected' });
      return false;
    }
    handler(msg).then(sendResponse).catch(() => sendResponse({ ok: false }));
    return true;
  });
}
