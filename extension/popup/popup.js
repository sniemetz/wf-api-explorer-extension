import { HOST, EXPLORER_URL } from '../lib/config.js';
import { fetchWithTimeout } from '../lib/http.js';
import { createCache } from '../lib/cache.js';
import { createApi, ApiError } from '../lib/api.js';
import { createSync } from '../lib/sync.js';
import { loadVersions } from '../lib/bootstrap.js';
import { defaultVersion } from '../lib/versions.js';
import { filterObjects, filterItems } from '../lib/filter.js';
import { nextFieldFilter, readFieldFilter, applyFieldFilter } from '../lib/fieldFilter.js';
import { TABS, tabEntries, visibleAttrs, searchPlaceholder } from '../lib/detail.js';
import { STATUS_KEY, describeStatus } from '../lib/refreshJob.js';
import { createFieldStore } from '../lib/fieldStore.js';
import { createInstanceStore } from '../lib/instanceStore.js';
import { toApiVersion, makeInstance, formBuilderUrl } from '../lib/instance.js';
import { mergeFields } from '../lib/mergeFields.js';
import { describeCustomField } from '../lib/fieldPresentation.js';
import { renderCustomDetail } from './customDetail.js';
import { initInstances } from './instances.js';
import { isIncognitoWindow } from '../lib/incognito.js';
import { renderObjectList, showMessage, debounce, renderDetailHead, renderTabs, renderItems } from './render.js';

const fetchFn = fetchWithTimeout();
const cache = createCache(chrome.storage.local);
const sync = createSync({ api: createApi(fetchFn), cache });

const fieldStore = createFieldStore(chrome.storage.local);
const instanceStore = createInstanceStore(chrome.storage.local, { onRemove: (id) => fieldStore.remove(id) });

const $ = (id) => document.getElementById(id);
const dom = {
  version: $('version'), note: $('note'), objSearch: $('objSearch'), objList: $('objList'),
  hint: $('hint'), detail: $('detail'), refresh: $('refresh'),
  detailHead: $('detailHead'), tabs: $('tabs'), tabSearch: $('tabSearch'), fieldFilter: $('fieldFilter'), fieldFilterRow: $('fieldFilterRow'), items: $('items'),
  instancesBtn: $('instancesBtn'), mainView: $('mainView'), instancesView: $('instancesView'), bottomRow: $('bottomRow'),
  instSelect: $('instSelect'), instDot: $('instDot'), instFetched: $('instFetched'), instPull: $('instPull'), instStatus: $('instStatus'),
  instList: $('instList'), instNew: $('instNew'), instDelete: $('instDelete'), instBack: $('instBack'), instRight: $('instRight'),
};

const state = {
  ver: null, apiVer: null, record: null, instanceId: null, instanceOrigin: null, optionsMem: new Map(), objects: [], selected: null, listToken: 0,
  detailToken: 0, detail: null, tab: 'fields', expanded: new Set(), fieldFilter: 'all',
};
const FILTER_LABELS = { all: 'All', standard: 'Standard', custom: 'Custom' };

function setNote(text) {
  dom.note.hidden = !text;
  dom.note.textContent = text || '';
}

function objectsFrom(entry) {
  return Object.values(entry.data.objects).sort((a, b) => a.label.localeCompare(b.label));
}

function saveView() {
  chrome.storage.local.set({ view: {
    ver: state.ver, objCode: state.selected?.objCode ?? null, tab: state.tab,
    objSearch: dom.objSearch.value, tabSearch: dom.tabSearch.value, fieldFilter: state.fieldFilter,
    expanded: [...state.expanded], objScroll: dom.objList.scrollTop, itemsScroll: dom.items.scrollTop,
  } }).catch(() => {});
}

function clearSelection() {
  state.selected = null;
  state.detail = null;
  state.detailToken++;
  dom.detail.hidden = true;
  dom.hint.hidden = false;
  saveView();
}

function renderList() {
  const filtered = filterObjects(state.objects, dom.objSearch.value);
  if (!filtered.length) {
    showMessage(dom.objList, 'empty', { text: 'No objects found matching that filter' });
    return;
  }
  renderObjectList(dom.objList, filtered, state.selected?.objCode, (o) => selectObject(o));
}

function applyList(entry) {
  state.objects = objectsFrom(entry);
  if (state.selected && !state.objects.some((o) => o.objCode === state.selected.objCode)) clearSelection();
  renderList();
}

