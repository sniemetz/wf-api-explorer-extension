import { el, copyButton } from './render.js';

const SVG = 'http://www.w3.org/2000/svg';
// "Open in new window" icon: a box with an arrow leaving the top right corner. Drawn as SVG so it does not depend on a font.
function openIcon() {
  const svg = document.createElementNS(SVG, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', width: '12', height: '12', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M9 2h5v5M14 2L7 9M12 10v3.5a.5.5 0 0 1-.5.5h-8a.5.5 0 0 1-.5-.5v-8a.5.5 0 0 1 .5-.5H6');
  svg.append(path);
  return svg;
}

const REASON = { auth: 'Session expired. Reconnect the instance.', network: 'Could not load the options.' };

function formList(forms, formUrl) {
  if (!forms.length) return '-';
  return el('ul', { class: 'forms' }, ...forms.map((f) => {
    const url = formUrl(f.id);
    // The name copies the form ID; the icon opens the form in the form builder.
    const name = f.id ? copyButton(f.name, f.id, { title: 'Click to copy the form ID' }) : f.name;
    const link = url ? el('a', {
      class: 'open', href: url, target: '_blank', rel: 'noopener noreferrer',
      title: `Open "${f.name}" in Workfront`, 'aria-label': `Open form ${f.name} in Workfront`,
    }, openIcon()) : null;
    return el('li', {}, name, ...(link ? [' ', link] : []));
  }));
}

// opt: undefined | { status: 'loading' } | { status: 'ok', options } | { status: 'error', reason }
function optionsNode(opt, onRetry) {
  if (!opt || opt.status === 'loading') return el('div', { class: 'optbox' }, el('span', { class: 'spinner' }), 'Loading options...');
  if (opt.status === 'error') {
    return el('div', { class: 'optbox err' }, `${REASON[opt.reason] ?? REASON.network} `, el('button', { type: 'button', text: 'Retry', onClick: onRetry }));
  }
  return el('div', { class: 'optbox' }, ...opt.options.map((o) => el('div', { class: 'opt', text: o.value === o.label ? String(o.label) : `${o.label} (${o.value})` })));
}

// Detail of one custom field, in the order of spec sec 8. Pure rendering: the caller owns the options state.
// formUrl(id) -> link to the form in Workfront, or null (no link).
export function renderCustomDetail(info, opt, onRetry, formUrl = () => null) {
  const dl = el('dl', { class: 'attrs' });
  const add = (label, node) => dl.append(el('dt', { text: `${label}:` }), el('dd', {}, node));
  add('Type', info.typeText);
  const loaded = opt?.status === 'ok';
  // A field without options shows no Options row once the load has finished.
  if (!(loaded && opt.options.length === 0)) add(loaded ? `Options (${opt.options.length})` : 'Options', optionsNode(opt, onRetry));
  for (const { form, expression } of info.expressions) add(`Expression (${form})`, el('pre', { class: 'expr', text: expression }));
  for (const [key, value] of info.definition) add(key, value);
  add(`Forms (${info.forms.length})`, formList(info.forms, formUrl));
  add('Last modified', info.lastModified ? info.lastModified.toLocaleString() : '-');
  dl.append(el('dt', { class: 'small', text: 'Parameter ID:' }), el('dd', { class: 'small' }, copyButton(info.id, info.id, { title: 'Click to copy the parameter ID' })));
  return dl;
}
