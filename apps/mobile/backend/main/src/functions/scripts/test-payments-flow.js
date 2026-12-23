// Payments end to end against the Auth, Firestore and Functions emulators, with
// a fake FedaPay server in this process. Runs under `test:payments:emulator`
// (project demo-payments: fee 5,000 FCFA, sandbox key, FedaPay at :9333).
//
// Covers the design's list: one transaction per purpose, retries on the same
// transaction, duplicate and out-of-order webhooks, the hosted page, the hourly
// reconciliation, a late receipt link, a crash between approval and fulfilment, a payment arriving
// on a draft or after the application closed, expiry, and concurrent starts.
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');
const http = require('node:http');
const { deleteApp, initializeApp } = require('firebase-admin/app');
const { Timestamp, getFirestore } = require('firebase-admin/firestore');

const projectId = process.env.GCLOUD_PROJECT;
const host = '127.0.0.1';
const FAKE_PORT = 9333;
const SECRET_KEY = 'sk_sandbox_emulator';
const WEBHOOK_SECRET = 'wh_sandbox_emulator';
const FEE = 5000;
const HOUR = 60 * 60 * 1000;
const functionsUrl = name => `http://${host}:5001/${projectId}/us-central1/${name}`;

// ---- Fake FedaPay -------------------------------------------------------------
const fake = { transactions: new Map(), requests: [], reads: [], nextId: 1000, approveAmount: null };
const SUCCESS_NUMBERS = new Set(['64000001', '66000001']);
const wrap = transaction => ({ 'v1/transaction': transaction });

function fakeFedaPay() {
  return http.createServer((req, res) => {
    let raw = '';
    req.on('data', chunk => { raw += chunk; });
    req.on('end', () => {
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.headers.authorization !== `Bearer ${SECRET_KEY}`) return send(401, { message: 'Unauthorized' });
      const body = raw ? JSON.parse(raw) : undefined;
      const path = req.url.replace(/^\/v1/, '');
      let match;
      if (req.method === 'POST' && path === '/transactions') {
        if ([...fake.transactions.values()].some(t => t.merchant_reference === body.merchant_reference)) {
          return send(422, { message: 'merchant_reference already taken' });
        }
        const transaction = {
          id: fake.nextId++, status: 'pending', amount: body.amount, merchant_reference: body.merchant_reference,
          description: body.description, callback_url: body.callback_url, mode: null, fees: null, receipt_url: null, customer_id: 77, // no name: "Unknown Unknown"
        };
        fake.transactions.set(transaction.id, transaction);
        return send(201, wrap(transaction));
      }
      if (req.method === 'POST' && (match = path.match(/^\/transactions\/(\d+)\/token$/))) {
        const transaction = fake.transactions.get(Number(match[1]));
        if (!transaction) return send(404, { message: 'Not found' });
        return send(200, { token: `tok_${transaction.id}`, url: `https://process.fedapay.test/tok_${transaction.id}` });
      }
      if (req.method === 'POST' && path === '/momo_test') {
        const transaction = fake.transactions.get(Number(String(body.token).replace('tok_', '')));
        if (!transaction) return send(404, { message: 'Not found' });
        fake.requests.push({ transactionId: transaction.id, number: body.phone_number.number, country: body.phone_number.country });
        // Sandbox: two numbers succeed, any other is declined.
        if (SUCCESS_NUMBERS.has(body.phone_number.number)) approve(transaction.id);
        else transaction.status = 'declined';
        transaction.mode = 'momo_test';
        return send(200, { message: 'success' });
      }
      if (req.method === 'GET' && (match = path.match(/^\/transactions\/merchant\/(.+)$/))) {
        const transaction = [...fake.transactions.values()].find(t => t.merchant_reference === match[1]);
        return transaction ? send(200, wrap(transaction)) : send(404, { message: 'Not found' });
      }
      if (req.method === 'GET' && (match = path.match(/^\/transactions\/(\d+)$/))) {
        fake.reads.push(Number(match[1]));
        const transaction = fake.transactions.get(Number(match[1]));
        return transaction ? send(200, wrap(transaction)) : send(404, { message: 'Not found' });
      }
      if (req.method === 'GET' && path === '/customers/78') return send(200, { 'v1/customer': { id: 78, firstname: 'Afi', lastname: 'Dossou' } });
      if (req.method === 'GET' && path === '/customers/77') {
        if (fake.customerDown) return send(503, { message: 'Down' });
        return send(200, { 'v1/customer': { id: 77, firstname: 'Unknown', lastname: 'Unknown' } });
      }
      return send(404, { message: `No route ${req.method} ${req.url}` });
    });
  });
}