// The Fields tab shows the built-in fields plus the custom fields of the selected instance, one list sorted by name.
const entriesFor = (key) => (key === 'fields'
  ? mergeFields(tabEntries(state.detail, 'fields'), state.record, state.selected?.objCode)
  : tabEntries(state.detail, key));

// Window of this popup; unknown counts as incognito (lib/incognito.js).
const incognito = isIncognitoWindow(await chrome.windows.getCurrent().catch(() => null));
// Only the selected instance is held in memory; a change of instance replaces the record and drops the options.
async function loadRecord() {
  const id = incognito ? null : await instanceStore.getSelected(); // no custom fields in incognito
  state.optionsMem = new Map();
  state.instanceId = id;
  state.record = id ? (await fieldStore.get(id)) ?? null : null;
  const inst = id ? (await instanceStore.list()).find((i) => i.id === id) : null;
  state.instanceOrigin = inst ? makeInstance(inst.domain, inst.env)?.origin ?? null : null;
}

// Options load when a custom row is opened: from the stored cache, else through the worker (host access is granted there).
function loadFieldOptions(field) {
  const mem = state.optionsMem;
  const instanceId = state.instanceId;
  mem.set(field.id, { status: 'loading' });
  (async () => {
    let entry;
    try {
      const cached = await fieldStore.getOptions(instanceId, field.id);
      const inst = (await instanceStore.list()).find((i) => i.id === instanceId);
      const made = inst && makeInstance(inst.domain, inst.env);
      if (cached !== undefined) {
        entry = { status: 'ok', options: cached };
      } else if (!made || !state.apiVer) {
        entry = { status: 'error', reason: 'network' };
      } else {
        const r = await chrome.runtime.sendMessage({ type: 'inst-options', instanceId, origin: made.origin, version: state.apiVer, paramId: field.id });
        entry = r?.ok ? { status: 'ok', options: r.options } : { status: 'error', reason: r?.reason ?? 'network' };
      }
    } catch {
      entry = { status: 'error', reason: 'network' };
    }
    if (state.optionsMem !== mem) return;
    mem.set(field.id, entry);
    if (state.detail) {
      const top = dom.items.scrollTop;
      renderItemsView();
      dom.items.scrollTop = top;
    }
  })();
}

function customDetail(attrs) {
  const field = state.record && Object.hasOwn(state.record.fields, attrs.paramId) ? state.record.fields[attrs.paramId] : null;
  if (!field) return null;
  if (!state.optionsMem.has(field.id)) loadFieldOptions(field);
  return renderCustomDetail(describeCustomField(field), state.optionsMem.get(field.id), () => {
    state.optionsMem.delete(field.id);
    renderItemsView();
  }, (formId) => formBuilderUrl(state.instanceOrigin, formId));
}

function renderItemsView() {
  if (!state.detail) return;
  let entries = entriesFor(state.tab);
  // The button shows on the Fields tab when the object has custom fields; a hidden button never filters.
  const hasCustom = state.tab === 'fields' && entries.some(([, a]) => a?.custom);
  dom.fieldFilterRow.hidden = !hasCustom;
  dom.fieldFilter.textContent = FILTER_LABELS[state.fieldFilter];
  if (hasCustom) entries = applyFieldFilter(entries, state.fieldFilter);
  if (!entries.length) return showMessage(dom.items, 'empty', { text: 'No items' });
  const filtered = filterItems(entries, dom.tabSearch.value);
  if (!filtered.length) return showMessage(dom.items, 'empty', { text: 'No items match' });
  renderItems(dom.items, filtered, {
    expanded: state.expanded,
    onToggle: (name) => {
      if (!state.expanded.delete(name)) state.expanded.add(name);
      renderItemsView();
      saveView();
    },
    resolveCode: (code) => (code ? state.objects.find((o) => o.objCode.toLowerCase() === code.toLowerCase())?.objCode : undefined),
    onLink: (code) => {
      const target = state.objects.find((o) => o.objCode === code);
      if (target) selectObject(target);
    },
    visibleAttrs,
    customDetail,
  });
}

function renderTabsView() {
  dom.tabSearch.placeholder = dom.tabSearch.ariaLabel = searchPlaceholder(state.tab);
  const counts = Object.fromEntries(TABS.map((t) => [t.key, entriesFor(t.key).length]));
  renderTabs(dom.tabs, TABS, counts, state.tab, (key) => {
    state.tab = key;
    state.expanded.clear();
    saveView();
    renderTabsView();
    renderItemsView();
    dom.items.scrollTop = 0;
  });
}

function showDetail(obj, entry) {
  state.detail = entry.data;
  renderDetailHead(dom.detailHead, obj, entry.data);
  renderTabsView();
  renderItemsView();
}

