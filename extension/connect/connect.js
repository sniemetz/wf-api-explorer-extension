// Connect window: permission -> authentication -> validation for one Workfront instance (spec sec 4).
import { ORIGIN_RE, VERSION_RE } from '../lib/instance.js';
import { probeStatus, afterProbe } from '../lib/connectFlow.js';

const $ = (id) => document.getElementById(id);
const q = new URLSearchParams(location.search);
const origin = q.get('origin');
const version = q.get('version');

const ICON = { wait: '…', ok: '✓', bad: '✗', idle: '' };
function step(id, state, text) {
  const li = $(id);
  li.querySelector('.ico').textContent = ICON[state];
  li.className = state;
  if (text) li.querySelector('.t').textContent = text;
}
const show = (id, on) => { $(id).hidden = !on; };
const send = (m) => chrome.runtime.sendMessage({ ...m, origin, version });
const isAuthed = (r) => afterProbe(probeStatus(r ?? { status: 0, count: null })) === 'authed';

function fail(text) {
  $('msg').textContent = text;
  $('msg').className = 'bad';
  show('retry', true);
  show('close', true);
}

async function validate() {
  step('sVal', 'wait');
  const r = await send({ type: 'inst-probe' });
  if (isAuthed(r)) {
    step('sVal', 'ok', `Validation: active custom fields = ${r.count} (HTTP 200)`);
    const none = r.count === 0;
    const name = new URL(origin).hostname.replace(/\.workfront\.com$/, '');
    $('msg').textContent = none
      ? `${name} is authenticated, but no custom fields are available to this user.`
      : `${name} is authenticated.`;
    $('msg').className = none ? 'wait' : 'ok';
    show('close', true);
    show('retry', false);
    // The worker starts a pending pull when this window closes (spec v2 sec 5).
    send({ type: 'inst-connected', instanceId: name }).catch(() => {});
  } else {
    step('sVal', 'bad', `Validation failed (HTTP ${r?.status ?? '?'})`);
    fail('Authentication did not give API access.');
  }
}

async function startLogin() {
  step('sAuth', 'wait', 'Authentication: complete the login in the login window');
  const r = await send({ type: 'inst-login', screenW: screen.availWidth, screenH: screen.availHeight });
  if (!r?.ok) { step('sAuth', 'bad'); fail('Could not open the login window.'); }
}

async function ensurePermission() {
  const has = await chrome.permissions.contains({ origins: [`${origin}/*`] });
  if (has) { step('sPerm', 'ok', 'Access permission: granted'); return true; }
  step('sPerm', 'wait', 'Access permission: click "Grant access"');
  show('grant', true);
  return new Promise((resolve) => {
    // permissions.request needs a click inside this page.
    $('grant').onclick = async () => {
      const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
      show('grant', false);
      step('sPerm', granted ? 'ok' : 'bad', `Access permission: ${granted ? 'granted' : 'denied'}`);
      resolve(granted);
    };
  });
}

async function run() {
  $('msg').textContent = '';
  $('msg').className = '';
  show('retry', false);
  show('close', false);
  step('sAuth', 'idle', 'Authentication');
  step('sVal', 'idle', 'Validation (active custom fields)');
  if (!(await ensurePermission())) { fail('Access was not granted.'); return; }
  // Already authenticated? Then no login window is needed (spec D7).
  step('sAuth', 'wait', 'Authentication: checking session');
  if (isAuthed(await send({ type: 'inst-probe' }))) {
    step('sAuth', 'ok', 'Authentication: session found');
    await validate();
    return;
  }
  await startLogin();
}

chrome.storage.onChanged.addListener((c) => {
  const s = c.connectStatus?.newValue;
  if (!s) return;
  if (s.state === 'authed') { step('sAuth', 'ok', 'Authentication: login finished'); validate(); }
  if (s.state === 'failed') { step('sAuth', 'bad', 'Authentication failed'); fail(s.reason || 'Authentication failed.'); }
});

$('retry').onclick = () => run();
$('close').onclick = () => window.close();

if (!ORIGIN_RE.test(origin || '') || !VERSION_RE.test(version || '')) {
  $('msg').textContent = 'Invalid instance in URL.';
  $('msg').className = 'bad';
} else {
  $('inst').textContent = origin;
  run();
}
