// Sign-in handoff from the app to the LaZone web page. Shared: any feature's page
// (verification, payments) is opened signed in this way.
//
// The in-app browser tab does not share the app's Firebase session. The app asks
// for a single-use code, opens the page with it in the URL fragment, and the page
// trades the code for a custom token. The token itself never appears in a URL.
const { createHash, randomBytes } = require('node:crypto');
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getAuth } = require('firebase-admin/auth');
const { Timestamp, getFirestore } = require('firebase-admin/firestore');
const { WEB_SIGN_IN_CODES, WEB_SIGN_IN_LIMITS } = require('./collections');

const CODE_BYTES = 32; // 256 bits; the design requires at least 128.
const CODE_TTL_MS = 60 * 1000;
const LIMIT_WINDOW_MS = 10 * 60 * 1000;
const LIMIT_MAX_CODES = 10;
const CODE_PATTERN = /^[A-Za-z0-9_-]{43}$/; // base64url of 32 bytes, no padding
const INVALID_CODE_MESSAGE = 'This sign-in code is invalid or has expired.';

// Codes are stored by hash, so a reader of the collection (only the Admin SDK can
// read it) still cannot sign in as anyone.
function hashCode(code) {
  return createHash('sha256').update(code).digest('hex');
}

function isWellFormedCode(code) {
  return typeof code === 'string' && CODE_PATTERN.test(code);
}

// Same test as verifyIdToken(token, true): the sign-in behind the token must be
// no older than the account's last revocation (tokensValidAfterTime).
async function isSessionCurrent(uid, authTimeSeconds) {
  let user;
  try {
    user = await getAuth().getUser(uid);
  } catch (error) {
    if (error && error.code === 'auth/user-not-found') return false;
    throw error;
  }
  if (user.disabled) return false;
  const validSinceMs = user.tokensValidAfterTime ? Date.parse(user.tokensValidAfterTime) : 0;
  return typeof authTimeSeconds === 'number' && authTimeSeconds * 1000 >= validSinceMs;
}

// Counts codes per user in a fixed window. Returns false once the limit is hit.
async function takeCodeAllowance(db, uid, nowMs) {
  const limitRef = db.collection(WEB_SIGN_IN_LIMITS).doc(uid);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(limitRef);
    const data = snapshot.exists ? snapshot.data() : null;
    const windowStartMs = data && data.windowStart ? data.windowStart.toMillis() : 0;
    const inWindow = nowMs - windowStartMs < LIMIT_WINDOW_MS;
    const count = inWindow ? data.count || 0 : 0;
    if (count >= LIMIT_MAX_CODES) return false;
    transaction.set(limitRef, {
      windowStart: inWindow ? data.windowStart : Timestamp.fromMillis(nowMs),
      count: count + 1,
      // A TTL policy on `expiresAt` removes stale limit documents.
      expiresAt: Timestamp.fromMillis((inWindow ? windowStartMs : nowMs) + LIMIT_WINDOW_MS),
    });
    return true;
  });
}

const createWebSignInCode = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth && request.auth.uid;
  if (!uid) {
    throw new HttpsError('unauthenticated', 'Sign in to open the LaZone web page.');
  }

  // Callables verify the ID token's signature and expiry, not revocation. A code
  // turns the app's one-hour token into a lasting web session, so refuse tokens
  // issued before the account's sessions were revoked, and disabled accounts.
  if (!(await isSessionCurrent(uid, request.auth.token.auth_time))) {
    throw new HttpsError('unauthenticated', 'Sign in again to open the LaZone web page.');
  }

  const db = getFirestore();
  const nowMs = Date.now();
  if (!(await takeCodeAllowance(db, uid, nowMs))) {
    throw new HttpsError('resource-exhausted', 'Too many attempts. Try again in a few minutes.');
  }

  const code = randomBytes(CODE_BYTES).toString('base64url');
  await db.collection(WEB_SIGN_IN_CODES).doc(hashCode(code)).create({
    uid,
    createdAt: Timestamp.fromMillis(nowMs),
    // Also the TTL field: Firestore deletes unredeemed codes some time after this.
    expiresAt: Timestamp.fromMillis(nowMs + CODE_TTL_MS),
  });

  return { code, expiresInSeconds: CODE_TTL_MS / 1000 };
});

const redeemWebSignInCode = onCall({ region: 'us-central1' }, async (request) => {
  const code = request.data && request.data.code;
  if (!isWellFormedCode(code)) {
    throw new HttpsError('permission-denied', INVALID_CODE_MESSAGE);
  }

  const db = getFirestore();
  const codeRef = db.collection(WEB_SIGN_IN_CODES).doc(hashCode(code));

  // Read and delete together: of two concurrent redemptions, only one sees the code.
  const stored = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(codeRef);
    if (!snapshot.exists) return null;
    transaction.delete(codeRef);
    const data = snapshot.data();
    if (!data.expiresAt || data.expiresAt.toMillis() <= Date.now()) return null;
    if (typeof data.uid !== 'string' || !data.createdAt) return null;
    return { uid: data.uid, createdAtSeconds: Math.floor(data.createdAt.toMillis() / 1000) };
  });

  // Also refuses codes created before a revocation within their 60 seconds, and
  // accounts deleted or disabled since.
  if (!stored || !(await isSessionCurrent(stored.uid, stored.createdAtSeconds))) {
    throw new HttpsError('permission-denied', INVALID_CODE_MESSAGE);
  }
  const { uid } = stored;

  const token = await getAuth().createCustomToken(uid);
  logger.info('Web sign-in code redeemed.', { uid });
  return { token };
});

module.exports = {
  createWebSignInCode,
  redeemWebSignInCode,
  hashCode,
  isWellFormedCode,
  CODE_TTL_MS,
  LIMIT_MAX_CODES,
};
