// Collections owned by provider verification. Clients cannot write any of them
// (see firestore.rules); only these Cloud Functions do, through the Admin SDK.
module.exports = {
  VERIFICATION_APPLICATIONS: 'verificationApplications',
  VERIFICATION_PAYMENTS: 'verificationPayments',
  VERIFICATION_EVENTS: 'verificationEvents',
  FEDAPAY_EVENTS: 'fedapayEvents',
  WEB_SIGN_IN_CODES: 'webSignInCodes',
  WEB_SIGN_IN_LIMITS: 'webSignInLimits',
};
