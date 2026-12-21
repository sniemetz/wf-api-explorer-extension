// The popup runs in the normal process even inside an incognito window (spanning mode), so chrome.extension.inIncognitoContext is always false there.
// Read the flag from the browser window instead. Anything but an explicit false counts as incognito (fail closed).
export const isIncognitoWindow = (win) => win?.incognito !== false;
