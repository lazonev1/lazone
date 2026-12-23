// FedaPay webhook deliveries (docs/provider-verification.md, "Payment").
//
// FedaPay signs each delivery, retries failures up to 9 times and may repeat
// one. The body's status is never trusted: the transaction is fetched from
// FedaPay and applied through the same step as the reconciliation.
const { Buffer } = require('node:buffer');
const { createHash } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { FEDAPAY_EVENTS } = require('./collections');
const { EVENT_RETENTION_MS } = require('./config');
const { verifyWebhookSignature } = require('./fedapayClient');
const { applyTransaction, fulfil, isLedgerReference, savePayerName } = require('./ledger');

// Returns { status, body } for the HTTP response. A 5xx makes FedaPay retry.
async function handleWebhook(db, api, { rawBody, signature, secret, now = new Date() }) {
  if (!verifyWebhookSignature(rawBody, signature, secret, { nowSeconds: Math.floor(now.getTime() / 1000) })) {
    return { status: 401, body: { error: 'invalid_signature' } };
  }
  let event;
  try {
    event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
  } catch {
    return { status: 400, body: { error: 'invalid_json' } };
  }

  const name = event && typeof event.name === 'string' ? event.name : '';
  const transactionId = Number(event && event.entity && event.entity.id);
  if (!name.startsWith('transaction.') || !Number.isInteger(transactionId)) {
    return { status: 200, body: { result: 'ignored' } };
  }

  // A repeated delivery has the same body (only its signature changes).
  const eventRef = db.collection(FEDAPAY_EVENTS).doc(createHash('sha256').update(rawBody).digest('hex'));
  if ((await eventRef.get()).exists) return { status: 200, body: { result: 'duplicate' } };

  const transaction = await api.getTransaction(transactionId);
  const reference = transaction.merchantReference;
  let result = 'ignored';
  if (isLedgerReference(reference)) {
    const entry = await applyTransaction(db, reference, transaction, now);
    if (entry) {
      await fulfil(db, reference, now);
      await savePayerName(db, api, reference, entry, transaction.customerId);
      result = 'applied';
    }
  }

  // Recorded only once handled, so a failure above is retried by FedaPay.
  await eventRef.set({
    name,
    transactionId,
    reference: reference || null,
    result,
    receivedAt: Timestamp.fromDate(now),
    expireAt: Timestamp.fromMillis(now.getTime() + EVENT_RETENTION_MS),
  });
  logger.info('FedaPay webhook handled.', { name, transactionId, reference, result });
  return { status: 200, body: { result } };
}

module.exports = { handleWebhook };
