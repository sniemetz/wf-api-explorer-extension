# Instances: custom fields from a Workfront instance (feature spec)

Status: draft. Branch `poll-instances`. Auth flow verified by spike on 2026-12-21. Field retrieval and display specified 2026-12-21.

Sections 4 and 6 are changed by `docs/instances-v2-spec.md` (labels, Save, connection dots, None).

## 1. Goal

- Let the user add a Workfront instance (`{domain}.{env}.workfront.com`).
- Fetch the custom fields of that instance.
- Merge them into the Fields tab of the matching object.
- Search them like built-in fields.

## 2. Decisions

| # | Decision | Basis |
|---|---|---|
| D1 | Auth is the Adobe SSO browser session. No OAuth key or secret. The extension stores none. | User decision. Verified by spike. |
| D2 | Requests use `fetch` with `credentials: "include"`. | Spike: works from the extension with the host permission. |
| D3 | Host access is `optional_host_permissions: https://*.workfront.com/*`. The extension requests the permission for one instance origin at a time. | User decision (option B). |
| D4 | The connect flow runs in a dedicated extension window, not in the toolbar popup. | Spike: the permission prompt and the login window close the toolbar popup. The window stays open. |
| D5 | Closing the connect window reopens the toolbar popup. | Spike: `chrome.action.openPopup()` works after the parent window is focused. |
| D6 | Fetched fields are stored apart from the API metadata cache, keyed by instance. | User decision. |
| D7 | If the session is valid when the connect window opens, the login step is skipped. | User decision. |

## 3. Verified facts (spike, instance `ecxioaustriagmbhpartner.sb02`)

- Probe (from 2026-12-21, build 9): `GET https://{domain}.{env}.workfront.com/attask/api/v22.0/param/count?isActive=true`.
  - Not authenticated: HTTP 401, JSON body, `AuthenticationException`.
  - Authenticated: HTTP 200, `{"data":{"count":N}}`. N is the number of active custom fields (parameters) the user can see.
  - N = 0: authenticated, but the user has no access to custom fields, or the instance has none. Show this state. Do not fetch fields.
  - Spike results before build 9 used `proj/count`. That call proved the session works. It does not prove access to fields.
- Version form in the spike URL: `v23.0`. The v1 code uses `/v23.0` (leading slash). Use one form in production.
- Login: open `https://{domain}.{env}.workfront.com/login` in a window.
- SSO chain seen: `auth.services.adobe.com`, `federatedid-na1.services.adobe.com`, Duo (`*.duosecurity.com`), `adobeid-na1.services.adobe.com/ims/fromSusi`.
- The window does not return to `*.workfront.com`. It ends on `https://experience.adobe.com/#/@{orgId}@AdobeOrg/so:{domain}-{Sandbox}/workfront/home/workspaces`.
- On that landing the session cookie for the instance already works. One probe returned 200. No second `/login` visit is needed.
- The hash holds the domain and a sandbox name (for example `Sandbox2`). It does not hold the env code (`sb02`). Do not use it to identify the instance.
- The landing page is a single-page app. The hash can be set before or after load. Listen to fragment and history events as well as `onCompleted`.
- The permission prompt closes the toolbar popup. The permission is granted anyway.
- `chrome.permissions.request` needs a click inside an extension page. A click in the popup does not carry over to a new window.
- `chrome.action.openPopup({windowId})` fails with "inactive window" unless the window has focus. Call `chrome.windows.update(id, {focused:true})` first. Retry up to 5 times, 200 ms apart.

## 4. Connect flow

Trigger: the user clicks NEW in the Instances view and enters domain and env. (Layout of the Instances view: section 6. Display rules: section 8.)

1. The popup asks the service worker to open the connect window, then closes.
2. The worker records the connect window and the parent browser window.
3. The window checks `chrome.permissions.contains` for the instance origin.
   - Missing: show **Grant access**. The click calls `chrome.permissions.request`.
   - Denied: show failure with **Retry** and **Close**.
4. The window probes `param/count?isActive=true` through the worker.
   - 200: skip to step 7.
   - Other: continue.
5. The worker opens the login window.
   - Size: 480 px wide, 90% of screen height.
   - Position: overlaps the right edge of the browser window.
