// Hourly housekeeping (docs/provider-verification.md): warns before, then
// deletes drafts untouched for 30 days and closes submissions unpaid after 7
// business days, deleting their documents. Only `warnAt` and `expiresAt` drive
// it, so each query uses a single-field index.
//
// The warning is recorded on the application (`warnedAt`) and in the audit log;
// the web page shows it. Push, SMS and email delivery come with notifications.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { applications, deleteApplicationFiles, recordEvent } = require('./store');

const BATCH = 100;

function isDue(value, now) {
  return value && typeof value.toMillis === 'function' && value.toMillis() <= now.getTime();
}

async function sendWarnings(db, now) {
  const due = await applications(db).where('warnAt', '<=', Timestamp.fromDate(now)).limit(BATCH).get();
  let warned = 0;
  for (const candidate of due.docs) {
    const done = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(candidate.ref);
      const application = snapshot.exists ? snapshot.data() : null;
      if (!application || !isDue(application.warnAt, now)) return false;
      transaction.update(candidate.ref, { warnAt: FieldValue.delete(), warnedAt: Timestamp.fromDate(now) });
      recordEvent(transaction, db, {
        applicationId: candidate.id, uid: application.uid, actorUid: null, action: 'expiry_warning',
        details: { status: application.status, expiresAt: application.expiresAt || null }, at: now,
      });
      return true;
    });
    if (done) warned += 1;
  }
  return warned;
}

async function expire(db, bucket, now) {
  const due = await applications(db).where('expiresAt', '<=', Timestamp.fromDate(now)).limit(BATCH).get();
  const result = { draftsDeleted: 0, unpaidClosed: 0 };
  for (const candidate of due.docs) {
    const outcome = await db.runTransaction(async transaction => {
      const snapshot = await transaction.get(candidate.ref);
      const application = snapshot.exists ? snapshot.data() : null;
      if (!application || !isDue(application.expiresAt, now)) return null;
      const event = { applicationId: candidate.id, uid: application.uid, actorUid: null, at: now };

      if (application.status === 'draft' && !application.fee) {
        transaction.delete(candidate.ref);
        recordEvent(transaction, db, { ...event, action: 'draft_deleted', details: { reason: 'untouched' } });
        return { kind: 'draftsDeleted', uid: application.uid };
      }
      if (application.status === 'awaiting_fee' && !application.fee) {
        transaction.update(candidate.ref, {
          status: 'closed',
          closedReason: 'unpaid',
          closedAt: Timestamp.fromDate(now),
          documents: [],
          updatedAt: Timestamp.fromDate(now),
          warnAt: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        recordEvent(transaction, db, { ...event, action: 'closed', details: { reason: 'unpaid' } });
        return { kind: 'unpaidClosed', uid: application.uid };
      }
      // Anything else no longer expires: clear the stale marker.
      transaction.update(candidate.ref, { expiresAt: FieldValue.delete(), warnAt: FieldValue.delete() });
      return null;
    });
    if (outcome) {
      await deleteApplicationFiles(bucket, outcome.uid, candidate.id);
      result[outcome.kind] += 1;
    }
  }
  return result;
}

async function runVerificationSchedule(db, bucket, now = new Date()) {
  const warned = await sendWarnings(db, now);
  const expired = await expire(db, bucket, now);
  return { warned, ...expired };
}

module.exports = { runVerificationSchedule };