function revealSelected() {
  const code = state.selected?.objCode;
  if (code && !filterObjects(state.objects, dom.objSearch.value).some((o) => o.objCode === code)) {
    dom.objSearch.value = '';
    renderList();
    saveView();
  }
  dom.objList.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
}

async function selectObject(obj, { tab = 'fields', tabSearch = '', expanded = [], itemsScroll = 0 } = {}) {
  const ver = state.ver;
  const token = ++state.detailToken;
  const current = () => token === state.detailToken && ver === state.ver;
  state.selected = obj;
  state.detail = null;
  state.tab = tab;
  state.expanded = new Set(expanded);
  dom.tabSearch.value = tabSearch;
  saveView();
  dom.items.replaceChildren();
  dom.items.scrollTop = 0;
  dom.hint.hidden = true;
  dom.detail.hidden = false;
  renderList();
  revealSelected();

  const cached = await cache.getDetail(HOST, ver, obj.objCode);
  if (!current()) return;
  if (cached) {
    showDetail(obj, cached);
    dom.items.scrollTop = itemsScroll;
    sync.checkDetail(HOST, ver, obj.objCode)
      .then((r) => { if (current() && r.changed) showDetail(obj, r.entry); })
      .catch(() => {});
    return;
  }
  renderDetailHead(dom.detailHead, obj, null);
  dom.tabs.replaceChildren();
  showMessage(dom.items, 'loading', { text: 'Loading details...' });
  try {
    const r = await sync.checkDetail(HOST, ver, obj.objCode);
    if (current()) { showDetail(obj, r.entry); dom.items.scrollTop = itemsScroll; }
  } catch {
    // Anything but a 200 with valid JSON: the web explorer shows nothing either.
    if (current()) showMessage(dom.items, 'empty', { text: 'No data available' });
  }
}

async function loadList(ver) {
  const token = ++state.listToken;
  const current = () => token === state.listToken;
  setNote('');
  // The worker prefetches from the cached list, so ask only after our own list check has finished.
  const requestPrefetch = () => {
    if (current()) chrome.runtime.sendMessage({ type: 'prefetch', version: ver }).catch(() => {});
  };
  const cached = await cache.getList(HOST, ver);
  if (cached) {
    applyList(cached);
    sync.checkList(HOST, ver)
      .then((r) => { if (current() && r.changed) applyList(r.entry); })
      .catch(() => { if (current()) setNote('Offline, showing cached data'); })
      .finally(requestPrefetch);
  } else {
    showMessage(dom.objList, 'loading', { text: 'Loading objects...' });
    try {
      const r = await sync.checkList(HOST, ver);
      if (current()) applyList(r.entry);
    } catch (err) {
      if (current()) {
        showMessage(dom.objList, 'error', {
          status: err instanceof ApiError ? err.status : null,
          url: err.url,
          onRetry: () => loadList(ver),
        });
      }
      return;
    }
  }
  requestPrefetch();
}

function fillVersions(options, selected) {
  dom.version.replaceChildren(...options.map((o) => {
    const opt = document.createElement('option');
    opt.value = o.value;
    opt.textContent = o.label;
    return opt;
  }));
  dom.version.value = selected;
  dom.version.disabled = false;
}

// Instance requests use the extension default version in the form 'v23.0' (null when unknown).
const setApiVersion = (options) => { state.apiVer = toApiVersion(defaultVersion(options)?.value); };
// The selected instance or its stored fields changed: reload the record and redraw the Fields tab.
async function onInstanceChange() {
  await loadRecord();
  if (state.detail) { renderTabsView(); renderItemsView(); }
}
const instances = initInstances({ dom, instanceStore, fieldStore, getVersion: () => state.apiVer, onChange: onInstanceChange, incognito });

let typedEarly = false; // user typed before the saved view was restored
dom.objSearch.addEventListener('input', () => { typedEarly = true; });

