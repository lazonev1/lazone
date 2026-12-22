// Starting a payment for a purpose (docs/provider-verification.md, "Payment").
//
// FedaPay has no idempotency keys and no refund API, so a double charge must not
// happen: there is one ledger entry, and one FedaPay transaction, per purpose
// and attempt. Every retry pays that same transaction; a new attempt is created
// only once the previous transaction expired (24 hours).
const { Timestamp } = require('firebase-admin/firestore');
const { FedaPayError, fedapayEnvironment } = require('./fedapayClient');
const {
  CARRIERS, LIVE_MODES, REQUEST_MAX_PER_WINDOW, REQUEST_MIN_INTERVAL_MS, REQUEST_WINDOW_MS, SANDBOX_MODE,
  TRANSACTION_LIFETIME_MS,
} = require('./config');
const { PaymentError, applyTransaction, fulfil, merchantReference, payments } = require('./ledger');
const { purposeAdapter } = require('./purposes');

const CHANNELS = ['payment_request', 'hosted_page'];
const PURPOSE_ID_PATTERN = /^[A-Za-z0-9]{1,128}$/;
// Sandbox success numbers are 8 digits (64000001, 66000001).
const SANDBOX_TEST_NUMBER = /^\d{8}$/;

// Benin numbers have 10 digits and start with 01 since 2024. Accepts spaces,
// dots, dashes and a +229 / 00229 / 229 prefix. Returns the 10 digits, or null.
function normalizeBeninPhone(input, environment = 'live') {
  if (typeof input !== 'string') return null;
  let digits = input.replace(/[\s.\-()]/g, '');
  if (digits.startsWith('+229')) digits = digits.slice(4);
  else if (digits.startsWith('00229')) digits = digits.slice(5);
  else if (digits.startsWith('229') && digits.length === 13) digits = digits.slice(3);
  if (/^01\d{8}$/.test(digits)) return digits;
  if (environment === 'sandbox' && SANDBOX_TEST_NUMBER.test(digits)) return digits;
  return null;
}

function fedapayMode(carrier, environment) {
  return environment === 'sandbox' ? SANDBOX_MODE : LIVE_MODES[carrier];
}

function parseRequest(data, environment) {
  const { purpose, channel, carrier, phone, acceptNoRefund } = data || {};
  const adapter = purpose && typeof purpose === 'object' ? purposeAdapter(purpose.type) : null;
  if (!adapter || typeof purpose.id !== 'string' || !PURPOSE_ID_PATTERN.test(purpose.id)) {
    throw new PaymentError('invalid-argument', 'purpose_invalid');
  }
  if (!CHANNELS.includes(channel)) throw new PaymentError('invalid-argument', 'channel_invalid');
  // The payer accepts that the fee isn't refunded before any request is sent.
  if (acceptNoRefund !== true) throw new PaymentError('failed-precondition', 'terms_not_accepted');
  if (channel === 'hosted_page') return { adapter, purpose: { type: adapter.type, id: purpose.id }, channel };

  if (!CARRIERS.includes(carrier)) throw new PaymentError('invalid-argument', 'carrier_invalid');
  const number = normalizeBeninPhone(phone, environment);
  if (!number) throw new PaymentError('invalid-argument', 'phone_invalid');
  return { adapter, purpose: { type: adapter.type, id: purpose.id }, channel, carrier, phone: number };
}

// The caller's latest ledger entry for this purpose. A provider has few
// payments, so they're filtered here instead of needing a composite index.
async function latestEntry(db, uid, purpose) {
  const snapshot = await payments(db).where('uid', '==', uid).get();
  const entries = snapshot.docs
    .filter(doc => doc.get('purpose.type') === purpose.type && doc.get('purpose.id') === purpose.id)
    .sort((a, b) => b.get('attempt') - a.get('attempt'));
  return entries[0] || null;
}

function isLive(entry, now) {
  return ['pending', 'declined', 'canceled'].includes(entry.status)
    && entry.createdAt.toMillis() + TRANSACTION_LIFETIME_MS > now.getTime();
}

function unavailable(error) {
  if (error instanceof FedaPayError && error.status && error.status < 500) {
    return new PaymentError('failed-precondition', 'payment_refused', { fedapayStatus: error.status });
  }
  return new PaymentError('unavailable', 'payment_unavailable');
}

// Makes sure the entry has its FedaPay transaction: finds it by merchant
// reference (a previous call may have created it and then failed), or creates it.
async function ensureTransaction(db, api, reference, entry, adapter, callbackUrl, now) {
  if (entry.fedapayTransactionId) return entry.fedapayTransactionId;
  let transaction;
  try {
    transaction = await api.findByMerchantReference(reference);
    if (!transaction) {
      try {
        transaction = await api.createTransaction({ amountXof: entry.amountXof, description: adapter.description, merchantReference: reference, callbackUrl });
      } catch (error) {
        // FedaPay refuses a reference it already has: another call created it.
        if (!(error instanceof FedaPayError && error.status && error.status < 500)) throw error;
        transaction = await api.findByMerchantReference(reference);
        if (!transaction) throw error;
      }
    }
  } catch (error) {
    throw unavailable(error);
  }
  await applyTransaction(db, reference, transaction, now);
  return transaction.id;
}

