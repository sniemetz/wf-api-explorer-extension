// SPIKE (branch poll-instances): throwaway test panel.
const LOG = 'spikeLog';
const $ = (id) => document.getElementById(id);
const NAME_RE = /^[a-z0-9-]+$/;
const origin = () => `https://${$('spDomain').value.trim()}.${$('spEnv').value.trim()}.workfront.com`;
const inputsOk = () => NAME_RE.test($('spDomain').value.trim()) && NAME_RE.test($('spEnv').value.trim());
const base = () => ({ origin: origin(), version: $('spVer').value.trim() });
async function note(msg) {
  const { [LOG]: old = [] } = await chrome.storage.local.get(LOG);
  await chrome.storage.local.set({ [LOG]: [...old, `${new Date().toLocaleTimeString()} ${msg}`].slice(-80) });
}

async function renderLog() {
  const { [LOG]: lines = [] } = await chrome.storage.local.get(LOG);
  $('spLog').textContent = lines.join('\n');
  $('spLog').scrollTop = $('spLog').scrollHeight;
}

export function initSpike() {
  // Cache the window id up front: sidePanel.open must run inside the click gesture.
  let winId;
  chrome.windows.getLastFocused().then((w) => { winId = w.id; });
  $('spConnect').addEventListener('click', async () => {
    if (!inputsOk()) return note('INPUT invalid domain/env');
    await chrome.runtime.sendMessage({ type: 'spike-connect-open', ...base() });
    window.close();
  });
  $('spWin').addEventListener('click', async () => {
    await chrome.windows.create({ url: chrome.runtime.getURL('popup/popup.html'), type: 'popup', width: 640, height: 560 });
    window.close(); // closes the toolbar popup; harmless in a window or tab
  });
  $('spSide').addEventListener('click', () => chrome.sidePanel.open({ windowId: winId }).catch((e) => note(`SIDEPANEL ${e.message}`)));
  $('spikeBtn').addEventListener('click', () => { $('spike').hidden = !$('spike').hidden; renderLog(); });
  $('spPerm').addEventListener('click', async () => {
    if (!inputsOk()) return note('INPUT invalid domain/env (a-z, 0-9, - only)');
    const granted = await chrome.permissions.request({ origins: [`${origin()}/*`] });
    await note(`PERM ${origin()} granted=${granted}`);
  });
  $('spCheck').addEventListener('click', () => inputsOk() ? chrome.runtime.sendMessage({ type: 'spike-check', ...base() }) : note('INPUT invalid domain/env'));
  $('spLogin').addEventListener('click', () => !inputsOk() ? note('INPUT invalid domain/env') : chrome.runtime.sendMessage({
    type: 'spike-login', ...base(), screenW: screen.availWidth, screenH: screen.availHeight, overlap: Number($('spOverlap').value) || 60,
  }));
  $('spClear').addEventListener('click', () => chrome.storage.local.remove(LOG));
  chrome.storage.onChanged.addListener((c) => { if (c[LOG]) renderLog(); });
}
