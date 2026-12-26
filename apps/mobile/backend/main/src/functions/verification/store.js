// Shared Firestore and Storage helpers for verification.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { VERIFICATION_APPLICATIONS, VERIFICATION_EVENTS, VERIFICATION_REVIEWS } = require('./collections');
const { OPEN_STATUSES, reviewWindowMs } = require('./config');

// Errors a caller can act on. `code` is an HttpsError code; `reason` is a stable
// identifier the web page translates.
class VerificationError extends Error {
  constructor(code, reason, details = {}) {
    super(reason);
    this.code = code;
    this.reason = reason;
    this.details = details;
  }
}

function applications(db) {
  return db.collection(VERIFICATION_APPLICATIONS);
}

function reviews(db) {
  return db.collection(VERIFICATION_REVIEWS);
}

function openApplicationsQuery(db, uid) {
  return applications(db).where('uid', '==', uid).where('status', 'in', OPEN_STATUSES);
}

// The provider's open application, if any. One provider has at most one. Pass a
// transaction to read it inside one.
async function getOpenApplication(db, uid, transaction = null) {
  const query = openApplicationsQuery(db, uid);
  const snapshot = transaction ? await transaction.get(query) : await query.get();
  return snapshot.empty ? null : snapshot.docs[0];
}

function documentPath(uid, applicationId, documentId) {
  return `verification/${uid}/${applicationId}/${documentId}`;
}

function applicationFolder(uid, applicationId) {
  return `verification/${uid}/${applicationId}/`;
}

async function deleteApplicationFiles(bucket, uid, applicationId) {
  await bucket.deleteFiles({ prefix: applicationFolder(uid, applicationId), force: true });
}

async function deleteDocumentFile(bucket, uid, applicationId, documentId) {
  await bucket.file(documentPath(uid, applicationId, documentId)).delete({ ignoreNotFound: true });
}

// Appends to the audit log inside a transaction. Never updated or deleted.
function recordEvent(transaction, db, { applicationId, uid, actorUid, action, details = {}, at }) {
  transaction.create(db.collection(VERIFICATION_EVENTS).doc(), {
    applicationId, uid, actorUid, action, details, at: Timestamp.fromDate(at),
  });
}

// Fields that start the review, or resume it with the time that was left: the
// clock and no pending expiry. `reviewDueAt` exists only while in review, so
// ordering by it lists exactly the review queue.
function reviewFields(now, remainingMs = reviewWindowMs()) {
  return {
    status: 'in_review',
    reviewDueAt: Timestamp.fromMillis(now.getTime() + remainingMs),
    warnAt: FieldValue.delete(),
    warnedAt: FieldValue.delete(),
    expiresAt: FieldValue.delete(),
  };
}

module.exports = {
  VerificationError,
  applications,
  deleteApplicationFiles,
  deleteDocumentFile,
  documentPath,
  getOpenApplication,
  recordEvent,
  reviewFields,
  reviews,
};