6. The worker watches the login tab.
   - Probe on each top-frame landing on `experience.adobe.com` (with hash) and on the instance origin outside `/login`.
   - Dedupe by redacted URL. Maximum 8 probes per attempt.
   - 200: close the login window, set status `authed`.
   - 401 on the Adobe landing: navigate the tab to `{origin}/login` once. A second 401 sets status `failed`.
   - The user closes the login window: status `failed`.
7. The window probes again and shows `{instance} is authenticated` and the active custom field count (HTTP 200). Count 0 shows "authenticated, but no custom fields available".
8. Failure shows the reason and **Retry**. Retry restarts at step 3.
9. Success shows **Close**. Any close of the connect window reopens the toolbar popup.

The retry navigation was never needed in the spike. Remove it in the production build (decision log).

## 5. Data and storage

- Instance record: `{ id, domain, env, fieldsFetchedAt, fieldsVersion }`.
- Field cache: see section 9. Separate from the metadata cache keys.
- No credentials, tokens or cookies are stored.
- Instance list lives in `chrome.storage.local`.
- Deleting an instance deletes its field cache. The extension cannot revoke the host permission for other uses, so call `chrome.permissions.remove` for that origin.

## 6. UI

- Header: **Instances** button. Label is `Instances (N)` when N instances exist.
- Instances view: left pane lists instances. Right pane shows instance data (domain, env, last fetch, field count).
  - Below the list: **NEW** and **DELETE**.
  - DELETE changes to **Really?** and disarms after 3 seconds.
- Main view, when at least one instance exists, one row below the two panes:
  - Instance dropdown.
  - Time of the last field fetch, or `no data`.
  - **Get custom fields** button.
- Fields tab: custom fields merge into the list of the matching object. Search covers them like built-in fields.
- Presentation: see section 8.

## 7. Field retrieval

Request (one page; version = the extension default, highest probed version):

```
GET {origin}/attask/api/{version}/category/search
  ?fields=ID,name,catObjCode,objTypes,
categoryParameters:customExpression,
categoryParameters:parameter:name,
categoryParameters:parameter:ID,
categoryParameters:parameter:displayType,
categoryParameters:parameter:dataType,
categoryParameters:parameter:isActive,
categoryParameters:parameter:label,
categoryParameters:parameter:lastUpdateDate,
categoryParameters:parameter:fieldDefinition:*
  &$$FIRST={n}&$$LIMIT={page}
```

(One line in the real request, comma separated, no spaces. Options are not requested here: they load lazily, see below.)

