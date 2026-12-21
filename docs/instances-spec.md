# Instances: custom fields from a Workfront instance (feature spec)

Status: draft. Branch `poll-instances`. Auth flow verified by spike on 2026-12-21. Field retrieval not yet specified.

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

Trigger: the user clicks NEW in the Instances view and enters domain and env. (Layout of the Instances view: section 6.)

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

Open: the retry navigation was never needed in the spike. Remove it if no tenant needs it.

## 5. Data and storage

- Instance record: `{ id, domain, env, label?, fieldsFetchedAt, fieldsVersion }`.
- Field cache key: `instanceFields:{domain}.{env}`. Separate from the `chrome.storage.local` keys of the metadata cache.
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
- Presentation of a custom field (to confirm): label, API name, lastModified, field type, options (dropdown, select, radio, check), expression (calculated fields, if the API returns it).

## 7. Open items

- Which API call returns custom fields, their form assignment and object type? Under investigation by the user.
- How to map a custom field to an object code (`PROJ`, `TASK`, ...) and to the Fields list.
- Does a field name clash with a built-in field name? How to mark the source.
- Does the instance list need a user label, or do domain and env suffice?
- Which version does the instance probe use: the cached highest version from the metadata probe, or the instance's own?
- Other tenants may land somewhere other than `experience.adobe.com`. Add a manual **Check again** fallback.
- Chrome version floor for `chrome.action.openPopup` (127) and `chrome.sidePanel` (114). Set `minimum_chrome_version`.

## 8. Release checklist (remove the spike)

- Delete `background/spike.js`, `popup/spike.js`, `popup/spike-init.js`, `spike/`, and the spike panel in `popup.html`.
- Remove the `sidePanel` permission and `side_panel` key. The side panel is not used.
- Decide on `webNavigation`. Alternative: `tabs.onUpdated` filtered by the login tab id.
- Update `test/manifest.test.js:8` (permission list assertion).
- Do not log response bodies or URL fragments.
- Validate the sender and the origin regex `^https://[a-z0-9-]+\.[a-z0-9-]+\.workfront\.com$` in the worker, not only in the page.
- Update `docs/privacy.md`: the extension reads the user's Workfront session through the browser and sends no data off device.
- Update the Chrome Web Store listing for the new permissions.

## 9. Spike history

- Spike code: branch `poll-instances`, commits up to e93c40e.
- Test panel: popup, **Spike** button. Connect window: `spike/connect.html`.
