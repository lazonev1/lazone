// Deployed functions for provider verification. The logic lives in
// applications.js, fees.js and schedule.js, which take Firestore and Storage as
// arguments so tests can call them directly.
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { saveDraft, submit } = require('./applications');
const { REGION, VERIFICATION_FEE_XOF } = require('./config');
const { settleFee } = require('./fees');
const { runVerificationSchedule } = require('./schedule');
const { VerificationError } = require('./store');

// Callables are invoked from the web page; the code checks the caller itself.
// `invoker: 'public'` is explicit so every deployment sets it, not only the
// first (docs/verification-foundation.md).
const CALLABLE = { region: REGION, invoker: 'public' };
const NOTE_MAX = 500;

function requireUid(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.', { reason: 'unauthenticated' });
  return uid;
}

// Turns known errors into HttpsErrors whose details carry a stable `reason`.
async function handle(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof VerificationError) {
      throw new HttpsError(error.code, error.reason, { reason: error.reason, ...error.details });
    }
    if (error instanceof HttpsError) throw error;
    // Transaction contention surfaces as ABORTED (10): ask the client to retry.
    if (error && error.code === 10) throw new HttpsError('aborted', 'Try again.', { reason: 'changed_concurrently' });
    logger.error(`Verification request failed: ${error && error.stack ? error.stack : error}`);
    throw new HttpsError('internal', 'Something went wrong.', { reason: 'internal' });
  }
}

const saveVerificationDraft = onCall(CALLABLE, request => handle(() => {
  const uid = requireUid(request);
  return saveDraft(getFirestore(), getStorage().bucket(), uid, request.data);
}));

const submitVerificationApplication = onCall(CALLABLE, request => handle(() => {
  const uid = requireUid(request);
  return submit(getFirestore(), getStorage().bucket(), uid, VERIFICATION_FEE_XOF.value());
}));

// Staff actions. Step 3 has the fee waiver only; claims, checks and decisions
// arrive with the reviewer pages (step 5).
const reviewerAction = onCall(CALLABLE, request => handle(async () => {
  const uid = requireUid(request);
  if (request.auth.token.reviewer !== true) {
    throw new HttpsError('permission-denied', 'Reviewers only.', { reason: 'not_reviewer' });
  }
  const { action, applicationId, note } = request.data || {};
  if (typeof applicationId !== 'string' || !applicationId || applicationId.length > 128) {
    throw new HttpsError('invalid-argument', 'applicationId is required.', { reason: 'application_invalid' });
  }
  if (note !== undefined && (typeof note !== 'string' || note.length > NOTE_MAX)) {
    throw new HttpsError('invalid-argument', 'note is too long.', { reason: 'note_invalid' });
  }

  if (action === 'waive_fee') {
    const result = await settleFee(getFirestore(), applicationId, {
      source: 'waiver', reference: `waiver:${uid}`, amountXof: 0, actorUid: uid,
    });
    if (!result.applied) {
      throw new HttpsError('failed-precondition', result.reason, { reason: result.reason, status: result.status || null });
    }
    logger.info('Verification fee waived.', { applicationId, reviewer: uid, note: note ? 'yes' : 'no' });
    return result;
  }
  throw new HttpsError('invalid-argument', 'Unknown action.', { reason: 'action_invalid' });
}));

const verificationSchedule = onSchedule({ region: REGION, schedule: 'every 60 minutes' }, async () => {
  const result = await runVerificationSchedule(getFirestore(), getStorage().bucket());
  logger.info('Verification schedule ran.', result);
});

module.exports = {
  saveVerificationDraft,
  submitVerificationApplication,
  reviewerAction,
  runVerificationSchedule: verificationSchedule,
};
