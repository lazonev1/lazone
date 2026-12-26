// Whether this tab was opened by the mobile app (docs/verification-foundation.md).
//
// The app opens the page with `#code=…`. handoff.ts clears that fragment at startup,
// so the tab is marked in sessionStorage, which lasts for the tab's lifetime and
// survives reloads. firebase.ts reads this before auth starts: Android's in-app
// tabs share the browser's storage, so sessions in those tabs stay out of it.
const APP_TAB_KEY = 'lazone.appTab';

function detectAppTab(): boolean {
  const hasCode = new URLSearchParams(window.location.hash.slice(1)).has('code');
  try {
    if (hasCode) sessionStorage.setItem(APP_TAB_KEY, '1');
    return hasCode || sessionStorage.getItem(APP_TAB_KEY) === '1';
  } catch {
    // Storage blocked: still keep a tab opened with a code out of shared storage.
    return hasCode;
  }
}

export const isAppTab = detectAppTab();
