// End-to-end sign-in handoff against the Auth, Firestore and Functions emulators
// (demo-web-sign-in project): the app's account gets a code, the page trades it
// for a custom token once, and every misuse fails the same way.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithCustomToken } from 'firebase/auth';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';

assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost|0\.0\.0\.0):9099$/);
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost|0\.0\.0\.0):8080$/);

const projectId = 'demo-web-sign-in';
const host = '127.0.0.1';
const runId = Date.now();

function client(name) {
  const app = initializeApp({ apiKey: 'demo-api-key', projectId, appId: 'demo-web' }, `${name}-${runId}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  const functions = getFunctions(app, 'us-central1');
  connectFunctionsEmulator(functions, host, 5001);
  return {
    app, auth,
    create: httpsCallable(functions, 'createWebSignInCode'),
    redeem: httpsCallable(functions, 'redeemWebSignInCode'),
  };
}

async function fails(label, operation, code) {
  await assert.rejects(operation, error => {
    assert.equal(error.code, `functions/${code}`, `${label}: unexpected ${error.code} ${error.message}`);
    return true;
  }, label);
}

async function seedCode(code, uid, expiresAt) {
  const id = createHash('sha256').update(code).digest('hex');
  const response = await fetch(`http://${host}:8080/v1/projects/${projectId}/databases/(default)/documents/webSignInCodes/${id}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { uid: { stringValue: uid }, expiresAt: { timestampValue: expiresAt.toISOString() } } }),
  });
  assert.ok(response.ok, `seed failed: ${response.status}`);
}

const mobile = client('mobile');
const web = client('web');
const guest = client('guest');

try {
  const uid = (await createUserWithEmailAndPassword(mobile.auth, `handoff-${runId}@example.test`, 'Password123!')).user.uid;

  const { data } = await mobile.create();
  assert.match(data.code, /^[A-Za-z0-9_-]{43}$/, 'code is 256 random bits, base64url');
  assert.equal(data.expiresInSeconds, 60);

  const redeemed = await web.redeem({ code: data.code });
  assert.equal(typeof redeemed.data.token, 'string');
  const session = await signInWithCustomToken(web.auth, redeemed.data.token);
  assert.equal(session.user.uid, uid, 'the page signs in as the app account');

  await fails('a code works once', () => guest.redeem({ code: data.code }), 'permission-denied');
  await fails('signed-out users cannot create codes', () => guest.create(), 'unauthenticated');
  await fails('unknown codes fail', () => guest.redeem({ code: randomBytes(32).toString('base64url') }), 'permission-denied');
  for (const code of [undefined, '', 'short', 42, 'x'.repeat(43) + '!', { code: 'nested' }]) {
    await fails(`malformed code ${JSON.stringify(code)}`, () => guest.redeem({ code }), 'permission-denied');
  }

  const expired = randomBytes(32).toString('base64url');
  await seedCode(expired, uid, new Date(Date.now() - 1000));
  await fails('expired codes fail', () => guest.redeem({ code: expired }), 'permission-denied');
  await fails('expired codes are deleted on first use', () => guest.redeem({ code: expired }), 'permission-denied');

  const orphan = randomBytes(32).toString('base64url');
  await seedCode(orphan, `deleted-user-${runId}`, new Date(Date.now() + 60_000));
  await fails('codes for deleted accounts fail', () => guest.redeem({ code: orphan }), 'permission-denied');

  // Two pages racing on one code: exactly one signs in.
  const raced = (await mobile.create()).data.code;
  const results = await Promise.allSettled([web.redeem({ code: raced }), guest.redeem({ code: raced })]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1, 'one of two concurrent redemptions wins');

  // Two codes created so far; the limit is 10 per 10 minutes.
  for (let created = 2; created < 10; created += 1) await mobile.create();
  await fails('code creation is rate-limited per user', () => mobile.create(), 'resource-exhausted');

  // Revoked sessions (password change, "sign out everywhere"): the app's ID token is
  // still unexpired, but it must not become a web session.
  const revoked = client('revoked');
  try {
    const revokedUid = (await createUserWithEmailAndPassword(revoked.auth, `revoked-${runId}@example.test`, 'Password123!')).user.uid;
    await new Promise(resolve => setTimeout(resolve, 1100));
    const pending = (await revoked.create()).data.code;
    await new Promise(resolve => setTimeout(resolve, 1100));
    const response = await fetch(`http://${host}:9099/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: revokedUid, validSince: String(Math.floor(Date.now() / 1000)) }),
    });
    assert.ok(response.ok, `revocation failed: ${response.status}`);
    await fails('a code created before revocation fails', () => guest.redeem({ code: pending }), 'permission-denied');
    await fails('a revoked session cannot create codes', () => revoked.create(), 'unauthenticated');
  } finally {
    await deleteApp(revoked.app);
  }

  console.log('Web sign-in handoff passed: single-use codes, custom-token sign-in as the app account, expiry, unknown and malformed codes, deleted accounts, concurrent redemption, rate limit, revoked sessions.');
} finally {
  await Promise.all([mobile, web, guest].map(value => deleteApp(value.app)));
}
