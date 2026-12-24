// What a payment can pay for. Each purpose has an adapter that says what's due
// and is told when the money arrived. Payments knows nothing else about it.
//
//   type          stored in the ledger entry's purpose
//   prefix        start of the merchant reference: `${prefix}_${id}_${attempt}`
//   description   shown on FedaPay's page and receipt
//   due(db, id)   -> { payable, uid?, amountXof? }
//   settle(db, id, { reference, amountXof }) -> { applied, reason? }
const verification = require('./verificationPurpose');

const PURPOSES = { [verification.type]: verification };

function purposeAdapter(type) {
  return Object.prototype.hasOwnProperty.call(PURPOSES, type) ? PURPOSES[type] : null;
}

module.exports = { purposeAdapter, PURPOSES };
