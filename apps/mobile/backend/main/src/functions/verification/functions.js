// Deployed functions for provider verification. The logic lives in
// applications.js, fees.js, reviews.js and schedule.js, which take Firestore and
// Storage as arguments so tests can call them directly.
const { HttpsError, onCall } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { getStorage } = require('firebase-admin/storage');
const { saveDraft, submit } = require('./applications');
const { REGION, VERIFICATION_FEE_XOF } = require('./config');
const { alertReviewers, notifyProvider } = require('./notifications');
const { documentUrl, getReview, listQueue, listVerified, performAction } = require('./reviews');
const { runVerificationSchedule } = require('./schedule');
const { VerificationError } = require('./store');

// Callables are invoked from the web page; the code checks the caller itself.
// `invoker: 'public'` is explicit so every deployment sets it, not only the
// first (docs/verification-foundation.md).
const CALLABLE = { region: REGION, invoker: 'public' };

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
  return submit(getFirestore(), getStorage().bucket(), uid, VERIFICATION_FEE_XOF.value(), new Date(), request.data && request.data.language);
}));

function requireReviewer(request) {
  const uid = requireUid(request);
  if (request.auth.token.reviewer !== true) {
    throw new HttpsError('permission-denied', 'Reviewers only.', { reason: 'not_reviewer' });
  }
  return uid;
}

// Everything a reviewer does to an application; see ACTIONS in reviews.js.
const reviewerAction = onCall(CALLABLE, request => handle(async () => {
  const uid = requireReviewer(request);
  const { notification, ...result } = await performAction(getFirestore(), uid, request.data);
  if (notification) await notifyProvider(getFirestore(), getMessaging(), notification);
  return result;
}));

const getVerificationQueue = onCall(CALLABLE, request => handle(() => (
  listQueue(getFirestore(), requireReviewer(request)))));

const getVerifiedProviders = onCall(CALLABLE, request => handle(() => (
  listVerified(getFirestore(), requireReviewer(request), request.data))));

const getVerificationReview = onCall(CALLABLE, request => handle(() => (
  getReview(getFirestore(), getAuth(), requireReviewer(request), request.data))));

const getVerificationDocumentUrl = onCall(CALLABLE, request => handle(() => (
  documentUrl(getFirestore(), getStorage().bucket(), requireReviewer(request), request.data))));

const verificationSchedule = onSchedule({ region: REGION, schedule: 'every 60 minutes' }, async () => {
  const db = getFirestore();
  const { counts, notifications, alerts } = await runVerificationSchedule(db, getStorage().bucket());
  logger.info('Verification schedule ran.', counts);
  // Also logged, so a Cloud Monitoring alert can watch for late reviews.
  for (const alert of alerts) logger.warn(`Verification ${alert.kind}`, alert);
  for (const notification of notifications) await notifyProvider(db, getMessaging(), notification);
  if (alerts.length) await alertReviewers(db, getAuth(), getMessaging(), alerts);
});

module.exports = {
  saveVerificationDraft,
  submitVerificationApplication,
  reviewerAction,
  getVerificationQueue,
  getVerifiedProviders,
  getVerificationReview,
  getVerificationDocumentUrl,
  runVerificationSchedule: verificationSchedule,
};
