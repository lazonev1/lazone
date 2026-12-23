// Payments logic without Firestore or the network: phone numbers, carrier
// modes, request parsing, and the FedaPay endpoint calls through a stub.
const assert = require('node:assert/strict');
const { FedaPayError } = require('../payments/fedapayClient');
const { fedapayApi, toTransaction, unwrap } = require('../payments/fedapay');
const { isLedgerReference, merchantReference, FROM_FEDAPAY } = require('../payments/ledger');
const { fedapayMode, normalizeBeninPhone, parseRequest } = require('../payments/start');
const verificationPurpose = require('../payments/verificationPurpose');

async function main() {
  // Benin numbers: 10 digits starting with 01, with or without the country code.
  for (const input of ['0197000000', '01 97 00 00 00', '01.97.00.00.00', '+229 01 97 00 00 00', '0022901970000 00', '2290197000000']) {
    assert.equal(normalizeBeninPhone(input), '0197000000', input);
  }
  for (const input of ['97000000', '+22997000000', '0297000000', '019700000', '01970000000', '', null, 12345678, '+33 6 12 34 56 78']) {
    assert.equal(normalizeBeninPhone(input), null, String(input));
  }
  assert.equal(normalizeBeninPhone('64000001', 'sandbox'), '64000001', 'sandbox test number');
  assert.equal(normalizeBeninPhone('64000001', 'live'), null, 'test number refused live');

  // Carrier modes: live per carrier; the sandbox has one fake mode.
  assert.equal(fedapayMode('mtn', 'live'), 'mtn_open');
  assert.equal(fedapayMode('moov', 'live'), 'moov');
  assert.equal(fedapayMode('celtiis', 'live'), 'sbin');
  assert.equal(fedapayMode('celtiis', 'sandbox'), 'momo_test');

  // Request parsing.
  const purpose = { type: 'verification', id: 'app123' };
  assert.deepEqual(parseRequest({ purpose, channel: 'hosted_page', acceptNoRefund: true }, 'live').purpose, purpose);
  const request = parseRequest({ purpose, channel: 'payment_request', carrier: 'moov', phone: '01 97 00 00 00', acceptNoRefund: true }, 'live');
  assert.equal(request.phone, '0197000000');
  assert.equal(request.carrier, 'moov');
  const reasons = [
    [{ purpose: { type: 'other', id: 'a' }, channel: 'hosted_page' }, 'purpose_invalid'],
    [{ purpose: { type: 'verification', id: 'a/b' }, channel: 'hosted_page' }, 'purpose_invalid'],
    [{ purpose: { type: 'toString', id: 'a' }, channel: 'hosted_page' }, 'purpose_invalid'],
    [{ purpose, channel: 'card' }, 'channel_invalid'],
    [{ purpose, channel: 'hosted_page' }, 'terms_not_accepted'],
    [{ purpose, channel: 'hosted_page', acceptNoRefund: 'yes' }, 'terms_not_accepted'],
    [{ purpose, channel: 'payment_request', carrier: 'orange', phone: '0197000000', acceptNoRefund: true }, 'carrier_invalid'],
    [{ purpose, channel: 'payment_request', carrier: 'mtn', phone: '97000000', acceptNoRefund: true }, 'phone_invalid'],
    [undefined, 'purpose_invalid'],
  ];
  for (const [data, reason] of reasons) {
    assert.throws(() => parseRequest(data, 'live'), error => error.reason === reason, reason);
  }

  // Merchant references.
  assert.equal(merchantReference(verificationPurpose, 'app123', 2), 'ver_app123_2');
  assert.ok(isLedgerReference('ver_app123_2'));
  for (const reference of ['ver_app123_0', 'ver_app_123_1', 'CMD-1', '', null, 'ver_app123_1x']) {
    assert.equal(isLedgerReference(reference), false, String(reference));
  }
  assert.equal(FROM_FEDAPAY.transferred, 'approved');
  assert.equal(FROM_FEDAPAY.refunded, 'approved');
  assert.equal(FROM_FEDAPAY.unknown, undefined);

  // Responses: wrapped by class, or bare.
  assert.deepEqual(unwrap({ 'v1/transaction': { id: 1 } }, 'v1/transaction'), { id: 1 });
  assert.deepEqual(unwrap({ id: 1 }, 'v1/transaction'), { id: 1 });
  const transaction = toTransaction({ 'v1/transaction': {
    id: '42', status: 'approved', amount: 5000, merchant_reference: 'ver_a_1', mode: 'mtn_open', fees: 90,
    receipt_url: 'https://fedapay.test/receipt', customer_id: 9, last_error_code: 'NO_ERROR',
  } });
  assert.deepEqual(transaction, {
    id: 42, status: 'approved', amount: 5000, merchantReference: 'ver_a_1', mode: 'mtn_open', fees: 90,
    receiptUrl: 'https://fedapay.test/receipt', customerId: 9, lastErrorCode: 'NO_ERROR',
  });
  assert.throws(() => toTransaction({ 'v1/transaction': {} }), FedaPayError);

  // Endpoint calls.
  const calls = [];
  const replies = [];
  const stub = async (method, path, body) => {
    calls.push({ method, path, body });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply;
  };
  const api = fedapayApi(stub);

  replies.push({ 'v1/transaction': { id: 7, status: 'pending', amount: 5000, merchant_reference: 'ver_a_1' } });
  const created = await api.createTransaction({ amountXof: 5000, description: 'Fee', merchantReference: 'ver_a_1', callbackUrl: 'https://x.test/?payment=ver_a_1' });
  assert.equal(created.id, 7);
  assert.deepEqual(calls.at(-1), { method: 'POST', path: '/transactions', body: {
    description: 'Fee', amount: 5000, currency: { iso: 'XOF' }, callback_url: 'https://x.test/?payment=ver_a_1',
    merchant_reference: 'ver_a_1', custom_metadata: { merchant_reference: 'ver_a_1' },
  } });

  replies.push({ token: 'tok', url: 'https://process.fedapay.test/tok' });
  assert.deepEqual(await api.createToken(7), { token: 'tok', url: 'https://process.fedapay.test/tok' });
  assert.equal(calls.at(-1).path, '/transactions/7/token');
  replies.push({});
  await assert.rejects(api.createToken(7), FedaPayError);

  replies.push({ message: 'success' });
  await api.sendMobileMoneyRequest('mtn_open', 'tok', '0197000000');
  assert.deepEqual(calls.at(-1), { method: 'POST', path: '/mtn_open', body: { token: 'tok', phone_number: { number: '0197000000', country: 'BJ' } } });

  replies.push({ 'v1/transaction': { id: 7, status: 'declined', amount: 5000 } });
  assert.equal((await api.getTransaction(7)).status, 'declined');
  assert.deepEqual(calls.at(-1), { method: 'GET', path: '/transactions/7', body: undefined });

  replies.push({ 'v1/customer': { id: 9, firstname: ' Afi ', lastname: 'Dossou' } });
  assert.equal(await api.getCustomerName(9), 'Afi Dossou');
  assert.deepEqual(calls.at(-1), { method: 'GET', path: '/customers/9', body: undefined });
  replies.push({ 'v1/customer': { id: 9, firstname: 'Unknown', lastname: 'Unknown' } });
  assert.equal(await api.getCustomerName(9), null, 'FedaPay has no name');
  replies.push({ 'v1/customer': { id: 9, firstname: null, lastname: '' } });
  assert.equal(await api.getCustomerName(9), null);

  replies.push(new FedaPayError('not found', { status: 404 }));
  assert.equal(await api.findByMerchantReference('ver_a_2'), null);
  assert.equal(calls.at(-1).path, '/transactions/merchant/ver_a_2');
  replies.push(new FedaPayError('down', { status: 503 }));
  await assert.rejects(api.findByMerchantReference('ver_a_2'), error => error.status === 503);

  console.log('Payments logic passed: phone numbers, modes, requests, references and FedaPay calls.');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
