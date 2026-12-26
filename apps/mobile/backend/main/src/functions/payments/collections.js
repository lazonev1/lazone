// Collections owned by payments. Clients cannot write any of them (see
// firestore.rules); only these Cloud Functions do, through the Admin SDK.
//
// Payments know what they pay for only through each entry's `purpose`; they
// never read or write another feature's collections.
module.exports = {
  // Ledger. Document ID = the FedaPay merchant_reference.
  PAYMENTS: 'payments',
  // FedaPay webhook deliveries already handled.
  FEDAPAY_EVENTS: 'fedapayEvents',
};