// Reserves one Mobile Money request on the entry, or refuses: five an hour, and
// no new one within 20 seconds of a request still waiting on the phone, so
// nobody's phone gets flooded. After a decline the payer can retry at once.
async function reserveRequest(db, reference, now) {
  const ref = payments(db).doc(reference);
  await db.runTransaction(async firestore => {
    const entry = (await firestore.get(ref)).data();
    const last = entry.lastRequestAt ? entry.lastRequestAt.toMillis() : 0;
    const stillWaiting = entry.status === 'pending';
    if (stillWaiting && now.getTime() - last < REQUEST_MIN_INTERVAL_MS) {
      throw new PaymentError('resource-exhausted', 'request_too_soon');
    }
    const windowStart = entry.requestWindowStart ? entry.requestWindowStart.toMillis() : 0;
    const inWindow = now.getTime() - windowStart < REQUEST_WINDOW_MS;
    const count = inWindow ? (entry.requestCount || 0) : 0;
    if (count >= REQUEST_MAX_PER_WINDOW) throw new PaymentError('resource-exhausted', 'too_many_requests');
    firestore.update(ref, {
      lastRequestAt: Timestamp.fromDate(now),
      requestWindowStart: inWindow ? entry.requestWindowStart : Timestamp.fromDate(now),
      requestCount: count + 1,
    });
  });
}

// Starts or resumes paying a purpose. Returns { reference, status } and, for the
// hosted page, its url.
async function startPayment(db, api, uid, data, { secretKey, callbackBaseUrl, now = new Date() }) {
  const environment = fedapayEnvironment(secretKey);
  const request = parseRequest(data, environment);
  const { adapter, purpose } = request;

  // First, what the ledger already knows: a payment may have gone through
  // without its webhook yet. Never charge twice.
  let latest = await latestEntry(db, uid, purpose);
  if (latest && latest.get('fedapayTransactionId') && ['pending', 'declined', 'canceled'].includes(latest.get('status'))) {
    try {
      await applyTransaction(db, latest.id, await api.getTransaction(latest.get('fedapayTransactionId')), now);
    } catch (error) {
      throw unavailable(error);
    }
    latest = await payments(db).doc(latest.id).get();
  }
  if (latest && latest.get('status') === 'approved') {
    await fulfil(db, latest.id, now);
    return { reference: latest.id, status: 'approved' };
  }

  const due = await adapter.due(db, purpose.id);
  if (due.uid !== uid) throw new PaymentError('not-found', 'purpose_not_found');
  if (!due.payable) throw new PaymentError('failed-precondition', 'nothing_due');

  let reference;
  let entry;
  if (latest && isLive(latest.data(), now) && latest.get('amountXof') === due.amountXof) {
    reference = latest.id;
    entry = latest.data();
  } else {
    const attempt = latest ? latest.get('attempt') + 1 : 1;
    reference = merchantReference(adapter, purpose.id, attempt);
    entry = {
      uid,
      purpose,
      attempt,
      amountXof: due.amountXof,
      status: 'pending',
      fedapayTransactionId: null,
      createdAt: Timestamp.fromDate(now),
      updatedAt: Timestamp.fromDate(now),
    };
    try {
      await payments(db).doc(reference).create(entry);
    } catch (error) {
      // Another call created this attempt first: use it.
      if (error.code !== 6) throw error;
      entry = (await payments(db).doc(reference).get()).data();
    }
  }

  const callbackUrl = `${callbackBaseUrl}${callbackBaseUrl.includes('?') ? '&' : '?'}payment=${reference}`;
  const transactionId = await ensureTransaction(db, api, reference, entry, adapter, callbackUrl, now);

  if (request.channel === 'payment_request') await reserveRequest(db, reference, now);
  let token;
  try {
    token = await api.createToken(transactionId);
  } catch (error) {
    throw unavailable(error);
  }

  const update = {
    channel: request.channel, status: 'pending', noRefundAcceptedAt: Timestamp.fromDate(now), updatedAt: Timestamp.fromDate(now),
  };
  if (request.channel === 'payment_request') {
    const mode = fedapayMode(request.carrier, environment);
    try {
      await api.sendMobileMoneyRequest(mode, token.token, request.phone);
    } catch (error) {
      throw unavailable(error);
    }
    Object.assign(update, { carrier: request.carrier, fedapayMode: mode, phone: `+229${request.phone}` });
  }
  // A webhook may have approved the entry meanwhile: never move it back.
  const ref = payments(db).doc(reference);
  await db.runTransaction(async firestore => {
    if ((await firestore.get(ref)).get('status') === 'approved') delete update.status;
    firestore.update(ref, update);
  });
  return request.channel === 'hosted_page'
    ? { reference, status: 'pending', url: token.url }
    : { reference, status: 'pending' };
}

module.exports = { startPayment, normalizeBeninPhone, fedapayMode, parseRequest };
