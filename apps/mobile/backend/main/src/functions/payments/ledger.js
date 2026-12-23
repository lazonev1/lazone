// The payments ledger (docs/provider-verification.md, "Payment"). One entry per
// FedaPay transaction, keyed by its merchant reference. Money settles in two
// steps: the entry becomes `approved` once, in a transaction; then the purpose's
// adapter is told, and the result is recorded as `fulfilment`. A crash between
// the two is repaired by the hourly reconciliation.
const { Timestamp } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { PAYMENTS } = require('./collections');
const { purposeAdapter } = require('./purposes');

// Errors a caller can act on; `reason` is a stable identifier the page translates.
class PaymentError extends Error {
  constructor(code, reason, details = {}) {
    super(reason);
    this.code = code;
    this.reason = reason;
    this.details = details;
  }
}

const STATUSES = ['pending', 'approved', 'declined', 'canceled', 'expired'];
// FedaPay status -> ledger status. `transferred` means approved and paid out to
// LaZone's balance; `refunded` is done by hand and keeps the entry approved.
const FROM_FEDAPAY = {
  pending: 'pending',
  approved: 'approved',
  transferred: 'approved',
  refunded: 'approved',
  declined: 'declined',
  canceled: 'canceled',
  expired: 'expired',
};

const REFERENCE_PATTERN = /^([a-z]+)_([A-Za-z0-9]{1,128})_([1-9][0-9]{0,3})$/;

function payments(db) {
  return db.collection(PAYMENTS);
}

function merchantReference(adapter, purposeId, attempt) {
  return `${adapter.prefix}_${purposeId}_${attempt}`;
}

// Only references payments created look like this; anything else is ignored.
function isLedgerReference(reference) {
  return typeof reference === 'string' && REFERENCE_PATTERN.test(reference);
}

// Records what FedaPay says about the entry's transaction. Never moves an
// approved entry back. Returns the entry as it stands afterwards, or null when
// there is no such entry.
async function applyTransaction(db, reference, transaction, now = new Date()) {
  const ref = payments(db).doc(reference);
  return db.runTransaction(async firestore => {
    const snapshot = await firestore.get(ref);
    if (!snapshot.exists) return null;
    const entry = snapshot.data();
    if (entry.fedapayTransactionId && entry.fedapayTransactionId !== transaction.id) {
      logger.error('FedaPay transaction does not match the ledger entry.', { reference, transactionId: transaction.id });
      return entry;
    }

    const status = FROM_FEDAPAY[transaction.status];
    const update = {
      fedapayTransactionId: transaction.id,
      fedapayStatus: transaction.status,
      updatedAt: Timestamp.fromDate(now),
    };
    if (transaction.fees !== null) update.fees = transaction.fees;
    if (transaction.receiptUrl) update.receiptUrl = transaction.receiptUrl;
    if (transaction.lastErrorCode) update.lastErrorCode = transaction.lastErrorCode;

    if (entry.status !== 'approved' && status) {
      update.status = status;
      if (status === 'approved') {
        update.approvedAt = Timestamp.fromDate(now);
        // The amount taken must be the amount asked; otherwise staff decide.
        if (transaction.amount !== entry.amountXof) {
          update.fulfilment = 'refused';
          update.fulfilmentReason = 'amount_mismatch';
          update.needsAttention = true;
          logger.error('Approved FedaPay amount differs from the ledger.', { reference, amount: transaction.amount, expected: entry.amountXof });
        }
      }
    }
    if (!status) logger.warn('Unknown FedaPay status.', { reference, status: transaction.status });

    firestore.update(ref, update);
    return { ...entry, ...update };
  });
}

// Keeps the payer's name for the confirmation page. Read once, when the payment
// is confirmed; a failure never holds up the payment, the name is just absent.
async function savePayerName(db, api, reference, entry, customerId) {
  if (entry.status !== 'approved' || entry.payerName || !customerId) return;
  try {
    const payerName = await api.getCustomerName(customerId);
    if (payerName) await payments(db).doc(reference).update({ payerName });
  } catch (error) {
    logger.warn('Could not read the payer name.', { reference, error: error.message });
  }
}

// Tells the purpose an approved entry was paid, once. Safe to repeat: the
// adapter is idempotent for the same reference, and the result is recorded
// only if none was recorded yet. Returns the fulfilment, or null if not due.
async function fulfil(db, reference, now = new Date()) {
  const ref = payments(db).doc(reference);
  const snapshot = await ref.get();
  if (!snapshot.exists) return null;
  const entry = snapshot.data();
  if (entry.status !== 'approved') return null;
  if (entry.fulfilment) return entry.fulfilment;

  const adapter = purposeAdapter(entry.purpose && entry.purpose.type);
  let result;
  if (!adapter) {
    result = { applied: false, reason: 'unknown_purpose' };
  } else {
    result = await adapter.settle(db, entry.purpose.id, { reference, amountXof: entry.amountXof });
  }

  const fulfilment = result.applied ? 'applied' : 'refused';
  await db.runTransaction(async firestore => {
    const current = await firestore.get(ref);
    if (current.data().fulfilment) return;
    const update = { fulfilment, fulfilledAt: Timestamp.fromDate(now), updatedAt: Timestamp.fromDate(now) };
    if (!result.applied) {
      // The money was taken but the purpose can't use it: staff handle it by hand.
      update.fulfilmentReason = result.reason || 'refused';
      update.needsAttention = true;
    }
    firestore.update(ref, update);
  });
  if (!result.applied) {
    logger.error('Payment approved but its purpose refused it; refund or apply by hand.', { reference, reason: result.reason });
  }
  return fulfilment;
}

module.exports = {
  PaymentError,
  STATUSES,
  FROM_FEDAPAY,
  applyTransaction,
  fulfil,
  isLedgerReference,
  merchantReference,
  payments,
  savePayerName,
};
