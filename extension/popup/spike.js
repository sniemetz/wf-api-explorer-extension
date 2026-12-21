// SPIKE (branch poll-instances): throwaway test panel.
const LOG = 'spikeLog';
const $ = (id) => document.getElementById(id);
const origin = () => `https://${$('spDomain').value.trim()}.${$('spEnv').value.trim()}.workfront.com`;
const base = () => ({ origin: origin(), version: $('spVer').value.trim() });

async function renderLog() {
  const { [LOG]: lines = [] } = await chrome.storage.local.get(LOG);
  $('spLog').textContent = lines.join('\n');
  $('spLog').scrollTop = $('spLog').scrollHeight;
}

export function initSpike() {
  $('spikeBtn').addEventListener('click', () => { $('spike').hidden = !$('spike').hidden; renderLog(); });
  $('spPerm').addEventListener('click', async () => {
    const granted = await chrome.permissions.request({ origins: [`${origin()}/*`] });
    await chrome.storage.local.set({ [LOG]: [...((await chrome.storage.local.get(LOG))[LOG] || []), `${new Date().toLocaleTimeString()} PERM ${origin()} granted=${granted}`] });
  });
  $('spCheck').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'spike-check', ...base() }));
  $('spLogin').addEventListener('click', () => chrome.runtime.sendMessage({
    type: 'spike-login', ...base(), screenW: screen.availWidth, screenH: screen.availHeight, overlap: Number($('spOverlap').value) || 60,
  }));
  $('spClear').addEventListener('click', () => chrome.storage.local.remove(LOG));
  chrome.storage.onChanged.addListener((c) => { if (c[LOG]) renderLog(); });
}
