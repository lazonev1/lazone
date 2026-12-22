// Settings for provider verification (docs/provider-verification.md).
const { defineInt } = require('firebase-functions/params');

// The verification fee in FCFA. 0 means no fee: a submitted application goes
// straight to review. Set per project in the functions' .env.<projectId> file.
const VERIFICATION_FEE_XOF = defineInt('VERIFICATION_FEE_XOF', {
  default: 0,
  description: 'Verification fee in FCFA; 0 for no fee.',
});

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

module.exports = {
  VERIFICATION_FEE_XOF,
  REGION: 'us-central1',
  // An application is "open" while it can still change or be decided.
  OPEN_STATUSES: ['draft', 'awaiting_fee', 'in_review', 'changes_requested'],
  REVIEW_DEADLINE_MS: 48 * HOUR_MS,
  // Drafts untouched this long are deleted with their documents, after a warning.
  DRAFT_EXPIRY_MS: 30 * DAY_MS,
  DRAFT_WARNING_MS: 25 * DAY_MS,
  // Unpaid submissions close after these many business days, after a warning.
  UNPAID_EXPIRY_BUSINESS_DAYS: 7,
  UNPAID_WARNING_BUSINESS_DAYS: 5,
  // Call times the provider offers for the review call.
  MIN_CALL_SLOTS: 2,
  MAX_CALL_SLOTS: 3,
  CALL_SLOT_MIN_LEAD_MS: HOUR_MS,
  CALL_SLOT_MAX_AHEAD_MS: 30 * DAY_MS,
};
