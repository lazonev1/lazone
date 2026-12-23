// FedaPay endpoints used by payments, on top of fedapayClient.js. Every function
// takes `request` (fedapayRequest, or a stub in tests) and returns plain objects.
//
// FedaPay wraps single resources by class, `{ "v1/transaction": { ... } }`, as
// its own SDK expects; unwrap() also accepts a bare object.
const { FedaPayError, fedapayRequest } = require('./fedapayClient');

function unwrap(body, key) {
  if (body && typeof body === 'object' && body[key] && typeof body[key] === 'object') return body[key];
  return body;
}

// The fields payments relies on, from a FedaPay transaction.
function toTransaction(raw) {
  const transaction = unwrap(raw, 'v1/transaction');
  if (!transaction || !Number.isInteger(Number(transaction.id))) {
    throw new FedaPayError('FedaPay returned a transaction without an id');
  }
  return {
    id: Number(transaction.id),
    status: typeof transaction.status === 'string' ? transaction.status : null,
    amount: Number(transaction.amount),
    merchantReference: typeof transaction.merchant_reference === 'string' ? transaction.merchant_reference : null,
    mode: typeof transaction.mode === 'string' ? transaction.mode : null,
    fees: Number.isFinite(Number(transaction.fees)) ? Number(transaction.fees) : null,
    receiptUrl: typeof transaction.receipt_url === 'string' ? transaction.receipt_url : null,
    customerId: Number.isInteger(transaction.customer_id) ? transaction.customer_id : null,
    lastErrorCode: typeof transaction.last_error_code === 'string' ? transaction.last_error_code : null,
  };
}

function fedapayApi(request = fedapayRequest) {
  return {
    async createTransaction({ amountXof, description, merchantReference, callbackUrl }) {
      return toTransaction(await request('POST', '/transactions', {
        description,
        amount: amountXof,
        currency: { iso: 'XOF' },
        callback_url: callbackUrl,
        merchant_reference: merchantReference,
        custom_metadata: { merchant_reference: merchantReference },
      }));
    },

    // A payment token for the hosted page, also needed for a Mobile Money request.
    async createToken(transactionId) {
      const body = unwrap(await request('POST', `/transactions/${transactionId}/token`, undefined), 'v1/token');
      if (!body || typeof body.token !== 'string') throw new FedaPayError('FedaPay returned no payment token');
      return { token: body.token, url: typeof body.url === 'string' ? body.url : null };
    },

    // Asks the payer's phone to approve the payment.
    async sendMobileMoneyRequest(mode, token, phoneNumber) {
      await request('POST', `/${mode}`, { token, phone_number: { number: phoneNumber, country: 'BJ' } });
    },

    async getTransaction(transactionId) {
      return toTransaction(await request('GET', `/transactions/${transactionId}`, undefined));
    },

    // The name of the transaction's customer, the person paying. FedaPay
    // writes "Unknown" when it has no name: that counts as none (null).
    async getCustomerName(customerId) {
      const customer = unwrap(await request('GET', `/customers/${customerId}`, undefined), 'v1/customer') || {};
      const name = [customer.firstname, customer.lastname]
        .filter(part => typeof part === 'string').map(part => part.trim())
        .filter(part => part && part.toLowerCase() !== 'unknown').join(' ');
      return name.slice(0, 200) || null;
    },

    // null when FedaPay has no transaction with this reference.
    async findByMerchantReference(merchantReference) {
      try {
        return toTransaction(await request('GET', `/transactions/merchant/${merchantReference}`, undefined));
      } catch (error) {
        if (error instanceof FedaPayError && error.status === 404) return null;
        throw error;
      }
    },
  };
}

module.exports = { fedapayApi, toTransaction, unwrap };
