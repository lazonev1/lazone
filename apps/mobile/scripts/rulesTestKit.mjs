// Shared helpers for the Firestore rules suites that run under `test:rules:emulator`
// (demo-rules project): verification, payments and web sign-in.
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost|0\.0\.0\.0):8080$/);

const projectId = 'demo-rules';
const host = '127.0.0.1';

export const runId = Date.now();

export function createClient(name) {
  const app = initializeApp({ apiKey: 'demo-api-key', projectId, appId: 'demo-rules-app' }, `${name}-${runId}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  return { app, auth, db };
}

export async function allowed(label, operation) {
  try {
    await operation();
  } catch (error) {
    throw new Error(`${label} should be allowed: ${error.message}`);
  }
}

export async function denied(label, operation) {
  try {
    await operation();
  } catch (error) {
    if (error.code === 'permission-denied') return;
    throw new Error(`${label} failed for an unexpected reason: ${error.message}`);
  }
  throw new Error(`${label} should be denied`);
}

// Admin writes through the emulator's owner bypass; the rules don't apply.
export async function seed(path, fields) {
  const response = await fetch(
    `http://${host}:8080/v1/projects/${projectId}/databases/(default)/documents/${path}`,
    {
      method: 'PATCH',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields }),
    },
  );
  assert.ok(response.ok, `Unable to seed ${path}: ${response.status} ${await response.text()}`);
}

export const str = value => ({ stringValue: value });
