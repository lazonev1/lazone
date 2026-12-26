// Hourly reconciliation (docs/provider-verification.md, "Payment"). Expired
// FedaPay transactions send no webhook, and a webhook can be lost, so entries
// pending for a while are checked with FedaPay. Approved entries whose purpose
// wasn't told yet (a crash between the two steps) are fulfilled, and recently
// approved entries without a receipt link get it once FedaPay has one.
const { Timestamp } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { RECEIPT_LOOKUP_MS, RECONCILE_AFTER_MS, TRANSACTION_LIFETIME_MS } = require('./config');
const { applyTransaction, fulfil, payments } = require('./ledger');

function needsReceipt(entry, now) {
  return !entry.receiptUrl && Boolean(entry.fedapayTransactionId) && Boolean(entry.approvedAt)
    && now.getTime() - entry.approvedAt.toMillis() < RECEIPT_LOOKUP_MS;
}

// Single-field queries only: no composite index needed.
async function reconcilePayments(db, api, now = new Date()) {
  const result = { checked: 0, updated: 0, fulfilled: 0, expired: 0, receipts: 0, failed: 0 };
  const cutoff = now.getTime() - RECONCILE_AFTER_MS;

  const pending = await payments(db).where('status', '==', 'pending').get();
  for (const doc of pending.docs) {
    const entry = doc.data();
    if (entry.updatedAt.toMillis() > cutoff) continue;
    result.checked += 1;
    try {
      const transaction = entry.fedapayTransactionId
        ? await api.getTransaction(entry.fedapayTransactionId)
        : await api.findByMerchantReference(doc.id);
      if (transaction) {
        const after = await applyTransaction(db, doc.id, transaction, now);
        if (after && after.status !== 'pending') result.updated += 1;
        if (after && after.status === 'approved' && await fulfil(db, doc.id, now)) result.fulfilled += 1;
      } else if (entry.createdAt.toMillis() + TRANSACTION_LIFETIME_MS < now.getTime()) {
        // Never created at FedaPay (its creation failed) and long abandoned.
        await doc.ref.update({ status: 'expired', updatedAt: Timestamp.fromDate(now) });
        result.expired += 1;
      }
    } catch (error) {
      result.failed += 1;
      logger.error('Payment reconciliation failed for an entry.', { reference: doc.id, error: error.message });
    }
  }

  const approved = await payments(db).where('status', '==', 'approved').get();
  for (const doc of approved.docs) {
    const entry = doc.data();
    if (!entry.fulfilment) {
      try {
        if (await fulfil(db, doc.id, now)) result.fulfilled += 1;
      } catch (error) {
        result.failed += 1;
        logger.error('Payment fulfilment failed.', { reference: doc.id, error: error.message });
      }
    }
    if (needsReceipt(entry, now)) {
      try {
        const transaction = await api.getTransaction(entry.fedapayTransactionId);
        if (transaction.receiptUrl) {
          await applyTransaction(db, doc.id, transaction, now);
          result.receipts += 1;
        }
      } catch (error) {
        result.failed += 1;
        logger.warn('Payment receipt lookup failed.', { reference: doc.id, error: error.message });
      }
    }
  }
  return result;
}

module.exports = { reconcilePayments };
