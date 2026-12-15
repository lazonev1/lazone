// Firestore rules for provider verification: clients never write the verification
// collections, read only their own applications and payments, and can't read
// sign-in codes at all. Runs under `test:rules:emulator` (demo-rules project).
import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore,
  query, setDoc, updateDoc, where,
} from 'firebase/firestore';

assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^(127\.0\.0\.1|localhost|0\.0\.0\.0):8080$/);

const projectId = 'demo-rules';
const host = '127.0.0.1';
const runId = Date.now();

function createClient(name) {
  const app = initializeApp({ apiKey: 'demo-api-key', projectId, appId: 'demo-rules-app' }, `${name}-${runId}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  return { app, auth, db };
}

async function allowed(label, operation) {
  try {
    await operation();
  } catch (error) {
    throw new Error(`${label} should be allowed: ${error.message}`);
  }
}

async function denied(label, operation) {
  try {
    await operation();
  } catch (error) {
    if (error.code === 'permission-denied') return;
    throw new Error(`${label} failed for an unexpected reason: ${error.message}`);
  }
  throw new Error(`${label} should be denied`);
}

// Admin writes through the emulator's owner bypass; the rules don't apply.
async function seed(path, fields) {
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

const str = value => ({ stringValue: value });

const owner = createClient('verification-owner');
const other = createClient('verification-other');
const guest = createClient('verification-guest');

try {
  const ownerId = (await createUserWithEmailAndPassword(owner.auth, `ver-owner-${runId}@example.test`, 'Password123!')).user.uid;
  const otherId = (await createUserWithEmailAndPassword(other.auth, `ver-other-${runId}@example.test`, 'Password123!')).user.uid;

  const applicationId = `app-${runId}`;
  const paymentId = `ver_${applicationId}_1`;
  await seed(`verificationApplications/${applicationId}`, { uid: str(ownerId), status: str('draft') });
  await seed(`verificationPayments/${paymentId}`, {
    uid: str(ownerId), applicationId: str(applicationId), status: str('pending'), phone: str('+2290100000000'),
  });
  await seed(`verificationEvents/event-${runId}`, { applicationId: str(applicationId), action: str('created') });
  await seed(`fedapayEvents/fedapay-${runId}`, { type: str('transaction.approved') });
  await seed(`webSignInCodes/hash-${runId}`, { uid: str(ownerId) });
  await seed(`webSignInLimits/${ownerId}`, { count: { integerValue: '1' } });

  // Applications: owner reads, nobody writes.
  const applicationRef = id => doc(owner.db, 'verificationApplications', id);
  await allowed('owner reads their application', () => getDoc(applicationRef(applicationId)));
  await allowed('owner lists their applications', async () => {
    const result = await getDocs(query(collection(owner.db, 'verificationApplications'), where('uid', '==', ownerId)));
    assert.ok(result.docs.some(item => item.id === applicationId));
  });
  await denied('another user cannot read the application', () => getDoc(doc(other.db, 'verificationApplications', applicationId)));
  await denied('a guest cannot read the application', () => getDoc(doc(guest.db, 'verificationApplications', applicationId)));
  await denied('listing without the uid filter', () => getDocs(collection(owner.db, 'verificationApplications')));
  await denied('owner cannot create an application', () => setDoc(applicationRef(`self-${runId}`), { uid: ownerId, status: 'draft' }));
  await denied('owner cannot approve their application', () => updateDoc(applicationRef(applicationId), { status: 'approved' }));
  await denied('owner cannot move a draft to review', () => updateDoc(applicationRef(applicationId), { status: 'in_review' }));
  await denied('owner cannot delete their application', () => deleteDoc(applicationRef(applicationId)));
  await denied('another user cannot create an application for the owner', () => setDoc(
    doc(other.db, 'verificationApplications', `forged-${runId}`), { uid: ownerId, status: 'draft' },
  ));

  // Payments: owner reads (the Mobile Money number is theirs), nobody writes.
  const paymentRef = (db, id) => doc(db, 'verificationPayments', id);
  await allowed('owner reads their payment', () => getDoc(paymentRef(owner.db, paymentId)));
  await allowed('owner lists their payments', () => getDocs(query(collection(owner.db, 'verificationPayments'), where('uid', '==', ownerId))));
  await denied('another user cannot read the payment and its number', () => getDoc(paymentRef(other.db, paymentId)));
  await denied('a guest cannot read the payment', () => getDoc(paymentRef(guest.db, paymentId)));
  await denied('owner cannot mark a payment approved', () => updateDoc(paymentRef(owner.db, paymentId), { status: 'approved' }));
  await denied('owner cannot create a payment', () => setDoc(paymentRef(owner.db, `ver_${applicationId}_2`), {
    uid: ownerId, applicationId, status: 'approved',
  }));
  await denied('owner cannot delete a payment', () => deleteDoc(paymentRef(owner.db, paymentId)));

  // Server-only collections: no reads or writes for anyone, the owner included.
  const serverOnly = [
    ['verificationEvents', `event-${runId}`],
    ['fedapayEvents', `fedapay-${runId}`],
    ['webSignInCodes', `hash-${runId}`],
    ['webSignInLimits', ownerId],
  ];
  for (const [name, id] of serverOnly) {
    for (const [who, client] of [['owner', owner], ['another user', other], ['a guest', guest]]) {
      await denied(`${who} cannot read ${name}`, () => getDoc(doc(client.db, name, id)));
    }
    await denied(`owner cannot list ${name}`, () => getDocs(collection(owner.db, name)));
    await denied(`owner cannot write ${name}`, () => setDoc(doc(owner.db, name, `new-${runId}`), { uid: ownerId }));
    await denied(`owner cannot change ${name}`, () => updateDoc(doc(owner.db, name, id), { uid: otherId }));
    await denied(`owner cannot delete ${name}`, () => deleteDoc(doc(owner.db, name, id)));
  }
  await denied('owner cannot mint a sign-in code for another user', () => setDoc(
    doc(owner.db, 'webSignInCodes', `forged-${runId}`), { uid: otherId },
  ));

  console.log('Verification rules passed: owner-only reads of applications and payments, no client writes, server-only audit, webhook and sign-in collections.');
} finally {
  await Promise.all([owner, other, guest].map(client => deleteApp(client.app)));
}
