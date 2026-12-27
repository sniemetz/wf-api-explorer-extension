// Instances view (list, New, Delete, data) and the bottom row (instance dropdown, last pull, Get custom fields).
import { el } from './render.js';
import { createArmed } from './armed.js';
import { makeInstance } from '../lib/instance.js';
import { describeFieldsStatus, bottomStatus, STATUS_KEY } from '../lib/fieldsJob.js';
import { createStatusCache, createCheck, dotInfo } from '../lib/connStatus.js';

const when = (ts) => (ts ? new Date(ts).toLocaleString() : 'no data');
const originOf = (inst) => makeInstance(inst.domain, inst.env).origin;

// deps: dom refs, instanceStore, fieldStore, getVersion() -> 'v23.0' | null, onChange() after the selection or the stored fields change.
// incognito: instance requests use the normal profile's cookies, never the incognito session, so nothing about instances is shown (spec v2 sec 10).
export function initInstances({ dom, instanceStore, fieldStore, getVersion, onChange, storage = chrome.storage.local, incognito = false }) {
  if (incognito) {
    dom.instancesBtn.hidden = true;
    dom.bottomRow.hidden = true;
    return { load: async () => {} };
  }
  const st = { list: [], selected: null, viewId: null, form: null, formError: '', note: '', running: false, storedCount: { id: null, n: null }, status: { text: '', busy: false, instanceId: null }, pane: null, probing: new Set() };

  // Live probe, cached 60 s in popup memory (spec v2 sec 3).
  const check = createCheck({
    getVersion,
    originOf,
    hasAccess: (origin) => chrome.permissions.contains({ origins: [`${origin}/*`] }),
    probe: (origin, version) => chrome.runtime.sendMessage({ type: 'inst-probe', origin, version }),
  });
  const conn = createStatusCache({ check });

  // Redraw the list-row dots from the cache. No rebuild, so the pane stays untouched.
  function paintDots() {
    for (const d of dom.instList.querySelectorAll('.dot[data-id]')) {
      const a = dotAttrs(d.dataset.id);
      d.className = a.class;
      d.title = a.title;
      d.setAttribute('aria-label', a['aria-label']);
    }
  }
  const dotAttrs = (id) => {
    const { cls, label } = dotInfo(conn.peek(id) ?? 'checking');
    return { class: cls, title: label, 'aria-label': label, role: 'img' };
  };
  // Probe one instance, then redraw the dots that show it.
  function ensure(inst) {
    st.probing.add(inst.id);
    paintPane();
    paintDots();
    conn.get(inst).then(() => {
      st.probing.delete(inst.id);
      paintPane();
      paintDots();
      if (inst.id === st.selected) renderBottom();
      if (inst.id === st.viewId && !st.form) renderView();
    });
  }

  const disarmed = () => renderView();
  const armed = createArmed(3000, setTimeout, clearTimeout, disarmed);

  async function load() {
    st.list = await instanceStore.list();
    st.selected = await instanceStore.getSelected();
    if (!st.list.some((i) => i.id === st.viewId)) st.viewId = st.selected ?? st.list[0]?.id ?? null;
    render();
    // Probe every instance: each list row shows a dot.
    for (const i of st.list) ensure(i);
  }

  const viewed = () => st.list.find((i) => i.id === st.viewId);
  const chosen = () => st.list.find((i) => i.id === st.selected);

  function render() {
    dom.instancesBtn.textContent = st.list.length ? `Instances (${st.list.length})` : 'Instances';
    renderBottom();
    renderView();
  }

  function renderBottom() {
    const inView = !dom.instancesView.hidden;
    dom.bottomRow.hidden = inView || !st.list.length;
    dom.instSelect.replaceChildren(el('option', { value: '', text: 'None' }), ...st.list.map((i) => el('option', { value: i.id, text: i.id })));
    dom.instSelect.value = st.selected ?? '';
    const c = chosen();
    dom.instFetched.textContent = c ? `Last pull: ${when(c.fieldsFetchedAt)}` : '';
    dom.instPull.disabled = st.running || !c;
    dom.instDot.hidden = !c;
    paintStatus();
    refreshCount();
    if (c) {
      const a = dotAttrs(c.id);
      dom.instDot.className = a.class;
      dom.instDot.title = a.title;
      dom.instDot.setAttribute('aria-label', a['aria-label']);
    }
  }

  function renderView() {
    dom.instList.replaceChildren(...st.list.map((i) => el('div', {
      class: 'row', role: 'option', 'aria-selected': String(i.id === st.viewId),
    }, el('span', { ...dotAttrs(i.id), 'data-id': i.id }), el('button', { type: 'button', class: 'pick', text: i.id, onClick: () => { armed.disarm(); st.viewId = i.id; st.form = null; renderView(); ensure(i); } }))));
    if (!st.list.length) dom.instList.append(el('div', { class: 'msg', text: 'No instances yet' }));
    dom.instDelete.disabled = !viewed();
    dom.instDelete.textContent = armed.state === 'armed' ? 'Really?' : 'Delete';
    dom.instDelete.classList.toggle('armed', armed.state === 'armed');
    renderRight();
  }

  async function renderRight() {
    if (st.form) { st.pane = null; return renderForm(); }
    const inst = viewed();
    if (!inst) {
      st.pane = null;
      dom.instRight.replaceChildren(el('div', { class: 'hint', text: 'Select an instance, or click New.' }));
      return;
    }
    const record = await fieldStore.get(inst.id);
    if (viewed()?.id !== inst.id || st.form) return;
    const reconnect = el('button', { type: 'button', text: 'Reconnect', onClick: () => connect(inst) });
    const pull = el('button', { type: 'button', text: 'Get custom fields', onClick: () => pullFor(inst) });
    const status = el('div', { class: 'hint', role: 'status' });
    dom.instRight.replaceChildren(
      el('dl', {},
        el('dt', { text: 'Domain' }), el('dd', { text: inst.domain }),
        el('dt', { text: 'Environment' }), el('dd', { text: inst.env }),
        el('dt', { text: 'Last pull' }), el('dd', { text: when(inst.fieldsFetchedAt) }),
        el('dt', { text: 'Custom fields' }), el('dd', { text: record ? String(Object.keys(record.fields).length) : '-' }),
        el('dt', { text: 'API version' }), el('dd', { text: inst.fieldsVersion ?? '-' })),
      el('div', { class: 'form-actions' }, reconnect, pull),
      el('div', { class: 'hint', text: 'Reconnect opens the login window again.' }),
      status,
    );
    st.pane = { id: inst.id, reconnect, pull, status };
    paintPane();
    paintStatus();
  }

  // Pane buttons (spec v2, decided 2026-12-21): connected: Reconnect off. Not connected: both on. Probe running: both off. A pull running: Get custom fields off.
  function paintPane() {
    const p = st.pane;
    if (!p) return;
    const probing = st.probing.has(p.id);
    p.reconnect.disabled = probing || conn.peek(p.id) === 'connected';
    p.pull.disabled = probing || st.running;
  }

  // One status line, shown in the bottom row and, for the instance it is about, in the pane.
  function setStatus(text, { busy = false, instanceId = null } = {}) {
    st.status = { text, busy, instanceId };
    paintStatus();
  }
  function paintStatus() {
    const { text, busy, instanceId } = st.status;
    const fill = (node, t, b) => (b ? node.replaceChildren(el('span', { class: 'spinner' }), t) : (node.textContent = t));
    const storedCount = st.storedCount.id === st.selected ? st.storedCount.n : null;
    const bottom = bottomStatus({ status: st.status, selectedId: st.selected, storedCount });
    fill(dom.instStatus, bottom.text, bottom.busy);
    if (st.pane) {
      st.pane.status.textContent = '';
      if (instanceId === st.pane.id) fill(st.pane.status, text, busy);
    }
  }

  // Stored field count of the selected instance, read from the field store. Repaints the status line when it arrives.
  async function refreshCount() {
    const id = st.selected;
    const rec = id ? await fieldStore.get(id) : null;
    if (id !== st.selected) return;
    st.storedCount = { id, n: rec?.fields ? Object.keys(rec.fields).length : null };
    paintStatus();
  }

  function renderForm() {
    const domain = el('input', { id: 'newDomain', value: st.form.domain, autocomplete: 'off', 'aria-label': 'Domain' });
    const env = el('input', { id: 'newEnv', value: st.form.env, autocomplete: 'off', 'aria-label': 'Environment' });
    // Keep what the user typed when a storage change redraws the pane.
    domain.addEventListener('input', () => { st.form.domain = domain.value; });
    env.addEventListener('input', () => { st.form.env = env.value; });
    // Save only stores the instance: no permission prompt and no login. Use Reconnect or Get custom fields to connect.
    const go = async () => {
      st.form = { domain: domain.value, env: env.value };
      const inst = makeInstance(domain.value, env.value);
      if (!inst) { st.formError = 'Enter a domain and an environment, for example acme and sb02.'; renderForm(); return; }
      if ((await instanceStore.add(inst)) === 'exists') { st.formError = 'This instance already exists.'; renderForm(); return; }
      st.viewId = inst.id;
      st.form = null;
      st.formError = '';
      await load();
    };
    dom.instRight.replaceChildren(
      el('div', { class: 'form' },
        el('label', { for: 'newDomain', text: 'Domain' }), domain,
        el('label', { for: 'newEnv', text: 'Environment' }), env),
      el('div', { class: 'hint', text: 'The instance is https://{domain}.{env}.workfront.com' }),
      ...(st.formError ? [el('div', { class: 'err', role: 'alert', text: st.formError })] : []),
      el('div', { class: 'form-actions' },
        el('button', { type: 'button', text: 'Save', onClick: go }),
        el('button', { type: 'button', text: 'Cancel', onClick: () => { st.form = null; st.formError = ''; renderView(); } })),
    );
    domain.focus();
  }

  // The permission prompt and the login close the toolbar popup, so the work runs in a window the worker opens.
  // pull: start the field pull when the connect succeeds (the worker does it, the popup is gone by then).
async function connect(inst, { pull = false, instanceId } = {}) {
    const version = getVersion();
    if (!version) {
      st.formError = 'No API version is known yet. Open the explorer once with a network connection.';
      if (st.form) renderForm(); else dom.instRight.append(el('div', { class: 'err', role: 'alert', text: st.formError }));
      return;
    }
    const origin = inst.origin ?? originOf(inst);
    await chrome.runtime.sendMessage({ type: 'inst-connect-open', origin, version, ...(pull ? { pull: true, instanceId } : {}) }).catch(() => {});
    window.close();
  }

  async function deleteViewed() {
    const inst = viewed();
    if (!inst) return;
    await chrome.permissions.remove({ origins: [`${originOf(inst)}/*`] }).catch(() => {});
    await instanceStore.remove(inst.id);
    st.form = null;
    await load();
    onChange();
  }

  dom.instancesBtn.addEventListener('click', () => {
    dom.mainView.hidden = true;
    dom.instancesView.hidden = false;
    st.form = null;
    render();
    if (viewed()) ensure(viewed());
  });
  dom.instBack.addEventListener('click', () => {
    armed.disarm();
    dom.instancesView.hidden = true;
    dom.mainView.hidden = false;
    render();
  });
  dom.instNew.addEventListener('click', () => { armed.disarm(); st.form = { domain: '', env: '' }; st.formError = ''; renderView(); });
  dom.instDelete.addEventListener('click', () => { if (armed.press() === 'confirmed') deleteViewed(); else renderView(); });
  dom.instSelect.addEventListener('change', async () => {
    st.selected = dom.instSelect.value || null;
    await instanceStore.setSelected(st.selected);
    renderBottom();
    onChange();
    if (chosen()) ensure(chosen());
  });

  // Pull for one instance (bottom row: the selected one; pane: the one in view).
  async function pullFor(inst) {
    if (!inst) return;
    const version = getVersion();
    // Without an API version no request is possible: do not connect, say why.
    if (!version) { setStatus('No API version is known yet. Open the explorer once with a network connection.', { instanceId: inst.id }); return; }
    const origin = originOf(inst);
    // Not connected: connect first, the worker pulls when the connect succeeds. The popup closes here.
    if ((await conn.get(inst)) !== 'connected') { await connect(inst, { pull: true, instanceId: inst.id }); return; }
    setStatus('', { instanceId: inst.id });
    st.running = true;
    renderBottom();
    paintPane();
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'inst-pull', instanceId: inst.id, origin, version });
      if (!resp?.started) throw new Error('not started');
    } catch {
      st.running = false;
      renderBottom();
      paintPane();
      setStatus('Pull did not start. Reload the extension on chrome://extensions and try again.', { instanceId: inst.id });
    }
  }
  dom.instPull.addEventListener('click', () => pullFor(chosen()));

  // Pull status lives in storage (see lib/fieldsJob.js); an unseen result is shown once.
  async function renderStatus(status) {
    const { busy, text } = describeFieldsStatus(status);
    st.running = busy;
    renderBottom();
    paintPane();
    if (busy) {
      setStatus(text, { busy: true, instanceId: status.instanceId });
      return;
    }
    if (!status || status.seen) return;
    setStatus(text, { instanceId: status.instanceId });
    if (status.state === 'done') conn.set(status.instanceId, true);
    if (status.state === 'failed' && status.reason === 'auth') conn.set(status.instanceId, false);
    renderBottom();
    if (!st.form) renderView();
    await storage.set({ [STATUS_KEY]: { ...status, seen: true } });
    if (status.state === 'done') onChange();
  }

  storage.get(STATUS_KEY).then((r) => renderStatus(r[STATUS_KEY]));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[STATUS_KEY]) renderStatus(changes[STATUS_KEY].newValue);
    if (changes.instances || changes.selectedInstance) load();
  });

  return { load };
}
