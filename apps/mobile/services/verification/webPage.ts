// Opens the provider verification web page (docs/verification-foundation.md).
//
// The page runs in an in-app browser tab, which doesn't share the app's session.
// The app hands it over with a single-use code in the URL fragment; if the code
// can't be created, the page simply asks the provider to sign in.
import { Linking } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { auth } from '@/backend/main/src/config/firebase';

export const VERIFICATION_RETURN_URL = 'lazone://verification';

// Unset in production until the verification flow is ready: the entry stays hidden.
export function verificationPageUrl(): string | null {
  const configured = process.env.EXPO_PUBLIC_VERIFICATION_URL?.trim() ?? '';
  const allowed = __DEV__ ? /^https?:\/\/[^\s#?]+$/ : /^https:\/\/[^\s#?]+$/;
  return allowed.test(configured) ? configured : null;
}

async function createSignInCode(): Promise<string | null> {
  try {
    const create = httpsCallable<void, { code: string }>(getFunctions(auth.app, 'us-central1'), 'createWebSignInCode');
    return (await create()).data.code;
  } catch {
    return null;
  }
}

export async function openVerificationPage(): Promise<void> {
  const base = verificationPageUrl();
  if (!base) return;
  const code = await createSignInCode();
  const url = code ? `${base}#code=${encodeURIComponent(code)}` : base;
  try {
    // Ephemeral on iOS: no shared Safari cookies, so no "wants to use … to sign in"
    // prompt. The code signs the page in, so nothing needs to persist there.
    await WebBrowser.openAuthSessionAsync(url, VERIFICATION_RETURN_URL, { preferEphemeralSession: true });
  } catch {
    // No browser that supports in-app tabs: fall back to the browser app.
    await Linking.openURL(url);
  }
}
