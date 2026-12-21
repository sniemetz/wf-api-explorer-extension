# Instances (custom fields) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user add Workfront instances, pull their custom fields over the SSO browser session, and merge them into the Fields tab.

**Architecture:** Pure, dependency-injected modules in `extension/lib/` (node:test, no browser). The service worker owns login tracking and the field pull (survives popup close; status in storage, as `refreshJob.js`). A connect window (extension page) drives permission, login and validation. The popup adds an Instances view, a bottom row, and a merge step in the Fields tab. The spike code is replaced, not extended.

**Tech Stack:** Chrome MV3, ES modules, `node --test`, `chrome.storage.local` + `unlimitedStorage`.

**Spec:** `docs/instances-spec.md` (section numbers below refer to it).

## Global Constraints

- Origin regex (worker and window, not the page only): `^https://[a-z0-9-]+\.[a-z0-9-]+\.workfront\.com$`
- Requests: `fetch(url, { credentials: "include" })`. No tokens, keys or cookies stored (D1).
- API version = extension default (highest probed). One form everywhere: `/attask/api/{version}/...` where version is `v23.0` (no leading slash in the value).
- Probe: `GET {origin}/attask/api/{version}/param/count?isActive=true` (401 = not authed; 200 = `{"data":{"count":N}}`).
- Field query: spec sec 7 exact `fields=` list; `$$FIRST={n}&$$LIMIT=100`; pages run one after another; stop on a page with < 100 forms; no count call; progress text `page N`.
- Options: `GET {origin}/attask/api/{version}/param/{ID}?fields=parameterOptions:label,parameterOptions:value`; store only `label` and `value`.
- Storage keys: `instances`, `selectedInstance`, `instanceFields:{domain}.{env}`, `instanceOptions:{domain}.{env}:{paramId}` (one key per field). Write only when the content hash changes (`stableStringify` + `sha256`).
- Instance list shows `domain.env`. No user label.
- Never log response bodies or URL fragments.
- `minimum_chrome_version` 127. Permissions end state: `alarms`, `storage`, `unlimitedStorage`, `webNavigation` (kept; decided 2026-12-21). `sidePanel` and `side_panel` are removed.
- Do not reload-test in a browser: the user does UI checks. After any worker change the user reloads the extension.
- Baseline: `npm test` fails today only at `test/manifest.test.js` (spike permissions). Task 12 fixes it.

## Decisions (user, 2026-12-21)

1. Keep `webNavigation` for login tracking. No `tabs` permission, no Adobe host permission. Reason: proven by the spike. `tabs` and `webNavigation` show the same install warning. Spec sec 10 line "tabs.onUpdated" is superseded.
2. Options cache: one storage key per field, `instanceOptions:{domain}.{env}:{paramId}`. Clear on field refresh by listing keys with that prefix (`area.getKeys`, as `lib/cache.js` `evictExcept`).
3. Fields tab list is always sorted by name (case-insensitive), with or without an instance.
4. Execution: native (`superpowers:executing-plans`).

## Review Focus

- Instance with 0 forms or 0 fields: pull ends after one page, stores an empty record, UI shows "no data", no crash.
- Field on several forms with different `objTypes`: shows once per object type, once per list, not duplicated.
- Label `null` (descriptive text): list row and search use the name.
- Unknown display type or `lastUpdateDate` in an unexpected format: show the code / `-`, no throw.
- Session expires mid-pull (401 on page 3): pull ends `failed` with reason `auth`, old stored record stays untouched.
- Popup closed during a pull: worker finishes; reopened popup shows result from storage.
- Delete of the selected instance: selection falls back to none; Fields tab shows built-in only.

---

## File Structure

| File | Responsibility |
|---|---|
| `extension/lib/instance.js` | origin regex, `makeInstance`, `probeUrl`, version check |
| `extension/lib/instanceStore.js` | instance list + selected id in storage |
| `extension/lib/fieldPresentation.js` | display-type table, `parseWfDate` |
| `extension/lib/normalizeFields.js` | category pages -> `{fields, byObject}` |
| `extension/lib/instanceApi.js` | `probe`, `fetchFormsPage`, `fetchOptions` (credentials include, `AuthError`) |
| `extension/lib/fieldPull.js` | page loop + normalize + progress callback |
| `extension/lib/fieldStore.js` | field record, per-field options keys, hash-guarded write, remove |
| `extension/lib/fieldsJob.js` | worker job: pull -> store, status in storage (mirrors `refreshJob.js`) |
| `extension/lib/mergeFields.js` | built-in entries + custom record -> one sorted entry list |
| `extension/lib/connectFlow.js` | pure login-tracking decisions (probe/dedupe/cap) |
| `extension/background/connect.js` | worker side: windows, `webNavigation` listeners, messages, sender validation (replaces `spike.js`) |
| `extension/connect/connect.{html,js}` | connect window page (replaces `spike/`) |
| `extension/popup/instances.js` | Instances view + bottom row rendering |
| `extension/popup/render.js`, `popup.js`, `popup.html`, `popup.css` | wiring, badge, detail, options box |