async function init() {
  dom.objSearch.focus(); // click icon, then type
  showMessage(dom.objList, 'loading', { text: 'Loading...' });
  const cachedVersions = await cache.getVersions(HOST);
  const options = cachedVersions?.data?.length
    ? cachedVersions.data
    : await loadVersions({ host: HOST, explorerUrl: EXPLORER_URL, fetchFn, cache });
  const { selectedVersion } = await chrome.storage.local.get('selectedVersion');
  state.ver = options.some((o) => o.value === selectedVersion) ? selectedVersion : defaultVersion(options).value;
  fillVersions(options, state.ver);
  setApiVersion(options);
  await instances.load().catch(() => {});
  await loadRecord();
  const { view } = await chrome.storage.local.get('view');
  const sameVersion = view?.ver === state.ver;
  if (sameVersion) state.fieldFilter = readFieldFilter(view);
  if (sameVersion && !typedEarly) {
    dom.objSearch.value = view.objSearch ?? '';
    dom.objSearch.select(); // the first keystroke replaces the restored text
  }
  await loadList(state.ver);
  const restore = sameVersion && state.objects.find((o) => o.objCode === view.objCode);
  if (restore) {
    await selectObject(restore, {
      tab: TABS.some((t) => t.key === view.tab) ? view.tab : 'fields',
      tabSearch: view.tabSearch ?? '',
      expanded: Array.isArray(view.expanded) ? view.expanded : [],
      itemsScroll: view.itemsScroll ?? 0,
    });
  }
  if (sameVersion) dom.objList.scrollTop = view.objScroll ?? 0;
  renderRefresh((await chrome.storage.local.get(STATUS_KEY))[STATUS_KEY]);
}

dom.version.addEventListener('change', async () => {
  state.ver = dom.version.value;
  await chrome.storage.local.set({ selectedVersion: state.ver });
  clearSelection();
  dom.objSearch.value = '';
  dom.tabSearch.value = '';
  saveView();
  await loadList(state.ver);
});

dom.objSearch.addEventListener('input', debounce(() => { renderList(); saveView(); }, 200));
dom.fieldFilter.addEventListener('click', () => { state.fieldFilter = nextFieldFilter(state.fieldFilter); renderItemsView(); saveView(); });
dom.tabSearch.addEventListener('input', debounce(() => { renderItemsView(); saveView(); }, 200));
dom.objList.addEventListener('scroll', debounce(saveView, 200));
dom.items.addEventListener('scroll', debounce(saveView, 200));

function setRefreshBusy(busy) {
  dom.refresh.disabled = busy;
  if (busy) {
    dom.refresh.setAttribute('aria-busy', 'true');
    dom.refresh.replaceChildren(Object.assign(document.createElement('span'), { className: 'spinner' }), 'Refreshing...');
  } else {
    dom.refresh.removeAttribute('aria-busy');
    dom.refresh.textContent = 'Refresh';
  }
}

async function reloadFromCache(ver) {
  const list = await cache.getList(HOST, ver);
  if (list && ver === state.ver) applyList(list);
  if (state.selected) {
    const detail = await cache.getDetail(HOST, ver, state.selected.objCode);
    if (detail && ver === state.ver) showDetail(state.selected, detail);
  }
}

// A refresh re-reads the explorer's version list. Follow it if our version was dropped.
async function syncVersionList() {
  const options = (await cache.getVersions(HOST))?.data;
  if (!options?.length) return;
  const keep = options.some((o) => o.value === state.ver);
  fillVersions(options, keep ? state.ver : defaultVersion(options).value);
  setApiVersion(options);
  if (keep) return;
  state.ver = dom.version.value;
  await chrome.storage.local.set({ selectedVersion: state.ver });
  clearSelection();
  dom.objSearch.value = '';
  dom.tabSearch.value = '';
  await loadList(state.ver);
}

// The refresh runs in the service worker; its status lives in storage (see lib/refreshJob.js).
async function renderRefresh(status) {
  const { busy, text } = describeStatus(status);
  setRefreshBusy(busy);
  if (busy || !status || status.seen) return;
  await chrome.storage.local.set({ [STATUS_KEY]: { ...status, seen: true } });
  if (status.state === 'done') await syncVersionList();
  if (status.version !== state.ver) return;
  if (status.state === 'done') await reloadFromCache(status.version);
  setNote(text);
}

dom.refresh.addEventListener('click', () => {
  setRefreshBusy(true);
  setNote('');
  const notStarted = () => {
    setRefreshBusy(false);
    setNote('Refresh did not start. Reload the extension on chrome://extensions and try again.');
  };
  // The worker acknowledges with { started: true }; an outdated worker does not answer.
  chrome.runtime.sendMessage({ type: 'refresh', version: state.ver })
    .then((resp) => { if (!resp?.started) notStarted(); })
    .catch(notStarted);
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STATUS_KEY]) renderRefresh(changes[STATUS_KEY].newValue);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  e.preventDefault();
  dom.objSearch.focus();
});

init().catch((err) => showMessage(dom.objList, 'error', { status: err.status ?? null, url: err.url, onRetry: init }));
