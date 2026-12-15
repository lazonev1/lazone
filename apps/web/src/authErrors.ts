import type { MessageKey } from './i18n';

export function authErrorKey(error: unknown): MessageKey {
  const code = (error as { code?: string } | null)?.code ?? '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return 'errors.invalidCredentials';
    case 'auth/too-many-requests':
    case 'auth/quota-exceeded':
      return 'errors.tooManyRequests';
    case 'auth/invalid-phone-number':
    case 'auth/missing-phone-number':
      return 'errors.invalidPhone';
    case 'auth/invalid-verification-code':
    case 'auth/missing-verification-code':
      return 'errors.invalidCode';
    case 'auth/code-expired':
      return 'errors.codeExpired';
    case 'auth/network-request-failed':
    case 'unavailable':
      return 'errors.network';
    default:
      return 'errors.generic';
  }
}

// Benin by default: a number typed without a country code gets +229.
export function normalizePhone(input: string): string | null {
  const compact = input.replace(/[\s.\-()]/g, '');
  const international = compact.startsWith('+') ? compact : compact.startsWith('00') ? `+${compact.slice(2)}` : `+229${compact}`;
  return /^\+\d{8,15}$/.test(international) ? international : null;
}