---

### Task 1: Instance identity

**Files:**
- Create: `extension/lib/instance.js`; Test: `test/instance.test.js`

**Interfaces:**
- Produces: `ORIGIN_RE: RegExp`; `VERSION_RE = /^v\d+\.\d+$/`; `makeInstance(domain: string, env: string): {id, domain, env, origin} | null` (id = `domain.env`, lowercase, trimmed; null if origin invalid); `probeUrl(origin, version): string`.

- [ ] **Step 1: Failing tests:** `makeInstance(' Acme ', 'SB02')` -> `{id:'acme.sb02', domain:'acme', env:'sb02', origin:'https://acme.sb02.workfront.com'}`; `makeInstance('a.b','sb02')`, `makeInstance('acme','')`, `makeInstance('ac me','sb')` -> `null`; `probeUrl('https://a.b.workfront.com','v23.0')` -> `https://a.b.workfront.com/attask/api/v23.0/param/count?isActive=true`; `probeUrl` throws on `https://evil.com` and on version `23.0`.
- [ ] **Step 2:** `node --test test/instance.test.js` -> FAIL (module missing).
- [ ] **Step 3:** Implement per Interfaces.
- [ ] **Step 4:** run -> PASS.
- [ ] **Step 5:** commit `feat(instances): instance identity and probe url`.

### Task 2: Field presentation helpers

**Files:**
- Create: `extension/lib/fieldPresentation.js`; Test: `test/fieldPresentation.test.js`

**Interfaces:**
- Produces: `DISPLAY_TYPES: Record<string,string>` (one table, spec sec 8); `displayTypeName(code): string` (unknown code -> the code; null -> `-`); `parseWfDate(s): Date | null`.

- [ ] **Step 1: Failing tests:** `displayTypeName('SLCT')` = `Dropdown`; `'MULTEXTRNL'` = `External lookup (multiple)`; `'ZZZZ'` = `ZZZZ`; `parseWfDate('2026-10-05T14:18:20:908+0200').toISOString()` = `2026-10-05T12:18:20.908Z`; `parseWfDate('garbage')` and `null` -> `null`.
- [ ] **Step 2:** run -> FAIL. **Step 3:** implement (regex converts the third colon to `.` and `+0200` to `+02:00`, then `new Date`; reject `NaN`). Table values exactly from sec 8 (EXTRNL "External lookup", MULTEXTRNL "External lookup (multiple)", INTRNL "Internal lookup", MULTINTRNL "Internal lookup (multiple)", WFNATIVE "Workfront native field", WFPLANNING "Workfront planning", IMAGE "Image", UIEXTNSION "UI extension"). **Step 4:** PASS. **Step 5:** commit.

### Task 3: Instance store

**Files:**
- Create: `extension/lib/instanceStore.js`; Test: `test/instanceStore.test.js` (fake area as in `test/cache.test.js`, plus `remove`)

**Interfaces:**
- Consumes: Task 1 `makeInstance` shape.
- Produces: `createInstanceStore(area, { onRemove?: (id) => Promise<void> })` -> `{ list(): Promise<Instance[]>, add(inst): Promise<'added'|'exists'>, remove(id): Promise<void>, getSelected(): Promise<string|null>, setSelected(id|null): Promise<void> }`. Instance record = `{id, domain, env, fieldsFetchedAt: null, fieldsVersion: null}`; `patch(id, fields)` also exposed for the pull job.

- [ ] **Step 1: Failing tests:** add twice -> second returns `'exists'`, list length 1; `remove` calls `onRemove(id)` and clears `selectedInstance` only when it equals `id`; `getSelected` returns `null` when the stored id is not in the list (stale); `patch` merges fields.
- [ ] **Step 2:** FAIL. **Step 3:** implement over keys `instances`, `selectedInstance`. **Step 4:** PASS. **Step 5:** commit.

### Task 4: Normalize category pages

