// The verification fee as a payment purpose. The only file in payments that
// imports verification, and only its fee entry point (pnpm test:boundaries).
const { feeDue, settleFee } = require('../verification/fees');

module.exports = {
  type: 'verification',
  prefix: 'ver',
  description: 'LaZone verification fee',

  async due(db, applicationId) {
    return feeDue(db, applicationId);
  },

  async settle(db, applicationId, { reference, amountXof }) {
    return settleFee(db, applicationId, { source: 'payment', reference, amountXof });
  },
};
