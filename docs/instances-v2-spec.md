# Instances v2.0.0: connection status, save without connect, None (change spec)

Status: approved, 2026-12-21. Branch `poll-instances`. Builds on `docs/instances-spec.md`. This file wins where the two differ (sections 4 and 6 of the v1 spec).

## 1. Goal

- Show whether each instance is connected.
- Let the user save an instance without connecting.
- Connect on demand when the user pulls fields.
- Let the user show no custom fields (None).

## 2. Decisions

| # | Decision | Basis |
|---|---|---|
| V1 | "Connected" is decided by a live probe (`param/count`), not by a stored result. | User decision (option A). |
| V2 | A probe result is cached 60 s per instance, in popup memory only. Each popup open probes the selected instance once. | User decision (option A, 2026-12-21). |
| V3 | After a successful connect started by **Get custom fields**, the worker pulls the fields automatically. | User decision (option A). |
| V4 | Fallback selection is None. A first Save does not select the new instance. Deleting the selected instance selects None. | User decision (option A). |
| V5 | Version is 2.0.0. | User request. `manifest.json` is already changed, uncommitted. |

## 3. Connection status

- States: `checking` (grey), `connected` (green), `not connected` (red).
- `connected`: probe returns HTTP 200. The host permission exists.
- `not connected`: no host permission, probe is not 200, or the request fails. One state, no reason shown in the dot.
- Probe events (one request each, through the worker, which holds host access):
  - Popup opens: selected instance.
  - Dropdown selection changes: new instance.
  - Instances view: the user clicks another instance.
  - No probe when the cached result is younger than 60 s. The cache lives in popup memory and is lost when the popup closes, so each popup open probes once.
  - No probe for None.
- A connect or a pull that finishes sets the status. It does not send an extra probe.
- A failed pull because of HTTP 401 sets `not connected`.
- Status is held in popup memory only. Nothing is stored. No background polling.
- Each dot has a text alternative: tooltip and `aria-label` ("Connected", "Not connected", "Checking"). Colour is not the only signal. (My call.)

## 4. Instances view

- Buttons: **New**, **Delete** (was NEW, DELETE). **Delete** still changes to **Really?** and disarms after 3 s.
- The dot sits before **Reconnect**. It shows the status of the instance in view (not the selected one).
- New-instance form: **Save** and **Cancel** (was Connect and Cancel).
  - **Save** validates domain and env as today. On success it stores the instance and returns to the instance in view. It asks for no permission and opens no window.
  - Duplicate or invalid input: show the existing error text.
  - The saved instance shows a red dot until the user connects.
- **Reconnect** opens the connect window (v1 section 4).
- **Get custom fields** (added 2026-12-21, user decision) sits after **Reconnect** and acts on the instance in view, not the selected one. It behaves like the bottom-row button: connected, it pulls; not connected, it connects first and then pulls (V3).
- Button states in the pane:
  - Connected: **Reconnect** disabled, **Get custom fields** enabled.
  - Not connected: both enabled.
  - Probe running (grey dot): both disabled.
  - A pull running: **Get custom fields** disabled.
- The pull progress and result show under the buttons, for the instance they belong to. The bottom row shows them as before.
- None does not appear in the Instances view. It is not an instance.

## 5. Bottom row

- Order: instance dropdown, dot, last pull time, **Get custom fields**.
- The dot shows the status of the selected instance. For None, show no dot.
- Dropdown entries: **None** first, then the instances.
- The row stays hidden when no instance exists (as today).
- **Get custom fields**:
  - Connected: pull as today.
  - Not connected: start the connect flow (v1 section 4), then pull automatically (V3).
  - Connect failed, or the user closed the window: no pull. The dot is red.
  - None selected: button disabled. Last pull text is empty.
- The popup closes during the connect flow and reopens at the end (v1 D4, D5). The reopened popup shows the pull progress or result from the existing fields status.
- Pull intent (the "pull after connect" request):
  - It belongs to one connect attempt for one instance.
  - It is dropped when the attempt ends in failure or close, and after 10 minutes at most (10 minutes: user decision, 2026-12-21).
  - **Reconnect** never creates a pull intent. It connects only.
  - Where the intent is held is a plan decision.

## 6. None

- None is stored as no `selectedInstance` key. This equals "nothing stored" because the fallback is None (section 7). (Corrected 2026-12-21: the first draft asked for a separate stored value. It is not needed.)
- None selected: the Fields tab shows built-in fields only. No custom field and no badge. No custom data stays in memory (v1 section 8, one instance at a time).
- The choice persists across popup opens.
- Stored fields of instances are not deleted when the user picks None.

## 7. Selection rules (replaces the first-instance fallback in `instances.js`)

- Nothing stored: None.
- Upgrade from 1.x: a stored selected instance stays selected.
- First Save: the instance is not selected.
- Delete of the selected instance: select None.
- Delete of another instance: selection unchanged.

## 8. Out of scope

- Reasons for "not connected" in the dot.
- Background polling of status.
- Storing status.
- Changes to the connect window, the field pull, the merge or the cache.

## 9. Impact and tests

- `popup/instances.js`: form buttons, labels, dots, selection rules, **Get custom fields** branch.
- `popup/popup.html` and `popup.css`: dot element and style, labels.
- `lib/instanceStore.js`: None value in `selectedInstance`.
- Worker: a status probe message and a "connect then pull" path. This path needs a handoff of the pending pull across the popup close. Detail is for the plan.
- New lib code gets tests first: selection rules, probe cache (60 s), None handling.
- `test/manifest.test.js`: check that it expects 2.0.0.
- Update `docs/spec.md` pointer, `docs/privacy.md` (no change expected: no new permission), release notes.

## 10. Incognito (added 2026-12-21, user decision A2)

- Reason: the worker and all extension pages send requests with the normal profile's cookies. An incognito login cannot serve the extension, so an incognito popup would show the normal profile's status and could log the wrong account in. (Test on 2026-12-21: an incognito popup's `fetch` to an instance used the normal profile's session.)
- Detection: `chrome.windows.getCurrent().incognito` of the popup's window. `chrome.extension.inIncognitoContext` is always false in `spanning` mode and is not used. An unknown window state counts as incognito (fail closed).
- In an incognito popup:
  - The **Instances** button and the bottom row are hidden.
  - The Fields tab shows built-in fields only, as in 1.x. Stored custom fields are not merged.
  - No probe, connect or pull runs.
- Chrome profiles are the way to use a second login (own cookies, own storage). Out of scope: `incognito: "split"` (empty storage every incognito session).

## 11. Open items

- None.
