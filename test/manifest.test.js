import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const m = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));

test('permissions: storage is unlimited (instance fields), webNavigation reads the login window URL', () => {
  assert.deepEqual([...m.permissions].sort(), ['alarms', 'storage', 'unlimitedStorage', 'webNavigation']);
});

test('host_permissions stay narrow (v1 hosts)', () => {
  assert.deepEqual(m.host_permissions, [
    'https://api-cl01.my.workfront.com/*',
    'https://developersupport.workfront.com/*',
  ]);
});

test('instance hosts are requested at runtime, one origin at a time', () => {
  assert.deepEqual(m.optional_host_permissions, ['https://*.workfront.com/*']);
});

test('the side panel is gone', () => {
  assert.equal('side_panel' in m, false);
  assert.ok(!m.permissions.includes('sidePanel'));
});

test('minimum Chrome version is 127', () => {
  assert.equal(m.minimum_chrome_version, '127');
});

test('version is 2.0.0', () => {
  assert.equal(m.version, '2.0.0');
});
