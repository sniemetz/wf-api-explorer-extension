# Privacy Policy: Workfront API Explorer

Effective date: 2026-11-18

Workfront API Explorer is a Chrome extension that shows Workfront API object metadata (fields, references, collections, search and actions).

## What I collect
Nothing. The extension does not collect, record or transmit any personal data or browsing data to me or to any third party. It has no analytics, no tracking and no accounts. It does not read the content of the pages you visit.

## What the extension stores on your device
Everything below stays in your browser (`chrome.storage.local`) and is never sent anywhere:
- Cached Workfront API metadata (schema information for objects, for up to 10 API versions).
- Your selected API version.
- The state of the popup so it reopens where you left off: selected object, tab, search text, expanded items and scroll position.
- The status of the last manual refresh.
- If you add a Workfront instance: the instance name (`domain.env`) and the custom fields you pull from it (names, labels, types, expressions and dropdown options). This data comes from your own Workfront instance. It is stored apart from the API metadata and is deleted when you delete the instance.
- While you connect an instance to pull its fields: a short note of which instance to pull from (instance name and API version). It lives in session storage, expires after 10 minutes, and is deleted when the connect finishes or the browser closes.

Removing the extension deletes all of this.

## Network requests
The extension makes read-only requests to:
- `https://api-cl01.my.workfront.com`: public API metadata endpoints.
- `https://developersupport.workfront.com`: the API Explorer page, to learn which API versions exist.

These requests contain no personal data and no credentials.

If you add a Workfront instance, the extension also makes read-only requests to that instance (`https://{domain}.{env}.workfront.com`). You grant access to each instance in a browser prompt. These requests use your existing Workfront login session in the browser: the browser sends its session cookie with them. The extension reads the answers and keeps them on your device. It does not read, copy or store your password, cookies or tokens. The extension has the `webNavigation` permission to see when the login window it opened finishes the login. It looks at the address of that window only.

As with any web request, the servers can see your IP address. The extension sends nothing to any other party and uses no third-party services.

## Remote code
None. All code ships inside the extension package.

## Changes
If this policy changes, the new version will be published at this location with an updated effective date.

## Contact
Sven Niemetz, sniemetz@gmail.com, or open an issue at https://github.com/sniemetz/wf-api-explorer-extension/issues
