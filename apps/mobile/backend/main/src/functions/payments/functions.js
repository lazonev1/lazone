// Deployed functions for payments. The logic lives in start.js, webhook.js,
// reconcile.js and ledger.js, which take Firestore and the FedaPay API as
// arguments so tests can call them directly.
//
// Deploying needs FEDAPAY_SECRET_KEY and FEDAPAY_WEBHOOK_SECRET set on the
// project (docs/verification-foundation.md, owner actions).
const { HttpsError, onCall, onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { PAYMENTS_RETURN_URL, REGION } = require('./config');
const { fedapayApi } = require('./fedapay');
const { FEDAPAY_SECRET_KEY, FEDAPAY_WEBHOOK_SECRET } = require('./fedapayClient');
const { PaymentError } = require('./ledger');
const { reconcilePayments } = require('./reconcile');
const { startPayment: start } = require('./start');
const { handleWebhook } = require('./webhook');

async function handle(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof PaymentError) {
      throw new HttpsError(error.code, error.reason, { reason: error.reason, ...error.details });
    }
    if (error instanceof HttpsError) throw error;
    // Transaction contention surfaces as ABORTED (10): ask the client to retry.
    if (error && error.code === 10) throw new HttpsError('aborted', 'Try again.', { reason: 'changed_concurrently' });
    logger.error(`Payment request failed: ${error && error.stack ? error.stack : error}`);
    throw new HttpsError('internal', 'Something went wrong.', { reason: 'internal' });
  }
}

// Called from the web page; the code checks the caller itself.
const startPayment = onCall({ region: REGION, invoker: 'public', secrets: [FEDAPAY_SECRET_KEY] }, request => handle(() => {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.', { reason: 'unauthenticated' });
  return start(getFirestore(), fedapayApi(), uid, request.data, {
    secretKey: FEDAPAY_SECRET_KEY.value(),
    callbackBaseUrl: PAYMENTS_RETURN_URL.value(),
  });
}));

// FedaPay calls this; the signature is the authentication.
const fedapayWebhook = onRequest(
  { region: REGION, invoker: 'public', secrets: [FEDAPAY_SECRET_KEY, FEDAPAY_WEBHOOK_SECRET] },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ error: 'method_not_allowed' });
      return;
    }
    try {
      const { status, body } = await handleWebhook(getFirestore(), fedapayApi(), {
        rawBody: req.rawBody,
        signature: req.get('x-fedapay-signature'),
        secret: FEDAPAY_WEBHOOK_SECRET.value(),
      });
      res.status(status).json(body);
    } catch (error) {
      logger.error(`FedaPay webhook failed: ${error && error.stack ? error.stack : error}`);
      res.status(500).json({ error: 'internal' });
    }
  },
);

const reconcilePendingPayments = onSchedule(
  { region: REGION, schedule: 'every 60 minutes', secrets: [FEDAPAY_SECRET_KEY] },
  async () => {
    const result = await reconcilePayments(getFirestore(), fedapayApi());
    logger.info('Payment reconciliation ran.', result);
  },
);

module.exports = { startPayment, fedapayWebhook, reconcilePendingPayments };