**Files:**
- Create: `extension/lib/normalizeFields.js`; Test: `test/normalizeFields.test.js`

**Interfaces:**
- Produces: `normalizeForms(forms: CategoryForm[]): { fields: Record<ID, Field>, byObject: Record<objCode, ID[]> }`.
  `Field = { id, name, label, displayType, dataType, definition, lastUpdate, forms: [{name, expression}], isActive }`. `definition` = `fieldDefinition` object as returned. Merge across forms into one `Field` (append to `forms`). `byObject[objType]` for every entry of the form's `objTypes`, IDs unique, sorted by field name.
- Input shape (from spec sec 7): `{name, catObjCode, objTypes:[...], categoryParameters:[{customExpression, parameter:{ID,name,label,displayType,dataType,isActive,lastUpdateDate,fieldDefinition}}]}`.

- [ ] **Step 1: Failing tests:** (a) one field on two forms (`objTypes` `['PROJ']` and `['TASK','OPTASK']`) -> one entry in `fields` with two `forms`, `byObject` has PROJ, TASK, OPTASK each listing the ID once; (b) same field twice on one form -> one ID per object; (c) `label:null` kept as `null`; (d) form without `categoryParameters` / empty `objTypes` -> no throw, no entries; (e) `isActive:false` fields dropped.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** commit.

### Task 5: Instance API and pull loop

**Files:**
- Create: `extension/lib/instanceApi.js`, `extension/lib/fieldPull.js`; Test: `test/instanceApi.test.js`, `test/fieldPull.test.js`

**Interfaces:**
- Consumes: `probeUrl` (Task 1), `normalizeForms` (Task 4), `ApiError` from `lib/api.js`.
- Produces:
  - `class AuthError extends Error` (HTTP 401).
  - `createInstanceApi(fetchFn)` -> `{ probe(origin, version): Promise<{status:number, count:number|null}>, fetchFormsPage(origin, version, first): Promise<CategoryForm[]>, fetchOptions(origin, version, id): Promise<{label,value}[]> }`. `fetchFn(url)` is called with `url` only; the worker passes a fetch that adds `credentials:'include'` and the timeout. `probe` never throws on non-200 (returns status); network error -> `{status:0, count:null}`. Other methods throw `AuthError` on 401, `ApiError` otherwise. `fetchOptions` drops `ID`/`objCode`.
  - `pullFields({ api, origin, version, pageSize = 100, onPage?: (n) => void }): Promise<{fields, byObject, pages}>`.
  - `categoryUrl(origin, version, first, limit)` exported for tests; must equal spec sec 7 `fields=` list.

- [ ] **Step 1: Failing tests (instanceApi):** `categoryUrl` contains `$$FIRST=0&$$LIMIT=100` and each of `categoryParameters:parameter:fieldDefinition:*`, `objTypes`; no `configurations`; no `parameterOptions`. `probe` 401 -> `{status:401,count:null}`; 200 body `{"data":{"count":7}}` -> `count 7`. `fetchFormsPage` 401 -> rejects `AuthError`. `fetchOptions` strips `ID`/`objCode` from options.
- [ ] **Step 2: Failing tests (fieldPull):** pages of 100, 100, 37 forms -> three calls with `first` 0, 100, 200, sequential (assert no overlap), `onPage` called with 1, 2, 3, `pages` 3; empty first page -> one call, empty result; `AuthError` on page 2 rejects (no partial result).
- [ ] **Step 3:** run both -> FAIL. **Step 4:** implement. **Step 5:** PASS. **Step 6:** commit.

### Task 6: Field store

**Files:**
- Create: `extension/lib/fieldStore.js`; Test: `test/fieldStore.test.js`

**Interfaces:**
- Consumes: `stableStringify`, `sha256` (`lib/hash.js`).
- Produces: `createFieldStore(area)` -> `{ get(id): Promise<Record|undefined>, save(id, {fields, byObject, version}, now): Promise<{changed:boolean}>, getOptions(id, paramId), setOptions(id, paramId, opts), clearOptions(id), remove(id) }`.
  Record = `{fields, byObject, fetchedAt, version, hash}`. `save`: when the hash of `{fields, byObject}` equals the stored one, only `fetchedAt` is rewritten (`changed:false`); otherwise the whole record is written and `clearOptions(id)` runs. `clearOptions` removes every key starting `instanceOptions:{id}:` (needs `area.getKeys`, fallback `Object.keys(await area.get(null))`). `remove` deletes the record and the options.

