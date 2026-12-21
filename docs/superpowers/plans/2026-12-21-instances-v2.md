# Instances v2.0.0 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a live connection dot, save-without-connect, connect-then-pull from **Get custom fields**, and a None instance choice.

**Architecture:** Two new pure modules in `extension/lib/` (probe cache and dot labels; pull intent), tested with `node --test`. The worker keeps the pull intent in `chrome.storage.session` and starts the pull when the connect window closes after a successful connect. The popup (`instances.js`) gets the UI changes. No DOM tests exist in this project: the user does UI checks.

**Tech Stack:** Chrome MV3, ES modules, `node --test`.

**Spec:** `docs/instances-v2-spec.md` (section numbers below refer to it). Builds on `docs/instances-spec.md` and the code on branch `poll-instances`.

## Global Constraints

- Probe: `GET {origin}/attask/api/{version}/param/count?isActive=true` through worker message `inst-probe`. Connected = `afterProbe(probeStatus(r)) === 'authed'` (`lib/connectFlow.js`) and the host permission exists.
- Probe cache: 60 000 ms per instance, popup memory only. Pull intent expiry: 600 000 ms.
- Status states: `checking` (grey), `connected` (green), `disconnected` (red). No background polling. Nothing stored for status.
- Labels: **New**, **Delete**, **Really?**, **Save**, **Cancel**, **Reconnect**, **Get custom fields**, dropdown entry **None**.
- Dropdown order: **None** first, then instances. None = no `selectedInstance` key; dropdown value `''`.
- Fallback selection: None. First Save does not select. Deleting the selected instance selects None.
- Dots carry a text alternative (`title` and `aria-label`): "Connected", "Not connected", "Checking".
- Version 2.0.0. No new permission. Do not log URLs with fragments or response bodies.
- Worker message validation stays strict: own extension pages only, origin and version regex, `instanceId` equal to the origin host.

## Review Focus

- Pull intent older than 10 minutes must not start a pull (Task 2 test).
- Connect success for instance B must not release an intent made for instance A (Task 2 test).
- A probe that throws must show red and must not be cached (Task 1 test).
- Two simultaneous status checks for one instance send one probe (Task 1 test).
- A `pull` connect message whose `instanceId` does not match the origin is rejected (Task 3 test).
- Saving an instance that exists already shows an error and keeps the list unchanged (Task 5, manual check).
- Instance deleted while its pull intent waits: no pull starts (Task 3, manual check).

---

### Task 1: Probe cache and dot labels

**Files:**
- Create: `extension/lib/connStatus.js`
- Test: `test/connStatus.test.js`

**Interfaces:**
- Produces:
  - `export const TTL_MS = 60_000`
  - `export function createStatusCache({ check, now = Date.now, ttl = TTL_MS })` returns `{ peek(id), get(inst), set(id, connected) }`
    - `check(inst) -> Promise<boolean>`. `inst` is any object with `id`.
    - `peek(id) -> 'connected' | 'disconnected' | null`. `null` when nothing is cached or the entry is older than `ttl`.
    - `get(inst) -> Promise<'connected' | 'disconnected'>`. Fresh entry: no `check` call. Same id in flight: same promise. A `check` that throws gives `'disconnected'` and stores nothing.
    - `set(id, connected: boolean) -> void`. Stores with `now()`.
  - `export function dotInfo(state) -> { cls: string, label: string }`. `'connected'` gives `{ cls: 'dot connected', label: 'Connected' }`, `'disconnected'` gives `{ cls: 'dot disconnected', label: 'Not connected' }`, anything else gives `{ cls: 'dot checking', label: 'Checking' }`.

- [ ] **Step 1: Write the failing tests** in `test/connStatus.test.js` (fake clock `let t = 0; now = () => t`):
  - `get` calls `check` once and returns `'connected'` for `true`. A second `get` at `t = 59_999` does not call `check`. At `t = 60_001` it calls `check` again.
  - `peek` returns `null` before the first `get`, `'connected'` after, `null` at `t = 60_001`.
  - Two `get` calls without awaiting the first send one `check` (use a `check` that counts calls and resolves on a later tick).
  - `check` throws: `get` returns `'disconnected'`, `peek` returns `null`, and the next `get` calls `check` again.
  - `set('a.b', false)` makes `peek('a.b')` return `'disconnected'`.
  - `dotInfo` returns the three objects above; `dotInfo(undefined)` is the checking object.
