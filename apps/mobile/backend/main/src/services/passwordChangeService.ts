import {
  type Auth, type PasswordValidationStatus, EmailAuthProvider,
  reauthenticateWithCredential, updatePassword, validatePassword,
} from 'firebase/auth';

export type PasswordChangeErrorKey = 'required' | 'mismatch' | 'samePassword' | 'unsupported'
  | 'sessionChanged' | 'wrongPassword' | 'network' | 'tooManyRequests' | 'policy' | 'busy' | 'unavailable';
export type PolicyViolation = { key: 'minLength' | 'maxLength' | 'lowercase' | 'uppercase' | 'number' | 'symbol'; count?: number };

export function passwordChangeInputError(current: string, next: string, confirmation: string): PasswordChangeErrorKey | null {
  // Passwords are opaque: do not trim spaces or normalize characters.
  if (!current || !next || !confirmation) return 'required';
  if (next !== confirmation) return 'mismatch';
  if (current === next) return 'samePassword';
  return null;
}

export function passwordPolicyViolations(status: PasswordValidationStatus): PolicyViolation[] {
  const options = status.passwordPolicy.customStrengthOptions;
  const result: PolicyViolation[] = [];
  if (status.meetsMinPasswordLength === false) result.push({ key: 'minLength', count: options.minPasswordLength });
  if (status.meetsMaxPasswordLength === false) result.push({ key: 'maxLength', count: options.maxPasswordLength });
  if (status.containsLowercaseLetter === false) result.push({ key: 'lowercase' });
  if (status.containsUppercaseLetter === false) result.push({ key: 'uppercase' });
  if (status.containsNumericCharacter === false) result.push({ key: 'number' });
  if (status.containsNonAlphanumericCharacter === false) result.push({ key: 'symbol' });
  return result;
}

function failure(key: PasswordChangeErrorKey, violations?: PolicyViolation[]) {
  return Object.assign(new Error('Password change failed'), { code: `lazone/password-change/${key}`, violations });
}

export function passwordChangeErrorKey(error: unknown): PasswordChangeErrorKey {
  const code = (error as { code?: string } | null)?.code;
  if (code?.startsWith('lazone/password-change/')) {
    const key = code.slice('lazone/password-change/'.length);
    if (['required', 'mismatch', 'samePassword', 'unsupported', 'sessionChanged', 'policy', 'busy'].includes(key)) return key as PasswordChangeErrorKey;
  }
  if (['auth/wrong-password', 'auth/invalid-credential', 'auth/invalid-login-credentials'].includes(code ?? '')) return 'wrongPassword';
  if (['auth/requires-recent-login', 'auth/user-token-expired', 'auth/user-disabled', 'auth/user-not-found', 'auth/user-mismatch'].includes(code ?? '')) return 'sessionChanged';
  if (code === 'auth/network-request-failed') return 'network';
  if (code === 'auth/too-many-requests') return 'tooManyRequests';
  if (code === 'auth/weak-password' || code === 'auth/password-does-not-meet-requirements') return 'policy';
  return 'unavailable';
}

const pending = new WeakSet<object>();

/** Mutates only the current Firebase Auth identity; no password is stored in Firestore. */
export async function changeAccountPassword(auth: Auth, current: string, next: string, confirmation: string): Promise<void> {
  const inputError = passwordChangeInputError(current, next, confirmation);
  if (inputError) throw failure(inputError);
  const user = auth.currentUser;
  if (!user) throw failure('sessionChanged');
  if (!user.email || !user.providerData.some(provider => provider.providerId === 'password')) throw failure('unsupported');
  if (pending.has(user)) throw failure('busy');
  const assertSession = () => {
    if (auth.currentUser !== user) throw failure('sessionChanged');
  };
  pending.add(user);
  try {
    const policy = await validatePassword(auth, next);
    assertSession();
    if (!policy.isValid) throw failure('policy', passwordPolicyViolations(policy));
    // Always confirm the existing password, even for a recently opened session.
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
    assertSession();
    await updatePassword(user, next);
  } finally {
    pending.delete(user);
  }
}
