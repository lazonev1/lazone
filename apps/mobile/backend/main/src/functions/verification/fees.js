// Verification's fee entry point (docs/provider-verification.md, "Verification
// and payments are independent"). Whatever settles a fee calls these two
// functions and nothing else in verification. Verification doesn't know who
// collected the money: `reference` is opaque here.
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { VerificationError, applications, recordEvent, reviewFields } = require('./store');

const SOURCES = ['payment', 'waiver'];
const REFERENCE_PATTERN = /^[A-Za-z0-9_:.-]{1,200}$/;

// What is due on an application: payable only while it waits for its fee.
async function feeDue(db, applicationId) {
  if (typeof applicationId !== 'string' || !applicationId) return { payable: false };
  const snapshot = await applications(db).doc(applicationId).get();
  if (!snapshot.exists) return { payable: false };
  const application = snapshot.data();
  const payable = application.status === 'awaiting_fee' && !application.fee && Number.isInteger(application.feeDueXof);
  return payable
    ? { payable, uid: application.uid, amountXof: application.feeDueXof }
    : { payable: false, uid: application.uid };
}

// Records a settled fee. Idempotent: settling again with the same reference
// reports success without changing anything.
// - awaiting_fee: records the fee and starts the review.
// - draft (edited while a payment was pending): records the fee; the next
//   submission skips the fee, and the draft no longer expires on its own.
// Refuses anything else: returns { applied: false, reason }.
async function settleFee(db, applicationId, { source, reference, amountXof, actorUid = null, note = null }, now = new Date()) {
  if (!SOURCES.includes(source)) throw new VerificationError('invalid-argument', 'fee_source_invalid');
  if (typeof reference !== 'string' || !REFERENCE_PATTERN.test(reference)) {
    throw new VerificationError('invalid-argument', 'fee_reference_invalid');
  }
  if (!Number.isInteger(amountXof) || amountXof < 0) throw new VerificationError('invalid-argument', 'fee_amount_invalid');
  if (typeof applicationId !== 'string' || !applicationId) return { applied: false, reason: 'not_found' };

  const ref = applications(db).doc(applicationId);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists) return { applied: false, reason: 'not_found' };
    const application = snapshot.data();

    if (application.fee) {
      const same = application.fee.source === source && application.fee.reference === reference;
      return same
        ? { applied: true, status: application.status, alreadySettled: true }
        : { applied: false, reason: 'already_settled', status: application.status };
    }
    if (!['awaiting_fee', 'draft'].includes(application.status)) {
      return { applied: false, reason: 'not_open', status: application.status };
    }

    const fee = { amountXof, source, reference, settledAt: Timestamp.fromDate(now) };
    let status = application.status;
    if (application.status === 'awaiting_fee') {
      status = 'in_review';
      transaction.update(ref, { fee, updatedAt: Timestamp.fromDate(now), ...reviewFields(now) });
    } else {
      transaction.update(ref, {
        fee,
        updatedAt: Timestamp.fromDate(now),
        warnAt: FieldValue.delete(),
        warnedAt: FieldValue.delete(),
        expiresAt: FieldValue.delete(),
      });
    }
    recordEvent(transaction, db, {
      applicationId, uid: application.uid, actorUid, action: 'fee_settled',
      details: { source, reference, amountXof, status, ...(note ? { note } : {}) }, at: now,
    });
    return { applied: true, status };
  });
}

module.exports = { feeDue, settleFee };
