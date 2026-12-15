// FedaPay client without the network: webhook signatures built the way FedaPay
// signs them, and requests through a stubbed fetch.
const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { createHmac } = require('node:crypto');
const {
  FedaPayError, fedapayEnvironment, fedapayRequest, verifyWebhookSignature, API_BASES,
} = require('../verification/fedapayClient');

async function main() {
  // Environment follows the key.
  assert.equal(fedapayEnvironment('sk_sandbox_abc'), 'sandbox');
  assert.equal(fedapayEnvironment('sk_live_abc'), 'live');
  for (const key of ['pk_live_abc', 'sk_test_abc', '', 'live']) assert.throws(() => fedapayEnvironment(key));

  // Webhook signatures: header "t=<ts>,s=<hex hmac of `${ts}.${body}`>".
  const secret = 'wh_sandbox_secret';
  const body = '{"name":"transaction.approved","entity":{"id":42,"merchant_reference":"ver_a_1"}}';
  const now = 1_800_000_000;
  const sign = (payload, t, key = secret) => createHmac('sha256', key).update(`${t}.${payload}`, 'utf8').digest('hex');
  const header = `t=${now},s=${sign(body, now)}`;
  const at = { nowSeconds: now };

  assert.equal(verifyWebhookSignature(body, header, secret, at), true, 'valid signature');
  assert.equal(verifyWebhookSignature(Buffer.from(body), header, secret, at), true, 'raw Buffer body');
  assert.equal(verifyWebhookSignature(body, `t=${now},s=${'0'.repeat(64)},s=${sign(body, now)}`, secret, at), true, 'any of several signatures');
  assert.equal(verifyWebhookSignature(body, `t=${now},s=${sign(body, now).toUpperCase()}`, secret, at), true, 'hex case');
  assert.equal(verifyWebhookSignature(`${body} `, header, secret, at), false, 'body changed');
  assert.equal(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 1), header, secret, at), false, 're-serialized body');
  assert.equal(verifyWebhookSignature(body, header, 'wh_other', at), false, 'wrong secret');
  assert.equal(verifyWebhookSignature(body, `t=${now + 1},s=${sign(body, now)}`, secret, at), false, 'timestamp not covered by signature');
  assert.equal(verifyWebhookSignature(body, `t=${now},v1=${sign(body, now)}`, secret, at), false, 'other scheme');
  assert.equal(verifyWebhookSignature(body, `s=${sign(body, now)}`, secret, at), false, 'missing timestamp');
  assert.equal(verifyWebhookSignature(body, `t=${now}`, secret, at), false, 'missing signature');
  assert.equal(verifyWebhookSignature(body, `t=${now},s=abc`, secret, at), false, 'short signature');
  assert.equal(verifyWebhookSignature(body, undefined, secret, at), false, 'missing header');
  assert.equal(verifyWebhookSignature(body, header, '', at), false, 'missing secret');
  assert.equal(verifyWebhookSignature(body, header, secret, { nowSeconds: now + 300 }), true, 'at the tolerance edge');
  assert.equal(verifyWebhookSignature(body, header, secret, { nowSeconds: now + 301 }), false, 'replayed too late');
  assert.equal(verifyWebhookSignature(body, header, secret, { nowSeconds: now - 301 }), false, 'timestamp in the future');

  // Requests through a stubbed fetch.
  const calls = [];
  const stub = (status, text) => async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, text: async () => text };
  };

  const created = await fedapayRequest('POST', '/transactions', { amount: 5000 }, {
    secretKey: 'sk_sandbox_key', fetchImpl: stub(200, '{"v1/transaction":{"id":7}}'),
  });
  assert.deepEqual(created, { 'v1/transaction': { id: 7 } });
  const [post] = calls;
  assert.equal(post.url, `${API_BASES.sandbox}/transactions`);
  assert.equal(post.init.method, 'POST');
  assert.equal(post.init.headers.Authorization, 'Bearer sk_sandbox_key');
  assert.equal(post.init.headers['Content-Type'], 'application/json');
  assert.equal(post.init.body, '{"amount":5000}');
  assert.equal(post.init.redirect, 'error');
  assert.ok(post.init.signal instanceof AbortSignal);

  await fedapayRequest('GET', '/transactions/7', undefined, { secretKey: 'sk_live_key', fetchImpl: stub(200, '{}') });
  assert.equal(calls[1].url, `${API_BASES.live}/transactions/7`, 'live key uses the live API');
  assert.equal(calls[1].init.body, undefined);
  assert.equal(calls[1].init.headers['Content-Type'], undefined);

  await assert.rejects(
    fedapayRequest('POST', '/transactions', {}, { secretKey: 'sk_sandbox_key', fetchImpl: stub(422, '{"message":"merchant_reference taken"}') }),
    error => error instanceof FedaPayError && error.status === 422 && error.body.message === 'merchant_reference taken',
  );
  await assert.rejects(
    fedapayRequest('GET', '/transactions/7', undefined, { secretKey: 'sk_sandbox_key', fetchImpl: stub(502, '<html>bad gateway</html>') }),
    error => error instanceof FedaPayError && error.status === 502 && error.body === null,
  );
  await assert.rejects(
    fedapayRequest('GET', '/transactions/7', undefined, { secretKey: 'sk_sandbox_key', fetchImpl: stub(200, 'not json') }),
    error => error instanceof FedaPayError && /non-JSON/.test(error.message),
  );
  await assert.rejects(
    fedapayRequest('GET', '/transactions/7', undefined, { secretKey: 'sk_sandbox_key', fetchImpl: async () => { throw new TypeError('fetch failed'); } }),
    error => error instanceof FedaPayError && !error.message.includes('sk_sandbox_key'),
  );
  for (const path of ['transactions', '/transactions?x=1', '/../admin', 'https://evil.test/x', '/a b']) {
    await assert.rejects(fedapayRequest('GET', path, undefined, { secretKey: 'sk_sandbox_key', fetchImpl: stub(200, '{}') }), /Invalid FedaPay path/);
  }
  await assert.rejects(fedapayRequest('GET', '/transactions', undefined, { secretKey: 'pk_live_x', fetchImpl: stub(200, '{}') }), /must start with/);
  assert.equal(calls.length, 5, 'invalid paths and keys never reach fetch');

  console.log('FedaPay client checks passed: key environments, webhook signatures (body, secret, scheme, rotation, replay window), request shape, errors without the key, path validation.');
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
