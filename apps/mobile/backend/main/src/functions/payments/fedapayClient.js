// Minimal FedaPay API client on Node's built-in fetch. No SDK: the official
// `fedapay` package pins axios 0.28, which has unpatched high advisories, and
// this module runs with the FedaPay secret key.
//
// Part of payments, not verification: nothing outside payments/ imports it.
// Provides configuration, the request helper and webhook signature checks; the
// endpoint calls are in fedapay.js.
const { Buffer } = require('node:buffer');
const { createHmac, timingSafeEqual } = require('node:crypto');
const { defineSecret } = require('firebase-functions/params');

// Separate values per Firebase project: sandbox keys on test projects, live keys
// on production. Set with `firebase functions:secrets:set NAME --project ID`.
const FEDAPAY_SECRET_KEY = defineSecret('FEDAPAY_SECRET_KEY');
const FEDAPAY_WEBHOOK_SECRET = defineSecret('FEDAPAY_WEBHOOK_SECRET');

const API_BASES = {
  sandbox: 'https://sandbox-api.fedapay.com/v1',
  live: 'https://api.fedapay.com/v1',
};
const REQUEST_TIMEOUT_MS = 15_000;
const WEBHOOK_TOLERANCE_SECONDS = 300; // same as FedaPay's own libraries

class FedaPayError extends Error {
  constructor(message, { status = null, body = null } = {}) {
    super(message);
    this.name = 'FedaPayError';
    this.status = status;
    this.body = body;
  }
}

// Emulator tests point the client at a fake FedaPay server. The override is read
// only under the Functions emulator, so a deployed function can't be redirected.
function emulatorApiBase() {
  return process.env.FUNCTIONS_EMULATOR === 'true' && process.env.FEDAPAY_TEST_API_BASE
    ? process.env.FEDAPAY_TEST_API_BASE
    : null;
}

// The environment follows the key itself, so a live key can never be sent to the
// sandbox API or the reverse.
function fedapayEnvironment(secretKey) {
  if (/^sk_live_/.test(secretKey)) return 'live';
  if (/^sk_sandbox_/.test(secretKey)) return 'sandbox';
  throw new Error('FEDAPAY_SECRET_KEY must start with sk_live_ or sk_sandbox_.');
}

// Calls the FedaPay API and returns the parsed JSON body. Throws FedaPayError for
// network failures, timeouts and non-2xx responses. `secretKey` defaults to the
// secret, which only functions declaring FEDAPAY_SECRET_KEY in `secrets` can read.
async function fedapayRequest(method, path, body, { secretKey = FEDAPAY_SECRET_KEY.value(), fetchImpl = fetch } = {}) {
  if (!/^\/[A-Za-z0-9/_-]*$/.test(path)) {
    throw new Error(`Invalid FedaPay path: ${path}`);
  }
  const url = `${emulatorApiBase() || API_BASES[fedapayEnvironment(secretKey)]}${path}`;

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${secretKey}`,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error', // never follow a redirect with the secret key attached
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    throw new FedaPayError(`FedaPay request failed: ${error.name}`);
  }

  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // Left null: reported below if the status is an error, rejected otherwise.
  }
  if (!response.ok) {
    throw new FedaPayError(`FedaPay ${method} ${path} returned ${response.status}`, { status: response.status, body: parsed });
  }
  if (parsed === null || typeof parsed !== 'object') {
    throw new FedaPayError(`FedaPay ${method} ${path} returned a non-JSON body`, { status: response.status });
  }
  return parsed;
}

// Checks the X-FEDAPAY-SIGNATURE header: `t=<unix seconds>,s=<hex HMAC-SHA256 of
// "<t>.<raw body>">`, possibly with several `s=` entries during secret rotation.
// `rawBody` must be the exact bytes received (req.rawBody), never re-serialized.
function verifyWebhookSignature(rawBody, header, secret, { nowSeconds = Math.floor(Date.now() / 1000), toleranceSeconds = WEBHOOK_TOLERANCE_SECONDS } = {}) {
  if (typeof header !== 'string' || !secret) return false;
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(',')) {
    const separator = part.indexOf('=');
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key === 't' && /^\d+$/.test(value)) timestamp = Number(value);
    if (key === 's' && /^[0-9a-f]{64}$/i.test(value)) signatures.push(Buffer.from(value.toLowerCase(), 'hex'));
  }
  // Unlike FedaPay's libraries, also reject timestamps far in the future.
  if (timestamp === null || !signatures.length || Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;

  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expected = createHmac('sha256', secret)
    .update(Buffer.concat([Buffer.from(`${timestamp}.`, 'utf8'), body]))
    .digest();
  return signatures.some(signature => timingSafeEqual(signature, expected));
}

module.exports = {
  FEDAPAY_SECRET_KEY,
  FEDAPAY_WEBHOOK_SECRET,
  FedaPayError,
  fedapayEnvironment,
  fedapayRequest,
  verifyWebhookSignature,
  API_BASES,
};
