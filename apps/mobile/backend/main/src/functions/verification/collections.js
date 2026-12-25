// Collections owned by provider verification. Clients cannot write any of them
// (see firestore.rules); only these Cloud Functions do, through the Admin SDK.
//
// Verification never reads or writes payment collections: a fee is settled
// through verification's own entry point (docs/provider-verification.md).
module.exports = {
  VERIFICATION_APPLICATIONS: 'verificationApplications',
  VERIFICATION_EVENTS: 'verificationEvents',
};