- [ ] **Step 1: Failing tests:** unchanged content -> `changed:false`, stored `fields` object identity untouched but `fetchedAt` updated; changed content clears options; key order variation does not change the hash; `getOptions` after `setOptions` returns the list; two fields cached, `clearOptions` removes both and leaves another instance's options and the record; `remove` empties record and options.
- [ ] **Step 2-5:** FAIL, implement, PASS, commit.

### Task 7: Merge

**Files:**
- Create: `extension/lib/mergeFields.js`; Test: `test/mergeFields.test.js`

**Interfaces:**
- Consumes: Task 6 record; `tabEntries(detail,'fields')` shape `[name, attrs][]`.
- Produces: `mergeFields(builtIn: [string, object][], record: Record|null, objCode: string): [string, object][]`. Custom entry = `[field.name, { label: field.label ?? field.name, custom: true, paramId: id }]`. Result always sorted by `name` (case-insensitive), also when `record` is null or has no entry for `objCode` (built-in only). Name clash: both kept (custom flagged).

- [ ] **Step 1: Failing tests:** merge sorts both; `label:null` -> label = name; clash keeps both; `record:null` returns the built-in entries sorted; unknown objCode -> built-in only, sorted. Plus: `filterItems(merged, 'wf')` finds a custom field by label and by name (uses `lib/filter.js` unchanged).
- [ ] **Step 2-5:** FAIL, implement, PASS, commit.

### Task 8: Login tracking logic

**Files:**
- Create: `extension/lib/connectFlow.js`; Test: `test/connectFlow.test.js`

**Interfaces:**
- Produces (events come from `chrome.webNavigation`; this module is event-agnostic):
  - `redact(url: string): string` (origin + path + query keys + hash marker; adobe hash path only; moved from `spike.js`, behavior kept).
  - `MAX_PROBES = 8`.
  - `decideNav(st: {origin, probes, lastProbeUrl}, url: string): { probe: boolean, key?: string }`: probe only on `https://experience.adobe.com` URL **with** hash, or on the instance origin with path not starting `/login`; skip when `redact(url)` equals `lastProbeUrl` or `probes >= MAX_PROBES`.
  - `afterProbe(status: number, onAdobe: boolean): 'authed' | 'wait'` (200 -> authed; anything else -> wait; no `/login` retry navigation, spec sec 10).

- [ ] **Step 1: Failing tests:** adobe URL without hash -> no probe; with hash -> probe; instance `/login` -> no probe; instance `/home` -> probe; same URL twice -> second no probe; 8 probes done -> no probe; `redact` drops query values and an `access_token=...` hash on non-adobe origins; `afterProbe(401,true)` = `wait`.
- [ ] **Step 2-5:** FAIL, implement, PASS, commit.

### Task 9: Worker connect module (replaces spike)

**Files:**
- Create: `extension/background/connect.js`; Modify: `extension/background/sw.js` (replace `handleSpikeMessage` import/use)
- Delete: `extension/background/spike.js`
- Test: `test/connectMessages.test.js` for the pure validator `validateConnectMessage(msg, sender, runtimeId)`, exported from `background/connect.js` with no `chrome` access at import time (guard `chrome.*` calls inside `registerConnect()`).

**Interfaces:**
- Consumes: Tasks 1, 5, 8.
- Produces message API (all `type` values prefixed `inst-`; every handler validates sender is an own extension page and `ORIGIN_RE`/`VERSION_RE`):
  - `inst-connect-open {origin, version}` -> opens the connect window (520x420 popup), stores `{windowId, parentWindowId}`.
  - `inst-probe {origin, version}` -> `{status, count}`.
  - `inst-login {origin, version, screenW, screenH}` -> opens login window (480 wide, 90% screen height, overlapping parent right edge by 60 px); sets `connectStatus` `authed|failed` in storage.
  - `inst-pull {instanceId, origin, version}` -> starts `fieldsJob` (Task 10); `{started:true}`.
- Window close of the connect window reopens the popup: focus parent, `chrome.action.openPopup`, up to 5 tries, 200 ms apart.
- Login tracking uses `chrome.webNavigation` `onCompleted`, `onReferenceFragmentUpdated`, `onHistoryStateUpdated` (top frame, login tab id only), serialized through one promise chain, `decideNav`/`afterProbe`.

