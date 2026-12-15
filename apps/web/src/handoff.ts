// Sign-in handoff from the mobile app (docs/verification-foundation.md).
//
// The app opens this page as `https://…/#code=…`. Fragments are never sent to
// servers or put in referrers. The code is read once, at startup, and removed
// from the address bar before anything renders.
import { signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebase';

const OPENED_FROM_APP_KEY = 'lazone.openedFromApp';
export const APP_RETURN_URL = 'lazone://verification';

function readAndClearCode(): string | null {
  const hash = window.location.hash;
  if (!hash) return null;
  const code = new URLSearchParams(hash.slice(1)).get('code');
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return code;
}

const handoffCode = readAndClearCode();
if (handoffCode) sessionStorage.setItem(OPENED_FROM_APP_KEY, '1');

export function openedFromApp(): boolean {
  return sessionStorage.getItem(OPENED_FROM_APP_KEY) === '1';
}

export function hasHandoffCode(): boolean {
  return handoffCode !== null;
}

let redemption: Promise<boolean> | null = null;

// Signs in as the app's account. Resolves false when the code is used, expired or
// unknown; the page then shows the normal sign-in. Runs at most once per load.
export function redeemHandoffCode(): Promise<boolean> {
  if (!handoffCode) return Promise.resolve(false);
  redemption ??= (async () => {
    try {
      const redeem = httpsCallable<{ code: string }, { token: string }>(functions, 'redeemWebSignInCode');
      const { data } = await redeem({ code: handoffCode });
      await signInWithCustomToken(auth, data.token);
      return true;
    } catch {
      return false;
    }
  })();
  return redemption;
}
