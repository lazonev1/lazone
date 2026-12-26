// Hourly housekeeping (docs/provider-verification.md): warns before, then
// deletes drafts untouched for 30 days, closes submissions unpaid after 7
// business days and change requests unanswered after 14 days, deleting their
// documents. Also deletes documents 90 days after a decision, and alerts
// reviewers about reviews near or past their deadline. Each query uses one
// field, so no composite index is needed.
//
// Returns the notifications to send, so tests need no messaging.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { reviewAlertMs } = require('./config');
const { applications, deleteApplicationFiles, recordEvent, reviews } = require('./store');

const BATCH = 100;

function isDue(value, now) {
  return value && typeof value.toMillis === 'function' && value.toMillis() <= now.getTime();
}

async function sendWarnings(db, now, notifications) {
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
      return { uid: application.uid, kind: 'expiry_warning', language: application.language };
    });
    if (done) {
      warned += 1;
      notifications.push(done);
    }
  }
  return warned;
}

async function expire(db, bucket, now, notifications) {
  const due = await applications(db).where('expiresAt', '<=', Timestamp.fromDate(now)).limit(BATCH).get();
  const result = { draftsDeleted: 0, unpaidClosed: 0, unansweredClosed: 0 };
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
      const unpaid = application.status === 'awaiting_fee' && !application.fee;
      if (unpaid || application.status === 'changes_requested') {
        const reason = unpaid ? 'unpaid' : 'no_reply';
        transaction.update(candidate.ref, {
          status: 'closed',
          closedReason: reason,
          closedAt: Timestamp.fromDate(now),
          documents: [],
          updatedAt: Timestamp.fromDate(now),
          warnAt: FieldValue.delete(),
          expiresAt: FieldValue.delete(),
        });
        recordEvent(transaction, db, { ...event, action: 'closed', details: { reason } });
        return { kind: unpaid ? 'unpaidClosed' : 'unansweredClosed', uid: application.uid, language: application.language, closed: true };
      }
      // Anything else no longer expires: clear the stale marker.
      transaction.update(candidate.ref, { expiresAt: FieldValue.delete(), warnAt: FieldValue.delete() });
      return null;
    });
    if (outcome) {
      await deleteApplicationFiles(bucket, outcome.uid, candidate.id);
      result[outcome.kind] += 1;
      if (outcome.closed) notifications.push({ uid: outcome.uid, kind: 'closed', language: outcome.language });
    }
  }
  return result;
}

// Documents past their retention. The application, checklist and audit log stay.
async function deleteOldDocuments(db, bucket, now) {
  const due = await applications(db).where('documentsDeleteAt', '<=', Timestamp.fromDate(now)).limit(BATCH).get();
  for (const { id, ref, data } of due.docs.map(item => ({ id: item.id, ref: item.ref, data: item.data() }))) {
    // Files first: if this fails halfway, the next run finds the application again.
    await deleteApplicationFiles(bucket, data.uid, id);
    await db.runTransaction(async transaction => {
      const current = (await transaction.get(ref)).data();
      if (!current || !isDue(current.documentsDeleteAt, now)) return;
      transaction.update(ref, { documents: [], documentsDeleteAt: FieldValue.delete() });
      recordEvent(transaction, db, {
        applicationId: id, uid: data.uid, actorUid: null, action: 'documents_deleted', details: { reason: 'retention' }, at: now,
      });
    });
  }
  return due.size;
}

// Alerts reviewers once when a review is near its deadline, and records a missed
// deadline once per application.
async function checkDeadlines(db, now) {
  const soon = Timestamp.fromMillis(now.getTime() + reviewAlertMs());
  const due = await applications(db).where('reviewDueAt', '<=', soon).orderBy('reviewDueAt').get();
  const counts = { dueSoon: 0, deadlinesMissed: 0 };
  const alerts = [];
  for (const candidate of due.docs) {
    const outcome = await db.runTransaction(async transaction => {
      const reviewRef = reviews(db).doc(candidate.id);
      const [snapshot, reviewSnapshot] = await Promise.all([transaction.get(candidate.ref), transaction.get(reviewRef)]);
      const application = snapshot.exists ? snapshot.data() : null;
      if (!application || !application.reviewDueAt || application.reviewDueAt.toMillis() > soon.toMillis()) return null;
      const review = reviewSnapshot.data() || {};
      const missed = isDue(application.reviewDueAt, now) && !review.deadlineMissedAt;
      if (!missed && review.alertedAt) return null;
      transaction.set(reviewRef, {
        alertedAt: Timestamp.fromDate(now), ...(missed ? { deadlineMissedAt: Timestamp.fromDate(now) } : {}),
      }, { merge: true });
      if (missed) {
        recordEvent(transaction, db, {
          applicationId: candidate.id, uid: application.uid, actorUid: null, action: 'deadline_missed',
          details: { reviewerUid: review.reviewerUid || null }, at: now,
        });
      }
      return { applicationId: candidate.id, kind: missed ? 'review_late' : 'review_due_soon', reviewerUid: review.reviewerUid || null };
    });
    if (outcome) {
      counts[outcome.kind === 'review_late' ? 'deadlinesMissed' : 'dueSoon'] += 1;
      alerts.push(outcome);
    }
  }
  return { counts, alerts };
}

async function runVerificationSchedule(db, bucket, now = new Date()) {
  const notifications = [];
  const warned = await sendWarnings(db, now, notifications);
  const expired = await expire(db, bucket, now, notifications);
  const documentsDeleted = await deleteOldDocuments(db, bucket, now);
  const deadlines = await checkDeadlines(db, now);
  return { counts: { warned, ...expired, documentsDeleted, ...deadlines.counts }, notifications, alerts: deadlines.alerts };
}

module.exports = { runVerificationSchedule };
