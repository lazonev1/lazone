// Collections owned by provider verification. Clients cannot write any of them
// (see firestore.rules); only these Cloud Functions do, through the Admin SDK.
//
// Verification never reads or writes payment collections: a fee is settled
// through verification's own entry point (docs/provider-verification.md).
module.exports = {
  // Readable by its provider: never put reviewer names or notes in it.
  VERIFICATION_APPLICATIONS: 'verificationApplications',
  // Server-only: the reviewer's side of an application (same document ID).
  VERIFICATION_REVIEWS: 'verificationReviews',
  // Server-only: staff who opened the queue, to know whom to alert.
  VERIFICATION_REVIEWERS: 'verificationReviewers',
  // Server-only: audit log.
  VERIFICATION_EVENTS: 'verificationEvents',
  // The badge, by provider uid. Separate from publicProfiles and providers,
  // which their owners write.
  VERIFIED_PROVIDERS: 'verifiedProviders',
};