- [ ] **Step 1: Failing tests:** `validateConnectMessage` rejects foreign sender, bad origin (`https://a.b.workfront.com.evil.com`, `http://...`), bad version; accepts good message.
- [ ] **Step 2:** FAIL. **Step 3:** implement validator, then port the spike flow (copy behavior from `spike.js` `openLogin`, `reopenPopup`, `windows.onRemoved`, `openConnect`), drop all `log()`/`spikeLog` storage and the retry navigation. **Step 4:** `npm test` -> PASS (manifest test still red until Task 12). **Step 5:** commit `feat(instances): worker connect flow replaces spike`.
- [ ] **Step 6 (user):** reload extension, run a connect against sb02; expected: same behavior as the spike.

### Task 10: Fields job

**Files:**
- Create: `extension/lib/fieldsJob.js`; Test: `test/fieldsJob.test.js`; Modify: `extension/background/sw.js` (register `inst-pull`)

**Interfaces:**
- Consumes: `pullFields`, `createFieldStore`, `createInstanceStore.patch`, `AuthError`.
- Produces: `createFieldsJob({ api, fieldStore, instanceStore, storage, now })` -> `{ start(instanceId, origin, version): Promise<void>, ready }`; status key `fieldsStatus` = `{state:'running'|'done'|'failed', instanceId, page?, reason?: 'auth'|'network'|'interrupted', fieldCount?, finishedAt, seen}`; `describeFieldsStatus(status): {busy:boolean, text:string}` (`Pulling custom fields, page 2`, etc.). One job at a time (second `start` returns the running promise). A `running` status found at startup becomes `failed/interrupted` (as `refreshJob.js`).

- [ ] **Step 1: Failing tests:** success writes record + patches instance `fieldsFetchedAt`/`fieldsVersion`, status `done` with `fieldCount`; `AuthError` -> `failed` reason `auth`, record untouched; network error -> reason `network`; progress writes `page` 1..n; stale `running` -> `interrupted`; `describeFieldsStatus` texts for each state.
- [ ] **Step 2-5:** FAIL, implement, PASS, commit.

### Task 11: Connect window page (replaces `spike/`)

**Files:**
- Create: `extension/connect/connect.html`, `extension/connect/connect.js`; Delete: `extension/spike/`

**Interfaces:**
- Consumes: Task 9 messages. Steps shown: Access permission -> Authentication -> Validation, per spec sec 4. Page reads `origin` and `version` from the query string and re-validates them with `ORIGIN_RE`/`VERSION_RE`.
- Behavior: port `spike/connect.js`, replace message types (`inst-probe`, `inst-login`), remove the spike wording, keep `Grant access`/`Retry`/`Close`. N = 0 shows "authenticated, but no custom fields available" and the page does not offer a pull. Success shows the instance name and count, then **Close**.

- [ ] **Step 1:** port files. **Step 2:** `node --check extension/connect/connect.js` -> no output. **Step 3:** commit.
- [ ] **Step 4 (user):** connect once with a valid session (skips login, D7) and once after logout; expected: both end on "is authenticated".

### Task 12: Manifest, spike removal, release items

**Files:**
- Modify: `extension/manifest.json`, `test/manifest.test.js`, `extension/popup/popup.html`, `docs/privacy.md`, `docs/store-submission.md`; Delete: `extension/popup/spike.js`, `extension/popup/spike-init.js`

**Interfaces:** none produced.

- [ ] **Step 1: Update `test/manifest.test.js`:** permissions equal `['alarms','storage','unlimitedStorage','webNavigation']`; `minimum_chrome_version` = `127`; `optional_host_permissions` = `['https://*.workfront.com/*']`; no `side_panel` key and no `sidePanel` permission; `host_permissions` unchanged (the two v1 hosts).
- [ ] **Step 2:** `npm test` -> manifest tests FAIL.
- [ ] **Step 3:** edit manifest; remove spike button and `#spike` panel and `spike-init.js` script from `popup.html`; delete the two spike popup files.
- [ ] **Step 4:** `npm test` -> all PASS; `grep -ri spike extension` -> no hits.
- [ ] **Step 5:** `docs/privacy.md`: the extension reads the user's Workfront session through the browser, stores no credentials, sends no data off device. `docs/store-submission.md`: list `unlimitedStorage`, optional host access, `webNavigation` (reads the login window's URL to detect login). Commit.

### Task 13: Popup, Instances view and bottom row

**Files:**
- Create: `extension/popup/instances.js`; Modify: `popup.html`, `popup.js`, `popup.css`, `render.js`

