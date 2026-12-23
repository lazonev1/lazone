// Settings for payments (docs/provider-verification.md, "Payment").
const { defineString } = require('firebase-functions/params');

// Where FedaPay's hosted page sends the payer back. The web page reads the
// `payment` query parameter and shows that payment's status.
const PAYMENTS_RETURN_URL = defineString('PAYMENTS_RETURN_URL', {
  default: 'https://lazonev1-5da5a.web.app/',
  description: 'Web page FedaPay returns to after the hosted payment page.',
});

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

module.exports = {
  PAYMENTS_RETURN_URL,
  REGION: 'us-central1',
  CARRIERS: ['mtn', 'moov', 'celtiis'],
  // FedaPay modes for a Mobile Money request without redirection, Benin.
  // The sandbox has a single fake mode for every carrier.
  LIVE_MODES: { mtn: 'mtn_open', moov: 'moov', celtiis: 'sbin' },
  SANDBOX_MODE: 'momo_test',
  // A pending FedaPay transaction expires after 24 hours; a new attempt is
  // created only after that.
  TRANSACTION_LIFETIME_MS: 24 * HOUR_MS,
  // Mobile Money requests to the phone, per ledger entry.
  REQUEST_MIN_INTERVAL_MS: 20 * 1000,
  REQUEST_WINDOW_MS: HOUR_MS,
  REQUEST_MAX_PER_WINDOW: 5,
  // The hourly reconciliation asks FedaPay about entries pending this long.
  RECONCILE_AFTER_MS: 15 * MINUTE_MS,
  // FedaPay may add the receipt link after approval; the reconciliation looks for
  // a missing one this long.
  RECEIPT_LOOKUP_MS: 24 * HOUR_MS,
  // Handled webhook deliveries are kept this long (Firestore TTL on expireAt).
  EVENT_RETENTION_MS: 30 * 24 * HOUR_MS,
};