function approve(id, amount = null) {
  const transaction = fake.transactions.get(id);
  transaction.status = 'approved';
  if (amount !== null) transaction.amount = amount;
  transaction.fees = 90;
  transaction.receipt_url = `https://fedapay.test/receipts/${id}`;
}
const transactionsFor = reference => [...fake.transactions.values()].filter(t => t.merchant_reference.startsWith(reference));

// ---- Helpers -------------------------------------------------------------------
async function signUp(email) {
  const response = await fetch(`http://${host}:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'secret-123', returnSecureToken: true }),
  });
  const body = await response.json();
  assert.ok(body.idToken, JSON.stringify(body));
  return { uid: body.localId, token: body.idToken };
}

// Calls a callable over HTTP. Returns { data } or { error: { status, reason } }.
async function call(name, data, user) {
  const response = await fetch(functionsUrl(name), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(user ? { Authorization: `Bearer ${user.token}` } : {}) },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  if (body.error) return { error: { status: body.error.status, reason: body.error.details && body.error.details.reason } };
  return { data: body.result };
}

async function expectError(promise, status, reason, label) {
  const { error } = await promise;
  assert.ok(error, `${label}: should fail`);
  assert.equal(error.status, status, `${label}: ${JSON.stringify(error)}`);
  if (reason) assert.equal(error.reason, reason, `${label}: reason`);
}

function sign(body, timestamp = Math.floor(Date.now() / 1000)) {
  return `t=${timestamp},s=${createHmac('sha256', WEBHOOK_SECRET).update(`${timestamp}.${body}`).digest('hex')}`;
}

async function webhook(name, transactionId, { signature, body } = {}) {
  const payload = body || JSON.stringify({ name, entity: { id: transactionId, status: 'ignored-by-server' } });
  const response = await fetch(functionsUrl('fedapayWebhook'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-FEDAPAY-SIGNATURE': signature || sign(payload) },
    body: payload,
  });
  return { status: response.status, body: await response.json() };
}

async function run() {
  assert.match(projectId || '', /^demo-payments/, 'run under test:payments:emulator');
  process.env.FUNCTIONS_EMULATOR = 'true';
  process.env.FEDAPAY_TEST_API_BASE = `http://${host}:${FAKE_PORT}/v1`;
  const server = fakeFedaPay();
  await new Promise(resolve => server.listen(FAKE_PORT, host, resolve));

  const app = initializeApp({ projectId }, `payments-${Date.now()}`);
  const db = getFirestore(app);
  const run = `${Date.now()}`;
  const ts = date => Timestamp.fromDate(date);
  const steps = [];
  const step = name => { steps.push(name); console.log(`ok - ${name}`); };

  const provider = await signUp(`payer-${run}@example.com`);
  const other = await signUp(`other-${run}@example.com`);

  async function application(name, fields = {}, uid = provider.uid) {
    const id = `${name}${run}`;
    await db.collection('verificationApplications').doc(id).set({
      uid, status: 'awaiting_fee', feeDueXof: FEE, documents: [], createdAt: ts(new Date()), updatedAt: ts(new Date()), ...fields,
    });
    return id;
  }
  const applicationData = async id => (await db.collection('verificationApplications').doc(id).get()).data();
  const entry = async reference => (await db.collection('payments').doc(reference).get()).data();
  const purpose = id => ({ type: 'verification', id });
  const momo = (id, phone) => ({ purpose: purpose(id), channel: 'payment_request', carrier: 'mtn', phone, acceptNoRefund: true });
  const hostedPage = id => ({ purpose: purpose(id), channel: 'hosted_page', acceptNoRefund: true });

  // ---- Refusals before any money moves.
  const a = await application('appa');
  await expectError(call('startPayment', momo(a, '64000001')), 'UNAUTHENTICATED', 'unauthenticated', 'signed out');
  await expectError(call('startPayment', { ...momo(a, '64000001'), carrier: 'orange' }, provider), 'INVALID_ARGUMENT', 'carrier_invalid', 'carrier');
  await expectError(call('startPayment', momo(a, '12'), provider), 'INVALID_ARGUMENT', 'phone_invalid', 'phone');
  await expectError(call('startPayment', { ...momo(a, '64000001'), acceptNoRefund: false }, provider), 'FAILED_PRECONDITION', 'terms_not_accepted', 'no-refund rule not accepted');
  await expectError(call('startPayment', momo(a, '64000001'), other), 'NOT_FOUND', 'purpose_not_found', 'someone else\'s application');
  const waived = await application('waived', { status: 'in_review', fee: { source: 'waiver', amountXof: 0, reference: 'waiver:x' } });
  await expectError(call('startPayment', momo(waived, '64000001'), provider), 'FAILED_PRECONDITION', 'nothing_due', 'fee already waived');
  assert.equal(fake.transactions.size, 0, 'no FedaPay transaction for a refusal');
  step('refusals: signed out, carrier, phone, no-refund rule not accepted, another provider\'s application, nothing due; no transaction created');

  // ---- A declined request, then a retry that pays the same transaction.
  const declined = await call('startPayment', momo(a, '97000001'), provider);
  assert.deepEqual(declined.data, { reference: `ver_${a}_1`, status: 'pending' });
  let ledger = await entry(`ver_${a}_1`);
  assert.equal(ledger.amountXof, FEE);
  assert.equal(ledger.channel, 'payment_request');
  assert.equal(ledger.carrier, 'mtn');
  assert.equal(ledger.fedapayMode, 'momo_test');
  assert.equal(ledger.phone, '+22997000001');
  assert.equal(ledger.uid, provider.uid);
  assert.ok(ledger.noRefundAcceptedAt, 'acceptance of the no-refund rule recorded');
  assert.deepEqual(fake.requests.at(-1), { transactionId: ledger.fedapayTransactionId, number: '97000001', country: 'BJ' });
  const [created] = transactionsFor(`ver_${a}_`);
  assert.equal(created.amount, FEE);
  assert.match(created.callback_url, new RegExp(`\\?payment=ver_${a}_1$`));
  step('Mobile Money request: ledger entry ver_<id>_1, amount, carrier, mode and number recorded; FedaPay asked once');

  fake.transactions.get(created.id).status = 'pending';
  await expectError(call('startPayment', momo(a, '64000001'), provider), 'RESOURCE_EXHAUSTED', 'request_too_soon', 'second request at once');
  step('a second request within 20 seconds of one still waiting on the phone is refused');
  fake.transactions.get(created.id).status = 'declined';

  // FedaPay declined the first request; no webhook yet. The retry refreshes the
  // entry first, so it isn't held back by the 20-second gap.
  const paid = await call('startPayment', momo(a, '64000001'), provider);
  assert.equal(paid.data.reference, `ver_${a}_1`);
  assert.equal(transactionsFor(`ver_${a}_`).length, 1, 'the retry pays the same transaction');
  assert.equal((await entry(`ver_${a}_1`)).status, 'pending', 'approval waits for FedaPay');
  assert.equal((await applicationData(a)).status, 'awaiting_fee');
  step('retry after a decline reuses the same FedaPay transaction');

  // ---- Webhooks.
  const transactionA = (await entry(`ver_${a}_1`)).fedapayTransactionId;
  const forged = await webhook('transaction.approved', transactionA, { signature: 't=1,s=' + '0'.repeat(64) });
  assert.equal(forged.status, 401);
  const tampered = JSON.stringify({ name: 'transaction.approved', entity: { id: transactionA } });
  assert.equal((await webhook(null, null, { body: tampered, signature: sign(`${tampered} `) })).status, 401);
  assert.equal((await entry(`ver_${a}_1`)).status, 'pending');
  step('webhooks with a wrong signature are refused (401) and change nothing');

  const approvedBody = JSON.stringify({ name: 'transaction.approved', entity: { id: transactionA, status: 'approved' } });
  const delivered = await webhook(null, null, { body: approvedBody });
  assert.deepEqual(delivered, { status: 200, body: { result: 'applied' } });
  ledger = await entry(`ver_${a}_1`);
  assert.equal(ledger.status, 'approved');
  assert.equal(ledger.fulfilment, 'applied');
  assert.equal(ledger.fees, 90);
  assert.equal(ledger.receiptUrl, `https://fedapay.test/receipts/${transactionA}`);
  assert.equal(ledger.payerName, undefined, 'FedaPay\'s "Unknown Unknown" is not kept as a name');
  let appA = await applicationData(a);
  assert.equal(appA.status, 'in_review');
  assert.deepEqual({ source: appA.fee.source, reference: appA.fee.reference, amountXof: appA.fee.amountXof },
    { source: 'payment', reference: `ver_${a}_1`, amountXof: FEE });
  step('approved webhook: ledger approved and fulfilled, application in review with the payment as its fee');

  assert.deepEqual(await webhook(null, null, { body: approvedBody }), { status: 200, body: { result: 'duplicate' } });
  const later = Math.floor(Date.now() / 1000) + 5;
  assert.deepEqual(await webhook(null, null, { body: approvedBody, signature: sign(approvedBody, later) }), { status: 200, body: { result: 'duplicate' } });
  fake.transactions.get(transactionA).status = 'declined';
  assert.equal((await webhook('transaction.declined', transactionA)).status, 200);
  assert.equal((await entry(`ver_${a}_1`)).status, 'approved', 'never moves back from approved');
  fake.transactions.get(transactionA).status = 'approved';
  const events = await db.collection('verificationEvents').where('applicationId', '==', a).get();
  assert.equal(events.docs.filter(doc => doc.get('action') === 'fee_settled').length, 1, 'fee settled exactly once');
  step('repeated and re-signed deliveries are skipped; a late "declined" doesn\'t undo approval; fee settled once');

  const again = await call('startPayment', momo(a, '64000001'), provider);
  assert.deepEqual(again.data, { reference: `ver_${a}_1`, status: 'approved' });
  assert.equal(transactionsFor(`ver_${a}_`).length, 1);
  step('starting again after approval returns the approved payment and charges nothing');

  // ---- Hosted page, settled by the hourly reconciliation (no webhook).
  const { reconcilePayments } = require('../payments/reconcile');
  const { fedapayApi } = require('../payments/fedapay');
  const { fedapayRequest } = require('../payments/fedapayClient');
  const api = fedapayApi((method, path, body) => fedapayRequest(method, path, body, { secretKey: SECRET_KEY }));
  const b = await application('appb');
  const hosted = await call('startPayment', hostedPage(b), provider);
  const transactionB = (await entry(`ver_${b}_1`)).fedapayTransactionId;
  assert.deepEqual(hosted.data, { reference: `ver_${b}_1`, status: 'pending', url: `https://process.fedapay.test/tok_${transactionB}` });
  assert.equal((await entry(`ver_${b}_1`)).channel, 'hosted_page');
  approve(transactionB);
  let result = await reconcilePayments(db, api);
  assert.equal((await entry(`ver_${b}_1`)).status, 'pending', 'recent entries are left to the webhook');
  await db.collection('payments').doc(`ver_${b}_1`).update({ updatedAt: ts(new Date(Date.now() - HOUR)) });
  result = await reconcilePayments(db, api);
  assert.ok(result.updated >= 1 && result.fulfilled >= 1, JSON.stringify(result));
  assert.equal((await entry(`ver_${b}_1`)).fulfilment, 'applied');
  assert.equal((await applicationData(b)).status, 'in_review');
  step('hosted page returns FedaPay\'s URL; the reconciliation settles it without a webhook after 15 minutes');

  // ---- FedaPay adds the receipt link some time after approval.
  const r = await application('appr');
  await call('startPayment', hostedPage(r), provider);
  const receiptRef = db.collection('payments').doc(`ver_${r}_1`);
  const transactionR = (await receiptRef.get()).get('fedapayTransactionId');
  const readsOfR = () => fake.reads.filter(id => id === transactionR).length;
  approve(transactionR);
  fake.transactions.get(transactionR).receipt_url = null;
  fake.customerDown = true;
  await webhook('transaction.approved', transactionR);
  fake.customerDown = false;
  assert.equal((await entry(`ver_${r}_1`)).fulfilment, 'applied');
  await reconcilePayments(db, api);
  assert.equal((await entry(`ver_${r}_1`)).receiptUrl, undefined, 'no link yet');
  assert.equal((await entry(`ver_${r}_1`)).payerName, undefined, 'an unreadable name never holds up the payment');
  fake.transactions.get(transactionR).receipt_url = 'https://fedapay.test/receipts/late';
  const { approvedAt } = await entry(`ver_${r}_1`);
  await receiptRef.update({ approvedAt: ts(new Date(Date.now() - 25 * HOUR)) });
  let reads = readsOfR();
  await reconcilePayments(db, api);
  assert.equal(readsOfR(), reads, 'FedaPay is no longer asked a day after approval');
  await receiptRef.update({ approvedAt });
  result = await reconcilePayments(db, api);
  assert.equal(result.receipts, 1, JSON.stringify(result));
  ledger = await entry(`ver_${r}_1`);
  assert.equal(ledger.receiptUrl, 'https://fedapay.test/receipts/late');
  assert.equal(ledger.payerName, undefined, 'the reconciliation does not look for the name');
  assert.equal(ledger.status, 'approved');
  assert.ok(ledger.approvedAt.isEqual(approvedAt), 'approval date unchanged');
  reads = readsOfR();
  await reconcilePayments(db, api);
  assert.equal(readsOfR(), reads, 'FedaPay is not asked again once the link is saved');
  const eventsR = await db.collection('verificationEvents').where('applicationId', '==', r).get();
  assert.equal(eventsR.docs.filter(doc => doc.get('action') === 'fee_settled').length, 1);
  step('a receipt link FedaPay adds after approval is saved by the reconciliation, looked for during one day only');

  // ---- Crash between approval and fulfilment.
  const c = await application('appc');
  await db.collection('payments').doc(`ver_${c}_1`).set({
    uid: provider.uid, purpose: purpose(c), attempt: 1, amountXof: FEE, status: 'approved', fedapayTransactionId: 1,
    createdAt: ts(new Date()), updatedAt: ts(new Date()), approvedAt: ts(new Date()),
  });
  await reconcilePayments(db, api);
  assert.equal((await entry(`ver_${c}_1`)).fulfilment, 'applied');
  assert.equal((await applicationData(c)).status, 'in_review');
  step('an approved entry left unfulfilled (crash) is fulfilled by the reconciliation');

  // ---- Payment arriving after the provider went back to editing: kept on the draft.
  const d = await application('appd');
  await call('startPayment', hostedPage(d), provider);
  await db.collection('verificationApplications').doc(d).update({ status: 'draft' });
  const transactionD = (await entry(`ver_${d}_1`)).fedapayTransactionId;
  approve(transactionD);
  fake.transactions.get(transactionD).customer_id = 78;
  await webhook('transaction.approved', transactionD);
  assert.equal((await entry(`ver_${d}_1`)).fulfilment, 'applied');
  assert.equal((await entry(`ver_${d}_1`)).payerName, 'Afi Dossou', 'the customer\'s name is kept');
  const appD = await applicationData(d);
  assert.equal(appD.status, 'draft');
  assert.equal(appD.fee.reference, `ver_${d}_1`);
  step('a payment approved while the application is a draft is kept on it (the next submission skips the fee)');

  // ---- Payment arriving after the application closed: flagged for staff.
  const e = await application('appe');
  await call('startPayment', hostedPage(e), provider);
  await db.collection('verificationApplications').doc(e).update({ status: 'closed', closedReason: 'unpaid' });
  const transactionE = (await entry(`ver_${e}_1`)).fedapayTransactionId;
  approve(transactionE);
  await webhook('transaction.approved', transactionE);
  ledger = await entry(`ver_${e}_1`);
  assert.equal(ledger.status, 'approved');
  assert.equal(ledger.fulfilment, 'refused');
  assert.equal(ledger.fulfilmentReason, 'not_open');
  assert.equal(ledger.needsAttention, true);
  step('a payment approved after the application closed is recorded, refused by verification, and flagged for staff');

  // ---- The amount taken differs from the amount asked: not fulfilled.
  const f = await application('appf');
  await call('startPayment', hostedPage(f), provider);
  const transactionF = (await entry(`ver_${f}_1`)).fedapayTransactionId;
  approve(transactionF, FEE - 1);
  await webhook('transaction.approved', transactionF);
  ledger = await entry(`ver_${f}_1`);
  assert.equal(ledger.fulfilmentReason, 'amount_mismatch');
  assert.equal(ledger.needsAttention, true);
  assert.equal((await applicationData(f)).status, 'awaiting_fee');
  step('an approved amount that differs from the ledger is flagged and not applied');

  // ---- An expired attempt: a new transaction under attempt 2.
  const g = await application('appg');
  await call('startPayment', hostedPage(g), provider);
  const transactionG = (await entry(`ver_${g}_1`)).fedapayTransactionId;
  fake.transactions.get(transactionG).status = 'expired';
  await db.collection('payments').doc(`ver_${g}_1`).update({ createdAt: ts(new Date(Date.now() - 25 * HOUR)) });
  const renewed = await call('startPayment', hostedPage(g), provider);
  assert.equal(renewed.data.reference, `ver_${g}_2`);
  assert.equal((await entry(`ver_${g}_1`)).status, 'expired');
  assert.equal(transactionsFor(`ver_${g}_`).length, 2);
  step('after a transaction expires, a new attempt (ver_<id>_2) gets its own transaction');

  // ---- Two starts at once: one entry, one FedaPay transaction.
  const h = await application('apph');
  const both = await Promise.all([1, 2].map(() => call('startPayment', hostedPage(h), provider)));
  const references = both.map(item => item.data && item.data.reference).filter(Boolean);
  assert.ok(references.length >= 1, JSON.stringify(both));
  assert.ok(references.every(reference => reference === `ver_${h}_1`), JSON.stringify(both));
  assert.equal(transactionsFor(`ver_${h}_`).length, 1, 'one FedaPay transaction');
  step('two starts at once share one ledger entry and one FedaPay transaction');

  // ---- Webhooks about transactions that aren't ours are acknowledged and ignored.
  const foreign = { id: fake.nextId++, status: 'approved', amount: 100, merchant_reference: 'CMD-elsewhere-1' };
  fake.transactions.set(foreign.id, foreign);
  assert.deepEqual(await webhook('transaction.approved', foreign.id), { status: 200, body: { result: 'ignored' } });
  assert.deepEqual(await webhook('customer.created', 5), { status: 200, body: { result: 'ignored' } });
  step('webhooks for other transactions or other events are acknowledged and ignored');

  await deleteApp(app);
  server.close();
  console.log(`\nPayments flow passed: ${steps.length} checks.`);
}

run().catch(error => {
  console.error(error);
  process.exit(1);
});
