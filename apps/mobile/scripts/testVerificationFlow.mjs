// Provider verification end to end against the Auth, Firestore, Functions and
// Storage emulators: draft, uploads, submission, editing, and the fee waiver.
// Runs under `test:verification:emulator`, once with no fee (demo-verification)
// and once with a fee (demo-verification-fee, VERIFICATION_TEST_FEE=5000).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword,
} from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getStorage, ref, uploadBytes } from 'firebase/storage';

const projectId = process.env.GCLOUD_PROJECT;
assert.match(projectId ?? '', /^demo-verification/, 'run under test:verification:emulator');
const fee = Number(process.env.VERIFICATION_TEST_FEE ?? 0);
const host = '127.0.0.1';
const bucket = `${projectId}.appspot.com`;
const runId = `${Date.now()}`;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

function client(name) {
  const app = initializeApp({ apiKey: 'demo-api-key', projectId, storageBucket: bucket, appId: 'demo-app' }, `${name}-${runId}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const functions = getFunctions(app, 'us-central1');
  const storage = getStorage(app);
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
  connectStorageEmulator(storage, host, 9199);
  const call = name => async (data) => (await httpsCallable(functions, name)(data)).data;
  return {
    app, auth, db, storage,
    save: call('saveVerificationDraft'),
    submit: call('submitVerificationApplication'),
    reviewerAction: call('reviewerAction'),
  };
}

async function fails(label, promise, code, reason) {
  try {
    await promise;
  } catch (error) {
    assert.equal(error.code, `functions/${code}`, `${label}: ${error.code} ${error.message}`);
    if (reason) assert.equal(error.details?.reason, reason, `${label}: reason`);
    return error;
  }
  throw new Error(`${label} should fail`);
}

async function storageDenied(label, promise) {
  try {
    await promise;
  } catch (error) {
    assert.equal(error.code, 'storage/unauthorized', `${label}: ${error.code}`);
    return;
  }
  throw new Error(`${label} should be denied`);
}

// Admin writes through the emulator's owner bypass; the rules don't apply.
async function seed(path, fields) {
  const response = await fetch(`http://${host}:8080/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  assert.ok(response.ok, `seed ${path}: ${response.status}`);
}

async function storageObjectExists(path) {
  const response = await fetch(`http://${host}:9199/v0/b/${bucket}/o/${encodeURIComponent(path)}`, {
    headers: { Authorization: 'Bearer owner' },
  });
  return response.status === 200;
}

async function signUp(c, label) {
  return (await createUserWithEmailAndPassword(c.auth, `${label}-${runId}@example.test`, 'Password123!')).user.uid;
}

async function makeProvider(c, label) {
  const uid = await signUp(c, label);
  await seed(`users/${uid}`, { role: { stringValue: 'provider' } });
  await seed(`providers/${uid}`, { categoryName: { stringValue: 'beauty' } });
  return uid;
}

const newId = () => randomBytes(12).toString('base64url');

async function upload(c, uid, applicationId, kind, contentType = 'image/png') {
  const id = newId();
  await uploadBytes(ref(c.storage, `verification/${uid}/${applicationId}/${id}`), PNG, { contentType });
  return { id, kind };
}

const provider = client('provider');
const other = client('other');
const guest = client('guest');
const reviewer = client('reviewer');

try {
  const uid = await makeProvider(provider, 'provider');
  await signUp(other, 'requester');

  // Only signed-in providers can start an application.
  await fails('guest', guest.save({}), 'unauthenticated', 'unauthenticated');
  await fails('requester', other.save({}), 'failed-precondition', 'not_provider');

  // A new draft records the provider's category and what's missing.
  const created = await provider.save({});
  assert.equal(created.status, 'draft');
  assert.deepEqual(created.missing, ['identity', 'selfie', 'call_slots', 'consent']);
  const applicationId = created.applicationId;
  const appRef = doc(provider.db, 'verificationApplications', applicationId);
  let application = (await getDoc(appRef)).data();
  assert.equal(application.uid, uid);
  assert.equal(application.category, 'beauty');
  const draftExpiry = application.expiresAt.toMillis() - Date.now();
  assert.ok(draftExpiry > 29 * DAY && draftExpiry <= 30 * DAY, 'draft expires in 30 days');
  assert.equal((await provider.save({})).applicationId, applicationId, 'one open application per provider');

  await fails('submit an incomplete draft', provider.submit(), 'failed-precondition', 'incomplete')
    .then(error => assert.deepEqual(error.details.missing, ['identity', 'selfie', 'call_slots', 'consent']));

  // Uploads go to the provider's own folder; others can't write there.
  const front = await upload(provider, uid, applicationId, 'id_front');
  const back = await upload(provider, uid, applicationId, 'id_back');
  let selfie = await upload(provider, uid, applicationId, 'selfie', 'image/jpeg');
  await storageDenied('another user uploading into the folder', uploadBytes(
    ref(other.storage, `verification/${uid}/${applicationId}/${newId()}`), PNG, { contentType: 'image/png' },
  ));

  await fails('listing a file that was never uploaded', provider.save({ documents: [front, { id: newId(), kind: 'passport' }] }),
    'failed-precondition', 'document_not_uploaded');
  await fails('two selfies', provider.save({ documents: [selfie, { ...front, kind: 'selfie' }] }), 'invalid-argument', 'too_many_documents');
  await fails('call time in the past', provider.save({ callSlots: [Date.now() - DAY] }), 'invalid-argument', 'call_slots_invalid');
  await fails('consent as text', provider.save({ consent: 'yes' }), 'invalid-argument', 'consent_invalid');

  let saved = await provider.save({ documents: [front, back, selfie] });
  assert.deepEqual(saved.missing, ['call_slots', 'consent']);
  saved = await provider.save({ callSlots: [Date.now() + DAY, Date.now() + 2 * DAY], consent: true });
  assert.deepEqual(saved.missing, []);
  application = (await getDoc(appRef)).data();
  assert.equal(application.documents.length, 3);
  assert.equal(application.documents.find(item => item.kind === 'selfie').contentType, 'image/jpeg');

  // Dropping a document from the list deletes its file.
  saved = await provider.save({ documents: [front, back] });
  assert.deepEqual(saved.missing, ['selfie']);
  assert.equal(await storageObjectExists(`verification/${uid}/${applicationId}/${selfie.id}`), false, 'dropped file deleted');
  assert.equal(await storageObjectExists(`verification/${uid}/${applicationId}/${front.id}`), true, 'kept file stays');
  selfie = await upload(provider, uid, applicationId, 'selfie');
  // A recorded file deleted behind the server's back blocks submission.
  const extra = await upload(provider, uid, applicationId, 'qualification', 'application/pdf');
  await provider.save({ documents: [front, back, selfie, extra] });
  await fetch(`http://${host}:9199/v0/b/${bucket}/o/${encodeURIComponent(`verification/${uid}/${applicationId}/${extra.id}`)}`, {
    method: 'DELETE', headers: { Authorization: 'Bearer owner' },
  });
  await fails('submit with a missing file', provider.submit(), 'failed-precondition', 'document_not_uploaded');
  await provider.save({ documents: [front, back, selfie] });

  // Submit: no fee goes to review; a fee waits for it.
  const submitted = await provider.submit();
  application = (await getDoc(appRef)).data();
  if (fee === 0) {
    assert.equal(submitted.status, 'in_review');
    assert.equal(application.status, 'in_review');
    const due = application.reviewDueAt.toMillis() - Date.now();
    assert.ok(due > 47 * HOUR && due <= 48 * HOUR, 'review due in 48 hours');
    assert.equal(application.expiresAt, undefined, 'no expiry in review');
  } else {
    assert.equal(submitted.status, 'awaiting_fee');
    assert.equal(application.feeDueXof, fee);
    const expiry = application.expiresAt.toMillis() - Date.now();
    assert.ok(expiry >= 7 * DAY && expiry <= 11 * DAY, '7 business days, weekends included');
    await storageDenied('uploading while waiting for the fee', uploadBytes(
      ref(provider.storage, `verification/${uid}/${applicationId}/${newId()}`), PNG, { contentType: 'image/png' },
    ));

    // Editing takes it back to draft; submitting again waits for the fee again.
    const reopened = await provider.save({});
    assert.equal(reopened.status, 'draft');
    application = (await getDoc(appRef)).data();
    assert.equal(application.feeDueXof, undefined);
    assert.equal((await provider.submit()).status, 'awaiting_fee');

    // Waiving the fee: reviewers only.
    await fails('provider waiving their own fee', provider.reviewerAction({ action: 'waive_fee', applicationId }),
      'permission-denied', 'not_reviewer');
    const reviewerUid = await signUp(reviewer, 'reviewer');
    const claims = await fetch(`http://${host}:9099/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
      method: 'POST',
      headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: reviewerUid, customAttributes: JSON.stringify({ reviewer: true }) }),
    });
    assert.ok(claims.ok, `set reviewer claim: ${claims.status}`);
    await signInWithEmailAndPassword(reviewer.auth, `reviewer-${runId}@example.test`, 'Password123!');
    await reviewer.auth.currentUser.getIdToken(true);
    await fails('unknown action', reviewer.reviewerAction({ action: 'approve', applicationId }), 'invalid-argument', 'action_invalid');
    const waived = await reviewer.reviewerAction({ action: 'waive_fee', applicationId, note: 'Test account' });
    assert.deepEqual(waived, { applied: true, status: 'in_review' });
    application = (await getDoc(appRef)).data();
    assert.equal(application.status, 'in_review');
    assert.equal(application.fee.source, 'waiver');
    assert.equal(application.fee.reference, `waiver:${reviewerUid}`);
    assert.equal(application.expiresAt, undefined);
    const again = await reviewer.reviewerAction({ action: 'waive_fee', applicationId });
    assert.equal(again.alreadySettled, true, 'waiving twice changes nothing');
  }

  // Once in review, the provider can no longer change the application or its files.
  await fails('editing in review', provider.save({}), 'failed-precondition', 'already_submitted');
  await fails('submitting twice', provider.submit(), 'failed-precondition', 'already_submitted');
  await storageDenied('uploading in review', uploadBytes(
    ref(provider.storage, `verification/${uid}/${applicationId}/${newId()}`), PNG, { contentType: 'image/png' },
  ));

  console.log(`Verification flow passed (fee ${fee} FCFA): provider-only drafts, one open application, uploads and their checks, dropped files deleted, completeness, submission${fee ? ', fee wait, reopening, reviewer-only waiver' : ' straight to review'}, no edits once in review.`);
} finally {
  await Promise.all([provider, other, guest, reviewer].map(c => deleteApp(c.app)));
}