- Why forms: a field is discoverable only when it is on a form. The API enforces this.
- Always page. A plain call returns 100 forms at most (observed: 100 forms in a 2.7 MB result on one instance). Page size 100 forms (about 1 MB per call without options; the largest instance seen needs 6 calls). Run pages one after the other (existing low-parallelism pace). Stop when a page returns fewer than 100 forms. No count call. The progress text shows "page N".
- `configurations` is always empty. Do not request it.
- The API returns `ID` and `objCode` inside every option even when only `label` and `value` are requested. They cannot be skipped. Drop them when storing.
- Options load lazily, per field, when the user opens the detail view:
  `GET {origin}/attask/api/{version}/param/{ID}?fields=parameterOptions:label,parameterOptions:value`
  (the user's form was `?fields=parameterOptions:*`; use the narrower list if the API accepts it).
  - Option `value` equals `label` in 90% of rows. Keep `value`; it differs in 10%.
  - Show a spinner in the options box while the options download. Show an error with a retry link on 401 or network failure.
  - Cache the options per field after the first load. Later opens read the cache, with no request.
  - The bottom row shows when the field list was last pulled. The user can refresh when it is too old. There is no refetch on every open.
  - A refresh of the field list clears the options cache of that instance.
  - Options are not searchable.
- `lastUpdateDate` format: `2026-10-05T14:18:20:908+0200` (colon before the milliseconds). Parse with a custom function.
- Results by instance size (measured):

| Instance | Forms | Form-field rows | Distinct fields | Raw size |
|---|---|---|---|---|
| Test (sb02) | 63 | 468 | 376 | 0.2 MB |
| Medium | 100 (cut off) | 2,966 | 1,439 | 2.7 MB |
| Large | 509 | 13,476 | 6,365 | 13.3 MB |

- Size drivers in the large file: options 8.1 MB (61%), expressions 1.1 MB, field payload repeated for fields on several forms 7.9 MB (up to 35 forms per field).
- With lazy options the large instance pull is 5.2 MB instead of 13.3 MB.
- Possible later reduction (not in the first build):
  - Two passes: forms with field IDs and expressions (2.4 MB), then the distinct fields from `param/search` (1.7 MB without options, 3.8 MB with). Total 4.1 to 6.2 MB. Needs a test that `param/search` returns only fields on forms.

## 8. Display, merge and selection

- Row: label on the far left, field name (the "API name") on the far right. Custom fields show the name as `DE:{name}` (changed 2026-12-21; the earlier "no `DE:` prefix" decision is superseded). A badge before the label marks a custom field.
- Copy on click: the API name copies `DE:{name}`; the parameter ID copies the ID; a form name copies the form ID.
- Null label (descriptive text fields): show the name in the label position.
- Sort: one list, always sorted by name (case-insensitive), with or without an instance. Custom fields sit among the built-in fields. The sort key is the name without `DE:`.
- Search matches label and name of custom fields as it does for built-in fields.
- Merge key: `objTypes`. A field shows under every object type of every form it is on. `catObjCode` is not used.
- The dropdown selects one instance. The Fields tab shows built-in fields plus the custom fields of the selected instance only. A change of instance replaces the custom fields. No data from the previous instance stays in memory.
- Detail view (click on a row), in this order:
  - Type: friendly name plus data type.
  - Options (loaded on open): scrolling box with a fixed height (about 8 rows), option count in the heading. Largest seen: 259 options.
  - Expression per form: scrolling monospace box. Longest seen: 20,699 characters.
  - Lookup URL and JSON path (external lookups). `referenceField` (native fields).
  - Forms: count in the heading, one bullet per form, each with an open icon (`↗`) that links to `https://{domain}.{env}.workfront.com/form-builder/{form ID}` in a new tab. No icon when the form ID is missing. Forms are told apart by ID (name only when there is no ID).
  - Last modified.
  - Parameter ID, small.
- Display types seen (friendly names accepted 2026-12-21; keep them in one lookup table so a change is one edit):
  - `TEXT` Text, `TXTA` Text area, `SLCT` Dropdown, `MULT` Multi-select, `RDIO` Radio, `CHCK` Checkbox, `CALC` Calculated, `TYAH` Typeahead, `DTXT` Descriptive text, `RICH` Rich text.
  - `EXTRNL` and `MULTEXTRNL`: external lookup, single and multiple
  - `INTRNL` and `MULTINTRNL`: internal lookup, single and multiple (seen in the large instance)
  - `WFNATIVE` Workfront native field, `WFPLANNING`, `IMAGE`, `UIEXTNSION` (UI extension).
- Data types seen: `TEXT`, `NMBR`, `DATE`, `DTTM`, `CURC`, `RICH`, `HTML`, `JSON`, `WIDGET`.
- Show a spinner during any download: the field pull (with page progress) and the options load.
- Show an unknown display type as its code.
- Name clash with a built-in field: badge only. Field names are unique per ID inside one instance (checked on all three data sets).

## 9. Storage

- Normalized record per instance, key `instanceFields:{domain}.{env}`:
  - `fields`: by parameter ID, with label, name, display type, data type, field definition, last modified, and `forms: [{name, expression}]`.
  - `byObject`: object code to list of parameter IDs.
  - `fetchedAt`, `version`.
- Size when normalized, without options: about 1.5 MB for the large instance (6,365 fields; estimate from 1.7 MB raw). With options it would be 2.5 MB. Raw bulk pull was 13.3 MB.
- Write only when the content hash changes (same rule as the metadata cache).
- Options cache: one key per field, `instanceOptions:{domain}.{env}:{paramId}` (decided 2026-12-21). Refresh clears by key prefix.
- The selected instance ID is stored once. The Fields tab reads only that instance's record.
- Quota: `chrome.storage.local` allows about 10 MB (to verify), shared with the v1 cache. v1 cache on disk: about 1.2 MB (store build) and 2.8 MB (dev build with spike data). The on-disk size includes database overhead.
- One large instance fits. Several large instances do not. Options:
  - A. Keep `chrome.storage.local`, add the `unlimitedStorage` permission.
  - B. Use IndexedDB for instance fields only. The v1 cache stays where it is.
- Decision: A, `unlimitedStorage` (2026-12-21). Revisit with IndexedDB if several large instances or tens of MB appear.

## 10. Decision log (2026-12-21)

- A form's `objTypes` decides where a field shows. Confirmed.
- No `DE:` prefix in the display. Confirmed, then reversed 2026-12-21: custom fields show `DE:{name}`.
- One name-sorted list with a badge for custom fields. Confirmed.
- Name clash handling: badge only. Confirmed.
- Field query: the revised query, `configurations` dropped. Confirmed.
- Version: the extension default. Confirmed.
- Always page. Page size 100, stop on a short page, no count call, progress shows "page N". Decided 2026-12-21 (user delegated the page size).
- Duplicate field payload: no two-pass pull in the first build. Closed 2026-12-21 (user: not needed).
- Display type names: the table in section 8 is accepted. Closed 2026-12-21.
- Storage: normalized record, write on hash change. Confirmed.
- Options load lazily per field in the detail view (`param/{ID}`), with a spinner while loading. Cached per field after the first load. A refresh of the field list clears the options cache of that instance. Decided 2026-12-21.
- Storage: `chrome.storage.local` with the `unlimitedStorage` permission. Decided 2026-12-21.
- Instance list shows `domain.env`. No user label.
- Auth: remove the `/login` retry navigation. Keep both landing triggers (`experience.adobe.com` and the instance origin outside `/login`). No extra "Check again" button.
- Production login tracking: keep `webNavigation` (decided 2026-12-21; proven by the spike; `tabs` shows the same install warning and would need verification for the `experience.adobe.com` landing).
- `minimum_chrome_version`: 127.
- Fields tab filter (decided 2026-12-26, replaces the v2.0.1 "[custom] only" checkbox):
  - One cycle button before the search box. Order: All (default) > Standard > Custom > All.
  - The label shows the current state, not the next one.
  - Standard = non-custom fields only. Standard and Custom never overlap.
  - The button shows only if the selected object has custom fields (same rule as v2.0.1).
  - State persists in `view`, global across objects. Stored `customOnly` true maps to Custom, false to All.
  - A hidden button never filters (the filter applies only when the button shows).
  - Every Workfront object has standard fields (user statement, 2026-12-26). Standard is never empty, so no special empty message. The existing "No items match" message covers search results.
  - Rejected: 3-segment toggle, dropdown.
- Bottom-row field count (decided 2026-12-27, fixes a stale count after switching the instance dropdown):
  - Root cause: `paintStatus()` filled the bottom row with the last status text and ignored `instanceId`, so a count from instance 1 stayed visible for instance 2.
  - Fix, option 3 (both): the bottom row shows the transient status (progress, errors) only when `status.instanceId` is the selected instance. Otherwise it shows the stored count of the selected instance (`fieldStore.get(id)`, `Object.keys(fields).length`).
  - No stored record (never pulled) or no selected instance: the line is empty.
  - Pure function `bottomStatus({ status, selectedId, storedCount })` in `lib/fieldsJob.js`, covered by tests in `test/fieldsJob.test.js`.
  - Rejected: hide on mismatch only (count blank for other instances), stored count only (loses progress and errors).

## 11. Open items

- None. All items closed on 2026-12-21. Next step: build the production code.

## 12. Release checklist (remove the spike)

- Delete `background/spike.js`, `popup/spike.js`, `popup/spike-init.js`, `spike/`, and the spike panel in `popup.html`.
- Remove the `sidePanel` permission and `side_panel` key. The side panel is not used.
- Keep `webNavigation` (decided 2026-12-21).
- Update `test/manifest.test.js:8` (permission list assertion).
- Do not log response bodies or URL fragments.
- Validate the sender and the origin regex `^https://[a-z0-9-]+\.[a-z0-9-]+\.workfront\.com$` in the worker, not only in the page.
- Update `docs/privacy.md`: the extension reads the user's Workfront session through the browser and sends no data off device.
- Update the Chrome Web Store listing for the new permissions (`unlimitedStorage`, optional host access).
- Add `unlimitedStorage` to the manifest permissions and to `test/manifest.test.js`.

## 13. Spike history

- Spike code: branch `poll-instances`, commits up to e93c40e.
- Test panel: popup, **Spike** button. Connect window: `spike/connect.html`.