- [ ] **Step 2: Run** `node --test test/connStatus.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `createStatusCache` and `dotInfo` in `extension/lib/connStatus.js`. Keep a `Map` of `id -> { connected, at }` and a `Map` of in-flight promises.
- [ ] **Step 4: Run** `node --test test/connStatus.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(instances): probe cache and dot labels`

### Task 2: Pull intent

**Files:**
- Create: `extension/lib/pullIntent.js`
- Test: `test/pullIntent.test.js`

**Interfaces:**
- Produces:
  - `export const INTENT_KEY = 'pullIntent'`, `export const INTENT_TTL_MS = 600_000`
  - `export function createPullIntent(storage, { now = Date.now, ttl = INTENT_TTL_MS } = {})`. `storage` has `get(key)`, `set(obj)`, `remove(key)` (same shape as `chrome.storage`; copy the `fakeStorage` helper from `test/instanceStore.test.js`).
  - Returns `{ set(intent), markConnected(instanceId), take(), clear() }`:
    - `set({ instanceId, origin, version }) -> Promise<void>`. Replaces any earlier intent. Stores `at: now()` and `connected: false`.
    - `markConnected(instanceId) -> Promise<boolean>`. `true` only when an intent exists for that id and is younger than `ttl`. Then it stores `connected: true`.
    - `take() -> Promise<{ instanceId, origin, version } | null>`. Always removes the stored intent. Returns it only when `connected` is true and younger than `ttl`.
    - `clear() -> Promise<void>`.

- [ ] **Step 1: Write the failing tests** in `test/pullIntent.test.js`:
  - `take` after `set` without `markConnected` returns `null` (connect did not succeed).
  - `set`, `markConnected('a.b')`, `take` returns `{ instanceId: 'a.b', origin, version }` and a second `take` returns `null`.
  - `markConnected('c.d')` after `set` for `a.b` returns `false`, and `take` returns `null`.
  - Expired: `set` at `t = 0`, `markConnected` at `t = 600_001` returns `false`. And `set`, `markConnected` at `t = 1`, `take` at `t = 600_001` returns `null`.
  - A second `set` replaces the first (`take` after `markConnected` of the second id returns the second).
  - `clear` then `take` returns `null`.
- [ ] **Step 2: Run** `node --test test/pullIntent.test.js`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `createPullIntent` in `extension/lib/pullIntent.js`. Store one object under `INTENT_KEY`.
- [ ] **Step 4: Run** `node --test test/pullIntent.test.js`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(instances): pull intent for connect-then-pull`

### Task 3: Worker wiring and message validation

**Files:**
- Modify: `extension/background/connect.js` (`TYPES`, `validateConnectMessage`, `registerConnect`, `own` handlers, connect-window branch of `chrome.windows.onRemoved`)
- Modify: `extension/background/sw.js` (build the intent, pass `pullIntent` and `startPull`)
- Test: `test/connectMessages.test.js`

**Interfaces:**
- Consumes: `createPullIntent` (Task 2), `fieldsJob.start(instanceId, origin, version)`, `instanceStore.list()`.
- Produces:
  - New message type `inst-connected`: `{ type, instanceId, origin, version }`. It needs `instanceId` equal to the origin host, like `inst-pull`.
  - `inst-connect-open` gets optional `pull: true` plus `instanceId`. With `pull === true`, `instanceId` must equal the origin host. Without `pull`, `instanceId` is ignored.
  - `registerConnect({ api, handlers, pullIntent, startPull })`. `startPull({ instanceId, origin, version }) -> Promise<void>`.

- [ ] **Step 1: Write the failing tests** in `test/connectMessages.test.js` (`good` base is `https://a.b.workfront.com`, host `a.b`):
  - `inst-connect-open` with `pull: true, instanceId: 'a.b'` is accepted. With `instanceId: 'x.y'` or missing it is rejected. Without `pull` and without `instanceId` it is still accepted.
  - `inst-connected` with `instanceId: 'a.b'` is accepted. With `'x.y'` or missing it is rejected.
- [ ] **Step 2: Run** `node --test test/connectMessages.test.js`. Expected: FAIL on the new cases.
- [ ] **Step 3: Implement validation** in `validateConnectMessage`: add `'inst-connected'` to `TYPES`. Extend the `INST_ID_RE` host check to `inst-connected` and to `inst-connect-open` when `msg.pull === true`.
- [ ] **Step 4: Run** `node --test test/connectMessages.test.js`. Expected: PASS.
- [ ] **Step 5: Implement worker behaviour** in `connect.js`:
  - `own['inst-connect-open']`: before `openConnect`, call `pullIntent.set({ instanceId, origin, version })` when `m.pull === true`, else `pullIntent.clear()`.
  - `own['inst-connected']`: `pullIntent.markConnected(m.instanceId)`, respond `{ ok: true }`.
  - In the `onRemoved` branch for the connect window, before `reopenPopup`: `const intent = await pullIntent.take(); if (intent) await startPull(intent).catch(() => {});`.