**Interfaces:**
- Consumes: `createInstanceStore`, `makeInstance`, `describeFieldsStatus`, messages `inst-connect-open`, `inst-pull`.
- Pure helper for the DELETE arm/disarm (testable): `createArmed(timeoutMs = 3000, setTimer, clearTimer)` -> `{ press(): 'armed'|'confirmed', state }` in `popup/instances.js`; Test: `test/armed.test.js` (first press -> `armed`, second within 3 s -> `confirmed`, after 3 s timer -> disarmed so the next press arms again).
- Header button label `Instances` / `Instances (N)`. Instances view: left list (`domain.env`), right data (domain, env, last fetch, field count), **NEW** (domain + env inputs, then `inst-connect-open`; popup closes), **DELETE** -> **Really?**. Delete calls `fieldStore.remove`, `chrome.permissions.remove({origins:[origin+'/*']})`, `instanceStore.remove`.
- Bottom row (only when >= 1 instance): instance `<select>` (writes `selectedInstance`), last fetch time or `no data`, **Get custom fields** button (disabled + spinner + `page N` while `fieldsStatus.state==='running'`; error text on failure, reason `auth` says "Session expired. Reconnect the instance.").

- [ ] **Step 1:** failing `armed` test. **Step 2:** FAIL. **Step 3:** implement helper. **Step 4:** PASS.
- [ ] **Step 5:** build view and row following the `refresh` button / `renderRefresh` pattern in `popup.js` (storage `onChanged` drives the status text).
- [ ] **Step 6:** commit. **Step 7 (user):** add, list, delete (3 s disarm), pull on sb02; expected: row shows the time, spinner with page numbers during the pull.

### Task 14: Popup, Fields tab merge, detail and lazy options

**Files:**
- Modify: `popup.js` (`renderItemsView`, selection reload on instance change), `render.js` (`renderItems`), `popup.css`

**Interfaces:**
- Consumes: `mergeFields`, `displayTypeName`, `parseWfDate`, `fieldStore.getOptions/setOptions`, `instanceApi.fetchOptions` (via message `inst-options {instanceId, origin, version, paramId}` handled in the worker so the fetch uses the granted host access; add handler + sender validation in `background/connect.js`).
- Behavior:
  - Fields tab only (`state.tab === 'fields'`): `entries = mergeFields(tabEntries(detail,'fields'), record, objCode)`; the record is read for the selected instance only and dropped when the selection changes (no previous instance data kept).
  - Row: badge `custom` before the label when `attrs.custom`; label left, name right (existing `copyName`).
  - Detail (click on a custom row), in order: Type (`displayTypeName` + data type), Options (heading with count; box of ~8 rows, scroll; spinner while loading; error + Retry on failure; cached per field), Expression per form (monospace scroll box), lookup URL + JSON path or `referenceField` from `definition`, Forms (names, count), Last modified (`parseWfDate`, `-` if null), Parameter ID small.
  - Options load only on opening the row; a second open reads the cache and sends no message.
- Test (pure part): extract `describeCustomField(field): {typeText, forms, lastModified, expressions}` into `lib/fieldPresentation.js`; Test in `test/fieldPresentation.test.js`: null `displayType` -> `-`; unknown code shown as code; two forms -> `forms` has 2 names.

- [ ] **Step 1:** failing `describeCustomField` tests. **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS.
- [ ] **Step 5:** wire merge, badge, detail, lazy options. **Step 6:** `npm test` all PASS. **Step 7:** commit.
- [ ] **Step 8 (user):** select an instance, open PROJ Fields, search a custom field by label and by name, open a dropdown field twice (second open has no spinner); expected per spec sec 8.

---

## Self-Review

- Spec coverage: sec 4 -> T8, T9, T11; sec 5 -> T3, T6, T13; sec 6 -> T13; sec 7 -> T4, T5, T10; sec 8 -> T2, T7, T14; sec 9 -> T6; sec 10 login/min Chrome -> T9, T12; sec 12 -> T12. D1-D7 covered (D4/D5 in T9/T11).
- Spec sec 10 "production login tracking" is superseded by Decision 1; spec updated.
- Spec sec 3 "Version form" resolved in Global Constraints (`v23.0`, no leading slash). The v1 code in `lib/versions.js` uses a leading slash; instance code builds its own URLs (no change to v1 code).
- Names checked across tasks: `makeInstance`, `probeUrl`, `normalizeForms`, `pullFields`, `createFieldStore`, `mergeFields`, `decideNav`, `afterProbe`, `createFieldsJob`, `describeFieldsStatus`, `describeCustomField`.
