// Reviews with chosen clock times, against the Firestore and Storage emulators:
// the clock stopping and resuming, deadline alerts, unanswered change requests,
// rejection and reapplying, retention. Runs under `test:verification:emulator`.
const assert = require('node:assert/strict');
// These tests choose their own window, whatever the functions' .env says.
process.env.VERIFICATION_REVIEW_HOURS = '48';
const { deleteApp, initializeApp } = require('firebase-admin/app');
const { Timestamp, getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { saveDraft, submit } = require('../verification/applications');
const { listQueue, performAction } = require('../verification/reviews');
const { runVerificationSchedule } = require('../verification/schedule');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const start = new Date('2028-01-03T08:00:00Z');
const at = ms => new Date(start.getTime() + ms);

async function run() {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'FIRESTORE_EMULATOR_HOST is required');
  const projectId = process.env.GCLOUD_PROJECT;
  const app = initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` }, `reviews-${Date.now()}`);
  const db = getFirestore(app);
  const bucket = getStorage(app).bucket();
  const run = `${Date.now()}`;
  const reviewer = `staff-${run}`;

  // A provider with an application in review since `start`.
  async function inReview(name) {
    const uid = `${name}-${run}`;
    await db.doc(`users/${uid}`).set({ role: 'provider', firstName: name });
    await db.doc(`providers/${uid}`).set({ categoryName: 'health' });
    const ref = db.collection('verificationApplications').doc(uid);
    const ids = ['passport-01', 'selfie-0001'];
    await ref.set({
      uid, status: 'draft', category: 'health', createdAt: Timestamp.fromDate(start),
      documents: [{ id: ids[0], kind: 'passport' }, { id: ids[1], kind: 'selfie' }],
      callSlots: [at(DAY), at(2 * DAY)].map(date => Timestamp.fromDate(date)), consentAt: Timestamp.fromDate(start),
    });
    await Promise.all(ids.map(id => bucket.file(`verification/${uid}/${uid}/${id}`).save('x', { contentType: 'image/png' })));
    assert.equal((await submit(db, bucket, uid, 0, start)).status, 'in_review');
    const act = (action, extra = {}, when = start) => performAction(db, reviewer, { action, applicationId: uid, ...extra }, when);
    return { uid, ref, act, data: async () => (await ref.get()).data(), files: async () => (await bucket.getFiles({ prefix: `verification/${uid}/` }))[0].length };
  }
  const schedule = now => runVerificationSchedule(db, bucket, now);
  const mine = (list, item) => list.filter(entry => entry.applicationId === item.uid || entry.uid === item.uid).map(entry => entry.kind);

  try {
    // The clock stops with 38 hours left, and resumes with 38 hours.
    const paused = await inReview('paused');
    await paused.act('claim');
    await paused.act('record_check', { check: 'call', result: 'changes' });
    const asked = await paused.act('request_changes', { message: 'New times, please.' }, at(10 * HOUR));
    assert.deepEqual(asked.notification, { uid: paused.uid, kind: 'changes_requested', language: undefined });
    const slots = hours => ({ callSlots: hours.map(hour => at(5 * DAY + hour * HOUR).getTime()) });
    assert.equal((await paused.data()).callWindowHours, 38);
    await assert.rejects(saveDraft(db, bucket, paused.uid, slots([10, 39]), at(5 * DAY)), /call_slots_invalid/, 'after the time left');
    await saveDraft(db, bucket, paused.uid, slots([10, 37]), at(5 * DAY));
    await submit(db, bucket, paused.uid, 0, at(5 * DAY), 'en');
    let data = await paused.data();
    assert.equal(data.reviewDueAt.toMillis(), at(5 * DAY + 38 * HOUR).getTime(), 'resumed with the time left');
    assert.equal(data.expiresAt, undefined);
    assert.equal(data.language, 'en');

    // Alerted once at 36 hours, recorded as missed once at 48, on the held application.
    const late = await inReview('late');
    await late.act('claim');
    assert.deepEqual(mine((await schedule(at(35 * HOUR))).alerts, late), []);
    const soon = await schedule(at(36 * HOUR));
    assert.deepEqual(mine(soon.alerts, late), ['review_due_soon']);
    assert.equal(soon.alerts.find(alert => alert.applicationId === late.uid).reviewerUid, reviewer);
    assert.deepEqual(mine((await schedule(at(37 * HOUR))).alerts, late), []);
    assert.deepEqual(mine((await schedule(at(48 * HOUR))).alerts, late), ['review_late']);
    assert.deepEqual(mine((await schedule(at(49 * HOUR))).alerts, late), []);
    const queue = await listQueue(db, reviewer, at(49 * HOUR));
    assert.ok(queue.missedLast30Days >= 1);
    const dueTimes = queue.inReview.map(item => item.reviewDueAt);
    assert.deepEqual(dueTimes, [...dueTimes].sort((a, b) => a - b), 'most urgent first');

    // No reply to a change request: warned, then closed after 14 days without documents.
    const silent = await inReview('silent');
    await silent.act('claim');
    await silent.act('record_check', { check: 'identity', result: 'changes' });
    await silent.act('request_changes', { message: 'Unreadable.' });
    assert.deepEqual(mine((await schedule(at(11 * DAY))).notifications, silent), ['expiry_warning']);
    assert.equal((await silent.data()).status, 'changes_requested');
    assert.deepEqual(mine((await schedule(at(14 * DAY))).notifications, silent), ['closed']);
    data = await silent.data();
    assert.equal(data.status, 'closed');
    assert.equal(data.closedReason, 'no_reply');
    assert.equal(await silent.files(), 0);
    assert.equal((await saveDraft(db, bucket, silent.uid, {}, at(15 * DAY))).status, 'draft', 'a closed application can be followed by a new one');

    // Rejection: reapply after 30 days; documents go after 90, the decision stays.
    const refused = await inReview('refused');
    await refused.act('claim');
    await refused.act('record_check', { check: 'identity', result: 'fail', note: 'Someone else' });
    await refused.act('reject', { message: 'The photo does not match.' });
    await assert.rejects(saveDraft(db, bucket, refused.uid, {}, at(29 * DAY)), /reapply_too_soon/);
    assert.equal((await saveDraft(db, bucket, refused.uid, {}, at(30 * DAY))).status, 'draft');
    await schedule(at(89 * DAY));
    assert.equal(await refused.files(), 2, 'kept for 90 days');
    await schedule(at(90 * DAY));
    data = await refused.data();
    assert.equal(await refused.files(), 0);
    assert.equal(data.status, 'rejected');
    assert.equal(data.decision.message, 'The photo does not match.');
    assert.deepEqual(data.documents, []);

    // Fraud blocks reapplying for good.
    const fraud = await inReview('fraud');
    await fraud.act('claim');
    await fraud.act('record_check', { check: 'identity', result: 'fail', note: 'Forged' });
    await fraud.act('reject', { message: 'Document refused.', fraud: true });
    await assert.rejects(saveDraft(db, bucket, fraud.uid, {}, at(400 * DAY)), /reapply_blocked/);
    assert.ok(!JSON.stringify(await fraud.data()).includes('fraud":'), 'the provider is not told it was flagged as fraud');

    // Nobody reviews their own application; approval writes the badge record.
    const good = await inReview('good');
    await assert.rejects(performAction(db, good.uid, { action: 'claim', applicationId: good.uid }, start), /own_application/);
    await good.act('claim');
    for (const check of ['identity', 'selfie', 'call']) await good.act('record_check', { check, result: 'pass' });
    await good.act('approve');
    const badge = (await db.doc(`verifiedProviders/${good.uid}`).get()).data();
    assert.deepEqual({ checks: badge.checks, categories: badge.categories }, { checks: ['identity', 'call'], categories: ['health'] });

    // Not even with a badge. Documents still go 90 days after the approval.
    await assert.rejects(performAction(db, good.uid, { action: 'revoke', applicationId: good.uid, message: 'x' }, start), /own_application/);
    await assert.rejects(late.act('revoke', { message: 'x' }), /not_approved/);
    const revoked = await good.act('revoke', { message: 'Complaint upheld.' }, at(80 * DAY));
    assert.equal(revoked.notification.kind, 'revoked');
    assert.ok(!(await db.doc(`verifiedProviders/${good.uid}`).get()).exists);
    await schedule(at(90 * DAY));
    assert.equal(await good.files(), 0);
    assert.equal((await good.data()).status, 'revoked');
    // They can apply again 30 days after losing the badge.
    await assert.rejects(saveDraft(db, bucket, good.uid, {}, at(109 * DAY)), /reapply_too_soon/);
    assert.equal((await saveDraft(db, bucket, good.uid, {}, at(110 * DAY))).status, 'draft');

    console.log('Verification reviews passed: clock stopped and resumed, alerts at 36 and 48 hours, unanswered requests closed, rejection, reapplying and fraud, 90-day retention, own application refused, badge record, revocation.');
  } finally {
    await deleteApp(app);
  }
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