- [ ] **Step 6: Implement `sw.js` wiring**: `createPullIntent(chrome.storage.session)`. `startPull` runs `fieldsJob.start(...)` only when `instanceStore.list()` still holds `instanceId` (instance deleted while the intent waited: no pull). Log failures with the existing `log('fields pull')`.
- [ ] **Step 7: Run** `npm test`. Expected: all PASS.
- [ ] **Step 8: Commit** `feat(instances): worker starts the pull after a successful connect`

### Task 4: Connect window reports success

**Files:**
- Modify: `extension/connect/connect.js` (function `validate`)

**Interfaces:**
- Consumes: message `inst-connected` (Task 3). `send` already adds `origin` and `version`.

- [ ] **Step 1: Implement**: in `validate()`, in the authed branch (after the success text is set), call `send({ type: 'inst-connected', instanceId })` where `instanceId` is the origin host without `.workfront.com` (same expression as `name` in that function). Ignore errors.
- [ ] **Step 2: Run** `npm test`. Expected: PASS (no test touches the window).
- [ ] **Step 3: Commit** `feat(instances): connect window reports success to the worker`

### Task 5: Save without connect, labels, None, selection rules

**Files:**
- Modify: `extension/popup/popup.html` (button labels `New`, `Delete`)
- Modify: `extension/popup/instances.js` (`load`, `renderBottom`, `renderView`, `renderForm`, `connect`, the `instSelect` change handler)
- Test: `test/instanceStore.test.js`

**Interfaces:**
- Consumes: `instanceStore.add(inst) -> 'added' | 'exists'`, `getSelected() -> id | null`, `setSelected(id | null)`.
- Produces: `connect(inst, { pull = false, instanceId } = {})` in `instances.js` (replaces `connect(inst, isNew)`). It sends `inst-connect-open` with `pull` and `instanceId` when `pull` is true, then closes the popup. It no longer adds the instance.

- [ ] **Step 1: Write characterization tests** in `test/instanceStore.test.js` (they pin spec section 7 and should PASS at once):
  - `add` on an empty store leaves `getSelected()` at `null`.
  - After `setSelected(A.id)`, `remove(A.id)` gives `getSelected() === null`.
  - After `setSelected(A.id)`, `remove(B.id)` keeps `getSelected() === A.id`.
  - `setSelected(null)` gives `getSelected() === null`.
- [ ] **Step 2: Run** `node --test test/instanceStore.test.js`. Expected: PASS. If a test fails, fix `instanceStore.js` (not the test).
- [ ] **Step 3: Implement labels**: `popup.html` buttons read `New` and `Delete`. In `renderView`, the idle label is `Delete` (armed stays `Really?`).
- [ ] **Step 4: Implement selection rules** in `instances.js`:
  - `load()`: remove the block that picks `st.list[0]` when nothing is selected. `st.viewId` falls back to `st.selected ?? st.list[0]?.id ?? null`.
  - `renderBottom()`: first option `el('option', { value: '', text: 'None' })`, then the instances. `dom.instSelect.value = st.selected ?? ''`. `instPull.disabled` stays true when `chosen()` is undefined. `instFetched` is empty for None.
  - `instSelect` change handler: `st.selected = dom.instSelect.value || null`, then `setSelected(st.selected)` (null removes the key), `renderBottom()`, `onChange()`.
- [ ] **Step 5: Implement Save**: in `renderForm`, the first button reads `Save`. Its handler `go` validates with `makeInstance`; invalid input keeps the existing error. Then `instanceStore.add(inst)`. Result `'exists'` sets `st.formError = 'This instance already exists.'` and redraws the form (this text is my call). Result `'added'` sets `st.viewId = inst.id`, `st.form = null`, `st.formError = ''`, then `await load()`. No `setSelected`, no `connect`, no permission request.
- [ ] **Step 6: Refactor `connect`** to the signature above. Reconnect calls `connect(inst)`. Remove the `isNew` branch.
- [ ] **Step 7: Run** `npm test`. Expected: PASS.
- [ ] **Step 8: Manual check (user)**: reload the extension. New, Save: instance listed, not selected, no window opens. Save the same instance again: error text, list unchanged. Dropdown shows None first; choosing None removes custom fields from the Fields tab and survives a popup reopen. Delete the selected instance: dropdown shows None.
- [ ] **Step 9: Commit** `feat(instances): save without connecting, None entry, fallback selection is None`

### Task 6: Connection dots and connect-then-pull

