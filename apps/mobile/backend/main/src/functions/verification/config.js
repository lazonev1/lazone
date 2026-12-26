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

// The latest a review may be decided, in hours of calendar time, weekends
// included. Set only in the functions' .env file, with no default here, so there
// is one place to change it; the alert, call times and web page follow. Reviews
// already started keep their deadline.
const VERIFICATION_REVIEW_HOURS = defineInt('VERIFICATION_REVIEW_HOURS', {
  description: 'Hours reviewers have, at the latest, to decide on a verification application.',
});

// Read on each call: a parameter has no value yet while functions load.
function reviewWindowMs() {
  const hours = VERIFICATION_REVIEW_HOURS.value();
  if (!(hours > 0)) throw new Error('Set VERIFICATION_REVIEW_HOURS in the functions .env file');
  return hours * HOUR_MS;
}

// Reviewers are alerted when a quarter of the window is left.
const reviewAlertMs = () => reviewWindowMs() / 4;

module.exports = {
  VERIFICATION_FEE_XOF,
  REGION: 'us-central1',
  // An application is "open" while it can still change or be decided.
  OPEN_STATUSES: ['draft', 'awaiting_fee', 'in_review', 'changes_requested'],
  reviewWindowMs,
  reviewAlertMs,
  // Change requests per application. A problem after the last one is a rejection.
  MAX_CHANGE_REQUESTS: 2,
  // An application with no reply to a change request closes, after a warning.
  CHANGES_EXPIRY_MS: 14 * DAY_MS,
  CHANGES_WARNING_MS: 11 * DAY_MS,
  // Documents are kept this long after a decision, as the consent text says.
  RETENTION_MS: 90 * DAY_MS,
  // After a rejection. Fraud blocks reapplying for good.
  REAPPLY_AFTER_MS: 30 * DAY_MS,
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
  // Call times end with the review window, or with the review time left when
  // answering a change request, but always leave this much to choose from.
  CALL_WINDOW_MIN_MS: DAY_MS,
};
