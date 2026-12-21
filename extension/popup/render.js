export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);
  return node;
}

export function debounce(fn, ms = 200) {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
}

export function showMessage(container, kind, info = {}) {
  container.replaceChildren();
  if (kind === 'loading') {
    container.append(el('div', { class: 'msg', role: 'status' }, el('span', { class: 'spinner' }), info.text || 'Loading...'));
  } else if (kind === 'error') {
    const parts = [`Error: ${info.status ?? 'network'}`, info.url].filter(Boolean).join(' - ');
    container.append(
      el('div', { class: 'msg err', role: 'alert' }, el('div', { text: parts }),
        el('button', { type: 'button', text: 'Retry', onClick: info.onRetry })),
    );
  } else {
    container.append(el('div', { class: 'msg', text: info.text }));
  }
}

export function renderObjectList(container, objects, selectedCode, onSelect) {
  container.replaceChildren();
  for (const o of objects) {
    container.append(
      // The label selects the object; the API name is a separate button that copies it.
      el('div', {
        class: 'row', role: 'option',
        'aria-selected': String(o.objCode === selectedCode),
        'data-code': o.objCode,
      }, el('button', { type: 'button', class: 'pick', text: o.label, onClick: () => onSelect(o) }),
      copyName(o.objCode)),
    );
  }
}

const list = (v) => (Array.isArray(v) ? v.join(', ') : v == null ? '-' : String(v));

// Muted API name; clicking copies it to the clipboard and briefly says so.
// Only well-formed API identifiers reach the clipboard (names come from remote JSON; a name with
// newlines or shell syntax could otherwise be pasted into a terminal). All live v22 names match.
export const SAFE_NAME = /^[A-Za-z0-9_:.\-]{1,128}$/;

// Custom field names are free text set by instance admins. Allowlist: letters (any script), digits, space and _ : . -
// No shell metacharacters, quotes or control characters, no leading dash, no leading or trailing space. A name outside this set is not copied.
export const SAFE_CUSTOM_NAME = /^(?![\s-])(?!.*\s$)[\p{L}\p{N} _:.\-]{1,200}$/u;

// A muted button that shows `label` and copies `value` (when it passes `safe`), saying "Copied" for a second.
export function copyButton(label, value, { safe = SAFE_NAME, title = 'Click to copy' } = {}) {
  const btn = el('button', { type: 'button', class: 'copy', title, text: label });
  btn.addEventListener('click', async () => {
    const flash = (text) => { btn.textContent = text; setTimeout(() => { btn.textContent = label; }, 1000); };
    if (!safe.test(value)) return flash('Not copied');
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = label; }, 1000);
  });
  return btn;
}

export const copyName = (text, safe = SAFE_NAME) => copyButton(text, text, { safe });

export function renderDetailHead(container, obj, detail) {
  container.replaceChildren(
    el('div', { class: 'headline' }, el('strong', { text: detail?.label || obj.label }), copyName(obj.objCode)),
    ...(detail ? [
      el('div', { text: `Flags: ${list(detail.flags)}` }),
      el('div', { text: `Operations: ${list(detail.operations)}` }),
    ] : []),
  );
}

export function renderTabs(container, tabs, counts, active, onTab) {
  container.replaceChildren(...tabs.map((t) => el('button', {
    type: 'button', role: 'tab', 'aria-selected': String(t.key === active),
    onClick: () => onTab(t.key),
  }, `${t.label}${counts ? ` (${counts[t.key]})` : ''}`)));
}

function valueNode(key, value, resolveCode, onLink) {
  const linkCode = (key === 'typeObjCode' || key === 'targetTypeObjCode') ? resolveCode(value) : undefined;
  if (linkCode) {
    return el('button', { type: 'button', class: 'objlink', text: linkCode, onClick: () => onLink(linkCode) });
  }
  if (key === 'possibleValues' && Array.isArray(value)) {
    return el('div', {}, ...value.map((p) => el('div', { text: `${p.label} (${p.value})` })));
  }
  if (key === 'arguments' && Array.isArray(value)) {
    return el('div', {}, ...value.map((a) => el('div', { text: `${a.name} (${a.type})` })));
  }
  if (Array.isArray(value) && value.every((v) => typeof v !== 'object')) return document.createTextNode(list(value));
  if (value !== null && typeof value === 'object') return document.createTextNode(JSON.stringify(value));
  return document.createTextNode(String(value));
}

export function renderItems(container, entries, { expanded, onToggle, resolveCode, onLink, visibleAttrs, customDetail }) {
  container.replaceChildren(...entries.map(([name, attrs]) => {
    const open = expanded.has(name);
    // The label toggles the item; the API name is a separate button that copies it.
    const item = el('div', { class: 'item' },
      el('div', { class: 'itemhead' },
        el('button', { type: 'button', class: 'toggle', 'aria-expanded': String(open), onClick: () => onToggle(name) },
          ...(attrs.custom ? [el('span', { class: 'badge', text: 'custom' })] : []),
          el('strong', { class: 'pretty', text: attrs.label || name })),
        copyName(name, attrs.custom ? SAFE_CUSTOM_NAME : SAFE_NAME)),
    );
    if (open && attrs.custom) {
      const node = customDetail?.(attrs);
      if (node) item.append(node);
    } else if (open) {
      const shown = visibleAttrs(attrs);
      if (!shown.length) {
        item.append(el('div', { class: 'attrs-empty', text: 'No details in metadata' }));
      } else {
        const dl = el('dl', { class: 'attrs' });
        for (const [k, v] of shown) dl.append(el('dt', { text: `${k}:` }), el('dd', {}, valueNode(k, v, resolveCode, onLink)));
        item.append(dl);
      }
    }
    return item;
  }));
}