**Files:**
- Modify: `extension/popup/popup.html` (dot element after the dropdown label)
- Modify: `extension/popup/popup.css` (`.dot` rules)
- Modify: `extension/popup/instances.js` (status cache, dots, `instPull` handler, `renderStatus`)

**Interfaces:**
- Consumes: `createStatusCache`, `dotInfo` (Task 1); `probeStatus`, `afterProbe` from `../lib/connectFlow.js`; `connect(inst, { pull, instanceId })` (Task 5).
- Produces: `dom.instDot` (new `<span id="instDot" class="dot checking" hidden>` right after the `<label>` that holds `instSelect`). `dom` is built in `popup.js` line 33: add `instDot: $('instDot')`.

- [ ] **Step 1: Implement CSS**: `.dot` is a 10 px round inline block, `.dot.connected` green, `.dot.disconnected` red, `.dot.checking` grey. Use colour variables already in `popup.css` if they exist, else plain hex values. A text label is always present via `title` and `aria-label`.
- [ ] **Step 2: Implement the check**: in `initInstances`, create `const status = createStatusCache({ check })`. `check(inst)`: `false` when `getVersion()` is null; `false` when `chrome.permissions.contains({ origins: [`${originOf(inst)}/*`] })` is false; else `r = await chrome.runtime.sendMessage({ type: 'inst-probe', origin, version })` and return `afterProbe(probeStatus(r ?? { status: 0, count: null })) === 'authed'`.
- [ ] **Step 3: Implement the dot helper** `dot(id)` in `instances.js`: returns an element made from `dotInfo(status.peek(id) ?? 'checking')` with `title` and `aria-label` set to the label. Use it in `renderRight` before **Reconnect** (instance in view). In `renderBottom`, fill `dom.instDot` the same way and set `hidden` when no instance is selected (None).
- [ ] **Step 4: Implement the probe events**: `ensure(inst)` calls `status.get(inst).then(() => { if still relevant, render the dots })`. "Still relevant" means the instance is still `st.selected` or `st.viewId`. Call `ensure` for the selected instance at the end of `load()`, in the `instSelect` change handler, and when the user clicks an instance in the list. Never call it for None.
- [ ] **Step 5: Implement the **Get custom fields** branch** in the `instPull` handler:
  - `const state = await status.get(inst)`.
  - `'connected'`: send `inst-pull` as today (remove the old `permissions.contains` check: `check` covers it).
  - `'disconnected'`: `connect(inst, { pull: true, instanceId: inst.id })`. Its popup close is expected.
  - Version unknown: keep the existing message path in `connect` (formError / status text).
- [ ] **Step 6: Update status from pull results** in `renderStatus`: when `status.state === 'done'` call `status.set(instanceId, true)`; when `failed` with `reason === 'auth'` call `status.set(instanceId, false)`; then redraw the dots.
- [ ] **Step 7: Run** `npm test`. Expected: PASS.
- [ ] **Step 8: Manual check (user)**: reload the extension. Popup open: grey dot, then green for a connected instance, red for a saved-only instance. Hover shows the text. None: no dot. Click **Get custom fields** on the red instance: connect window opens, after login it closes, the popup reopens with a running or finished pull and a green dot. Click **Reconnect** instead: no pull starts. Close the connect window without finishing: no pull. Wait over 10 minutes after starting a connect, then finish it: no pull. Delete the instance during a pending connect, then finish it: no pull, no error.
- [ ] **Step 9: Commit** `feat(instances): connection dots, connect then pull`

### Task 7: Version and docs

**Files:**
- Modify: `extension/manifest.json` (already `2.0.0`, uncommitted: commit it)
- Modify: `test/manifest.test.js`
- Modify: `docs/spec.md` (line 350 pointer), `docs/instances-spec.md` (status line)

- [ ] **Step 1: Write the failing test** in `test/manifest.test.js`: `test('version is 2.0.0', () => assert.equal(m.version, '2.0.0'))`. It passes at once because the manifest is already changed. Confirm `permissions` test still lists the same four.
- [ ] **Step 2: Update docs**: in `docs/spec.md` line 350 add "v2 changes: `docs/instances-v2-spec.md`". In `docs/instances-spec.md`, add under the status line: "Sections 4 and 6 are changed by `docs/instances-v2-spec.md` (labels, Save, dots, None)."
- [ ] **Step 3: Check `docs/privacy.md`**: no new permission and no new stored data (status is memory-only, the pull intent is in `chrome.storage.session` and holds no credentials). Add one sentence for the intent only if the file lists stored items.
- [ ] **Step 4: Run** `npm test`. Expected: all PASS.
- [ ] **Step 5: Commit** `chore: version 2.0.0; docs for instances v2`
