// Verification's fee entry point and hourly schedule against the Firestore and
// Storage emulators, with chosen clock times. Runs under
// `test:verification:emulator` after the end-to-end flow.
const assert = require('node:assert/strict');
// These tests choose their own window, whatever the functions' .env says.
process.env.VERIFICATION_REVIEW_HOURS = '48';
const { deleteApp, initializeApp } = require('firebase-admin/app');
const { Timestamp, getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { submit } = require('../verification/applications');
const { addBusinessDays } = require('../verification/businessDays');
const { feeDue, settleFee } = require('../verification/fees');
const { runVerificationSchedule } = require('../verification/schedule');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function run() {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, 'FIRESTORE_EMULATOR_HOST is required');
  assert.ok(process.env.FIREBASE_STORAGE_EMULATOR_HOST, 'FIREBASE_STORAGE_EMULATOR_HOST is required');
  const projectId = process.env.GCLOUD_PROJECT;
  const app = initializeApp({ projectId, storageBucket: `${projectId}.appspot.com` }, `schedule-${Date.now()}`);
  const db = getFirestore(app);
  const bucket = getStorage(app).bucket();
  const run = `${Date.now()}`;
  const ts = date => Timestamp.fromDate(date);

  // Monday 2027-01-04, 09:00 in Benin.
  const monday = new Date('2027-01-04T08:00:00Z');
  const complete = now => ({
    documents: [{ id: 'passport-01', kind: 'passport' }, { id: 'selfie-0001', kind: 'selfie' }],
    callSlots: [ts(new Date(now.getTime() + DAY)), ts(new Date(now.getTime() + 2 * DAY))],
    consentAt: ts(now),
  });

  async function seedApplication(name, uid, fields, files = []) {
    const ref = db.collection('verificationApplications').doc(`${name}-${run}`);
    await ref.set({ uid, createdAt: ts(monday), updatedAt: ts(monday), documents: [], ...fields });
    await Promise.all(files.map(file => bucket.file(`verification/${uid}/${ref.id}/${file}`).save('x', { contentType: 'image/png' })));
    return ref;
  }
  const filesOf = async (uid, ref) => (await bucket.getFiles({ prefix: `verification/${uid}/${ref.id}/` }))[0].length;
  const eventsOf = async ref => (await db.collection('verificationEvents').where('applicationId', '==', ref.id).get())
    .docs.map(item => item.data().action).sort();

  try {
    // --- Fee entry point ---
    const waiting = await seedApplication('waiting', `uid-a-${run}`, {
      status: 'awaiting_fee', feeDueXof: 5000, expiresAt: ts(new Date(monday.getTime() + 9 * DAY)),
    });
    assert.deepEqual(await feeDue(db, waiting.id), { payable: true, uid: `uid-a-${run}`, amountXof: 5000 });
    assert.deepEqual(await feeDue(db, 'missing'), { payable: false });
    await assert.rejects(settleFee(db, waiting.id, { source: 'gift', reference: 'r1', amountXof: 1 }), /fee_source_invalid/);
    await assert.rejects(settleFee(db, waiting.id, { source: 'payment', reference: 'has space', amountXof: 1 }), /fee_reference_invalid/);
    await assert.rejects(settleFee(db, waiting.id, { source: 'payment', reference: 'r1', amountXof: -1 }), /fee_amount_invalid/);

    const settled = await settleFee(db, waiting.id, { source: 'payment', reference: 'ver_a_1', amountXof: 5000 }, monday);
    assert.deepEqual(settled, { applied: true, status: 'in_review' });
    let data = (await waiting.get()).data();
    assert.equal(data.status, 'in_review');
    assert.equal(data.fee.reference, 'ver_a_1');
    assert.equal(data.reviewDueAt.toMillis(), monday.getTime() + 48 * HOUR);
    assert.equal(data.expiresAt, undefined);
    assert.deepEqual(await feeDue(db, waiting.id), { payable: false, uid: `uid-a-${run}` });
    assert.deepEqual(
      await settleFee(db, waiting.id, { source: 'payment', reference: 'ver_a_1', amountXof: 5000 }),
      { applied: true, status: 'in_review', alreadySettled: true }, 'same reference again',
    );
    assert.deepEqual(
      await settleFee(db, waiting.id, { source: 'payment', reference: 'ver_a_2', amountXof: 5000 }),
      { applied: false, reason: 'already_settled', status: 'in_review' }, 'a second payment is refused',
    );
    assert.deepEqual(await settleFee(db, 'missing', { source: 'payment', reference: 'x', amountXof: 1 }), { applied: false, reason: 'not_found' });

    // A payment that lands on a draft (edited while the request was pending) is
    // kept, the draft stops expiring, and the next submission skips the fee.
    const uidB = `uid-b-${run}`;
    const edited = await seedApplication('edited', uidB, {
      status: 'draft', ...complete(monday),
      warnAt: ts(new Date(monday.getTime() + 25 * DAY)), expiresAt: ts(new Date(monday.getTime() + 30 * DAY)),
    }, ['passport-01', 'selfie-0001']);
    assert.deepEqual(await feeDue(db, edited.id), { payable: false, uid: uidB });
    assert.deepEqual(await settleFee(db, edited.id, { source: 'payment', reference: 'ver_b_1', amountXof: 5000 }, monday),
      { applied: true, status: 'draft' });
    data = (await edited.get()).data();
    assert.equal(data.status, 'draft');
    assert.equal(data.expiresAt, undefined, 'a paid draft never expires on its own');
    assert.deepEqual(await submit(db, bucket, uidB, 5000, monday), { applicationId: edited.id, status: 'in_review' }, 'fee not asked again');

    const closedRef = await seedApplication('closed', `uid-c-${run}`, { status: 'closed' });
    assert.deepEqual(await settleFee(db, closedRef.id, { source: 'payment', reference: 'ver_c_1', amountXof: 5000 }),
      { applied: false, reason: 'not_open', status: 'closed' });

    // Submitting with a fee on a Friday: warned after 5 and closed after 7 business days.
    const uidD = `uid-d-${run}`;
    const friday = new Date('2027-01-08T15:00:00Z');
    const fridayDraft = await seedApplication('friday', uidD, { status: 'draft', ...complete(friday) }, ['passport-01', 'selfie-0001']);
    assert.equal((await submit(db, bucket, uidD, 5000, friday)).status, 'awaiting_fee');
    data = (await fridayDraft.get()).data();
    assert.equal(data.warnAt.toMillis(), addBusinessDays(friday, 5).getTime());
    assert.equal(data.expiresAt.toDate().toISOString(), '2027-01-19T15:00:00.000Z', 'Friday + 7 business days = Tuesday week after next');

    // --- Schedule ---
    const uidE = `uid-e-${run}`;
    const warnOnly = await seedApplication('warn', uidE, {
      status: 'draft', warnAt: ts(new Date(monday.getTime() - HOUR)), expiresAt: ts(new Date(monday.getTime() + 5 * DAY)),
    }, ['a-file-001']);
    const staleDraft = await seedApplication('stale', `uid-f-${run}`, {
      status: 'draft', expiresAt: ts(new Date(monday.getTime() - HOUR)),
    }, ['a-file-001', 'a-file-002']);
    const unpaid = await seedApplication('unpaid', `uid-g-${run}`, {
      status: 'awaiting_fee', feeDueXof: 5000, documents: [{ id: 'a-file-001', kind: 'passport' }],
      expiresAt: ts(new Date(monday.getTime() - HOUR)),
    }, ['a-file-001']);
    const paidDraft = await seedApplication('paid-draft', `uid-h-${run}`, {
      status: 'draft', fee: { source: 'payment', reference: 'ver_h_1', amountXof: 5000 },
      expiresAt: ts(new Date(monday.getTime() - HOUR)),
    }, ['a-file-001']);
    const reviewing = await seedApplication('reviewing', `uid-i-${run}`, {
      status: 'in_review', expiresAt: ts(new Date(monday.getTime() - HOUR)),
    }, ['a-file-001']);

    const { counts: result } = await runVerificationSchedule(db, bucket, monday);
    assert.ok(result.warned >= 1 && result.draftsDeleted >= 1 && result.unpaidClosed >= 1, JSON.stringify(result));

    data = (await warnOnly.get()).data();
    assert.equal(data.warnAt, undefined);
    assert.equal(data.warnedAt.toMillis(), monday.getTime());
    assert.equal(data.status, 'draft');
    assert.equal(await filesOf(uidE, warnOnly), 1, 'warning keeps the files');
    assert.deepEqual(await eventsOf(warnOnly), ['expiry_warning']);

    assert.equal((await staleDraft.get()).exists, false, 'untouched draft deleted');
    assert.equal(await filesOf(`uid-f-${run}`, staleDraft), 0, 'with its files');
    assert.deepEqual(await eventsOf(staleDraft), ['draft_deleted']);

    data = (await unpaid.get()).data();
    assert.equal(data.status, 'closed');
    assert.equal(data.closedReason, 'unpaid');
    assert.deepEqual(data.documents, []);
    assert.equal(await filesOf(`uid-g-${run}`, unpaid), 0, 'unpaid submission files deleted');
    assert.deepEqual(await eventsOf(unpaid), ['closed']);

    data = (await paidDraft.get()).data();
    assert.equal(data.status, 'draft', 'a paid draft is never deleted');
    assert.equal(data.expiresAt, undefined);
    assert.equal(await filesOf(`uid-h-${run}`, paidDraft), 1);

    data = (await reviewing.get()).data();
    assert.equal(data.status, 'in_review');
    assert.equal(data.expiresAt, undefined, 'stale marker cleared');
    assert.equal(await filesOf(`uid-i-${run}`, reviewing), 1);

    const second = await runVerificationSchedule(db, bucket, monday);
    assert.deepEqual(second, {
      counts: { warned: 0, draftsDeleted: 0, unpaidClosed: 0, unansweredClosed: 0, documentsDeleted: 0, dueSoon: 0, deadlinesMissed: 0 },
      notifications: [], alerts: [],
    }, 'a second run changes nothing');

    console.log('Verification fees and schedule passed: feeDue, settleFee (review, draft, duplicates, refusals), fee skipped after a paid edit, business-day deadlines, warnings, draft deletion, unpaid closure, paid drafts kept, idempotent runs.');
  } finally {
    await deleteApp(app);
  }
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
