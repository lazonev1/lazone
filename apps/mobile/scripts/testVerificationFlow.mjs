// Provider verification end to end against the Auth, Firestore, Functions and
// Storage emulators: draft, uploads, submission, editing, and the fee waiver.
// Runs under `test:verification:emulator`, once with no fee (demo-verification)
// and once with a fee (demo-verification-fee, VERIFICATION_TEST_FEE=5000).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword,
} from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, onSnapshot } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import { connectStorageEmulator, getStorage, ref, uploadBytes } from 'firebase/storage';

const projectId = process.env.GCLOUD_PROJECT;
assert.match(projectId ?? '', /^demo-verification/, 'run under test:verification:emulator');
const fee = Number(process.env.VERIFICATION_TEST_FEE ?? 0);
const host = '127.0.0.1';
const bucket = `${projectId}.appspot.com`;
const runId = `${Date.now()}`;
// The review window the emulated functions use: the project's .env file, else .env.
const reviewHours = [`.env.${projectId}`, '.env']
  .map(name => new URL(`../backend/main/src/functions/${name}`, import.meta.url))
  .filter(file => existsSync(file))
  .map(file => Number(/^VERIFICATION_REVIEW_HOURS=(\d+)/m.exec(readFileSync(file, 'utf8'))?.[1]))
  .find(hours => hours > 0);
assert.ok(reviewHours, 'VERIFICATION_REVIEW_HOURS is set');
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
    queue: call('getVerificationQueue'),
    review: call('getVerificationReview'),
    verified: call('getVerifiedProviders'),
    documentUrl: call('getVerificationDocumentUrl'),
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
  await seed(`users/${uid}`, { firstName: { stringValue: 'Ada' }, role: { stringValue: 'provider' } });
  await seed(`providers/${uid}`, { categoryName: { stringValue: 'beauty' } });
  return uid;
}

const newId = () => randomBytes(12).toString('base64url');

async function upload(c, uid, applicationId, kind, contentType = 'image/png') {
  const id = newId();
  await uploadBytes(ref(c.storage, `verification/${uid}/${applicationId}/${id}`), PNG, { contentType });
  return { id, kind };
}

// Signs up a staff account holding the `reviewer` claim.
async function makeReviewer(c, label) {
  const uid = await signUp(c, label);
  await seed(`users/${uid}`, { firstName: { stringValue: label }, lastName: { stringValue: 'Staff' }, role: { stringValue: 'requester' } });
  const claims = await fetch(`http://${host}:9099/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
    method: 'POST',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: uid, customAttributes: JSON.stringify({ reviewer: true }) }),
  });
  assert.ok(claims.ok, `set reviewer claim: ${claims.status}`);
  await signInWithEmailAndPassword(c.auth, `${label}-${runId}@example.test`, 'Password123!');
  await c.auth.currentUser.getIdToken(true);
  return uid;
}

const provider = client('provider');
const other = client('other');
const guest = client('guest');
const reviewer = client('reviewer');
const colleague = client('colleague');

try {
  const uid = await makeProvider(provider, 'provider');
  await signUp(other, 'requester');
  const reviewerUid = await makeReviewer(reviewer, 'reviewer');
  const colleagueUid = await makeReviewer(colleague, 'colleague');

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
  assert.equal(application.callWindowHours, reviewHours);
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
  await fails('call time after the review window', provider.save({ callSlots: [Date.now() + (reviewHours + 1) * HOUR] }), 'invalid-argument', 'call_slots_invalid');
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
    assert.ok(due > (reviewHours - 1) * HOUR && due <= reviewHours * HOUR, 'review due after the configured window');
    assert.equal(application.expiresAt, undefined, 'no expiry in review');
  } else {
    assert.equal(submitted.status, 'awaiting_fee');
    assert.equal(application.feeDueXof, fee);
    assert.equal(application.reviewHours, reviewHours, 'the window is stated before paying');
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
    await fails('approving before review', reviewer.reviewerAction({ action: 'approve', applicationId }), 'failed-precondition', 'not_in_review');
    await fails('unknown action', reviewer.reviewerAction({ action: 'constructor', applicationId }), 'invalid-argument', 'action_invalid');
    await fails('waiving without a reason', reviewer.reviewerAction({ action: 'waive_fee', applicationId }), 'invalid-argument', 'note_required');
    const waived = await reviewer.reviewerAction({ action: 'waive_fee', applicationId, note: 'Test account' });
    assert.deepEqual(waived, { applied: true, status: 'in_review' });
    application = (await getDoc(appRef)).data();
    assert.equal(application.status, 'in_review');
    assert.equal(application.fee.source, 'waiver');
    const due = application.reviewDueAt.toMillis() - Date.now();
    assert.ok(due > (reviewHours - 1) * HOUR && due <= reviewHours * HOUR, 'review due after the configured window');
    assert.equal(application.fee.reference, `waiver:${applicationId}`);
    assert.equal(application.expiresAt, undefined);
    const again = await reviewer.reviewerAction({ action: 'waive_fee', applicationId, note: 'Again' });
    assert.equal(again.alreadySettled, true, 'waiving twice changes nothing');
  }

  // Once in review, the provider can no longer change the application or its files.
  await fails('editing in review', provider.save({}), 'failed-precondition', 'already_submitted');
  await fails('submitting twice', provider.submit(), 'failed-precondition', 'already_submitted');
  await storageDenied('uploading in review', uploadBytes(
    ref(provider.storage, `verification/${uid}/${applicationId}/${newId()}`), PNG, { contentType: 'image/png' },
  ));

  // --- Review ---
  const act = (c, action, extra = {}) => c.reviewerAction({ action, applicationId, ...extra });
  await fails('provider opening the queue', provider.queue(), 'permission-denied', 'not_reviewer');
  await fails('provider opening the review', provider.review({ applicationId }), 'permission-denied', 'not_reviewer');
  await fails('provider asking for a document', provider.documentUrl({ applicationId, documentId: front.id }), 'permission-denied', 'not_reviewer');
  let queued = (await reviewer.queue()).inReview.find(item => item.id === applicationId);
  assert.equal(queued.reviewer, null);

  // Documents and checks need a claim; two reviewers claiming at once: one wins.
  await fails('document without a claim', reviewer.documentUrl({ applicationId, documentId: front.id }), 'failed-precondition', 'not_claimed');
  await fails('check without a claim', act(reviewer, 'record_check', { check: 'identity', result: 'pass' }), 'failed-precondition', 'not_claimed');
  const claims = await Promise.allSettled([act(reviewer, 'claim'), act(colleague, 'claim')]);
  assert.equal(claims.filter(item => item.status === 'fulfilled').length, 1, 'one claim wins');
  await act(reviewer, 'claim', { takeOver: true });
  await fails('claiming a held application', act(colleague, 'claim'), 'failed-precondition', 'claimed_by_other');
  queued = (await colleague.queue()).inReview.find(item => item.id === applicationId);
  assert.deepEqual(queued.reviewer, { name: 'reviewer Staff', mine: false });

  const link = await reviewer.documentUrl({ applicationId, documentId: front.id });
  const file = await fetch(link.url);
  assert.deepEqual(new Uint8Array(await file.arrayBuffer()), PNG, 'the link opens the document');
  const openedFor = async c => (await c.review({ applicationId })).documents.filter(item => item.opened).map(item => item.id);
  assert.deepEqual(await openedFor(reviewer), [front.id], 'only the opened document is marked');
  assert.deepEqual(await openedFor(colleague), [front.id], 'for every reviewer');
  await fails('unknown document', reviewer.documentUrl({ applicationId, documentId: newId() }), 'not-found', 'document_not_found');

  // Checklist: only checks that apply; anything but a pass needs a note.
  await fails('a check that does not apply', act(reviewer, 'record_check', { check: 'business', result: 'pass' }), 'invalid-argument', 'check_invalid');
  await act(reviewer, 'record_check', { check: 'identity', result: 'pass', note: 'secret note' });
  await act(reviewer, 'record_check', { check: 'call', result: 'pass' });
  await fails('a request with nothing marked', act(reviewer, 'request_changes', { message: 'x' }), 'failed-precondition', 'no_change_marked');
  await act(reviewer, 'record_check', { check: 'selfie', result: 'changes', note: 'secret selfie note' });
  await fails('rejecting with no failed check', act(reviewer, 'reject', { message: 'No' }), 'failed-precondition', 'no_failed_check');

  // Change request: the provider answers it, and only the affected check reopens.
  await fails('a request with no message', act(reviewer, 'request_changes'), 'invalid-argument', 'message_required');
  await act(reviewer, 'request_changes', { message: 'The photo is blurry.' });
  application = (await getDoc(appRef)).data();
  assert.equal(application.status, 'changes_requested');
  assert.equal(application.reviewDueAt, undefined, 'the clock is stopped');
  assert.deepEqual(application.missing, ['selfie'], 'no new call times once the call passed');
  const visible = JSON.stringify(application);
  assert.ok(!visible.includes('secret') && !visible.includes(reviewerUid), 'the provider never sees notes or who reviews');
  await fails('approving meanwhile', act(reviewer, 'approve'), 'failed-precondition', 'not_in_review');
  await fails('resubmitting unchanged', provider.submit(), 'failed-precondition', 'incomplete');
  selfie = await upload(provider, uid, applicationId, 'selfie');
  assert.equal((await provider.save({ documents: [front, back, selfie] })).status, 'changes_requested');
  assert.equal((await provider.submit({ language: 'en' })).status, 'in_review');
  let review = await reviewer.review({ applicationId });
  assert.deepEqual(Object.keys(review.checks).sort(), ['call', 'identity'], 'only the photo reopens');
  assert.equal(review.reviewer.mine, true, 'the reviewer keeps the application');
  assert.ok(review.reviewDueAt - Date.now() <= reviewHours * HOUR);

  // Overwriting a file that wasn't asked for reopens its check too.
  await act(reviewer, 'record_check', { check: 'selfie', result: 'pass' });
  await act(reviewer, 'record_check', { check: 'call', result: 'changes' });
  await act(reviewer, 'request_changes', { message: 'We could not reach you.' });
  await uploadBytes(ref(provider.storage, `verification/${uid}/${applicationId}/${front.id}`), PNG, { contentType: 'image/png' });
  await fails('resubmitting without call times', provider.submit(), 'failed-precondition', 'incomplete');
  await provider.save({ callSlots: [Date.now() + DAY, Date.now() + 1.5 * DAY] });
  await provider.submit();
  review = await reviewer.review({ applicationId });
  assert.ok(!review.documents.find(item => item.id === front.id).opened, 'overwritten since it was opened');
  assert.deepEqual(Object.keys(review.checks), ['selfie'], 'identity and the call are redone');
  await act(reviewer, 'record_check', { check: 'identity', result: 'changes' });
  await fails('a third change request', act(reviewer, 'request_changes', { message: 'Again' }), 'failed-precondition', 'change_limit');

  // Approval needs every check, and marks the provider verified. Someone not
  // signed in watches the badge, as another person's app does.
  const seen = [];
  const stopWatching = onSnapshot(doc(guest.db, 'verifiedProviders', uid), snapshot => seen.push(snapshot.data() ?? null));
  const sees = async (label, matches) => {
    for (let tries = 0; tries < 100 && !(seen.length && matches(seen.at(-1))); tries += 1) await new Promise(done => setTimeout(done, 50));
    assert.ok(seen.length && matches(seen.at(-1)), label);
  };
  await sees('no badge before approval', badge => badge === null);
  await act(reviewer, 'record_check', { check: 'identity', result: 'pass' });
  await fails('approving with an open check', act(reviewer, 'approve'), 'failed-precondition', 'checks_incomplete')
    .then(error => assert.deepEqual(error.details.checks, ['call']));
  await act(reviewer, 'record_missed_call');
  await act(reviewer, 'record_check', { check: 'call', result: 'pass', note: 'Spoke at 10:00' });
  assert.equal((await act(reviewer, 'approve')).status, 'approved');
  const user = (await getDoc(doc(provider.db, 'users', uid))).data();
  assert.equal(user.verified, true);
  assert.deepEqual(user.verifiedCategories, ['beauty']);
  await fails('applying again once verified', provider.save({}), 'failed-precondition', 'already_verified');
  review = await reviewer.review({ applicationId });
  const actions = review.history.map(event => event.action);
  for (const action of ['claimed', 'document_viewed', 'check_recorded', 'changes_requested', 'resubmitted', 'call_unanswered', 'approved']) {
    assert.ok(actions.includes(action), `history has ${action}`);
  }

  await sees('the badge appears for others, live', badge => badge?.checks.join() === 'identity,call' && badge.categories.join() === 'beauty');

  // Revoking: a reviewer finds the provider, says why, and the badge goes.
  await fails('a provider listing badges', provider.verified({}), 'permission-denied', 'not_reviewer');
  const listed = (await reviewer.verified({})).items.find(item => item.id === applicationId);
  assert.ok(listed.verifiedAt && listed.name && !listed.own);
  assert.ok(!(await reviewer.verified({ before: listed.verifiedAt })).items.some(item => item.id === applicationId), 'the next page starts after it');
  await fails('a provider revoking', provider.reviewerAction({ action: 'revoke', applicationId, message: 'x' }), 'permission-denied', 'not_reviewer');
  await fails('revoking without a reason', act(colleague, 'revoke'), 'invalid-argument', 'message_required');
  assert.equal((await act(colleague, 'revoke', { message: 'Forged document.' })).status, 'revoked');
  await sees('the badge disappears for others, live', badge => badge === null);
  stopWatching();
  const after = (await getDoc(doc(provider.db, 'users', uid))).data();
  assert.deepEqual([after.verified, after.verifiedAt, after.verifiedCategories], [false, undefined, undefined]);
  application = (await getDoc(appRef)).data();
  assert.equal(application.decision.message, 'Forged document.');
  assert.ok(!JSON.stringify(application).includes(colleagueUid), 'the provider never sees who revoked');
  assert.ok(!(await reviewer.verified({})).items.some(item => item.id === applicationId));
  await fails('revoking twice', act(reviewer, 'revoke', { message: 'x' }), 'failed-precondition', 'not_approved');
  await fails('applying again once revoked', provider.save({}), 'failed-precondition', 'reapply_blocked');
  assert.equal((await reviewer.review({ applicationId })).history.at(-1).note, 'Forged document.');

  console.log(`Verification flow passed (fee ${fee} FCFA): provider-only drafts, one open application, uploads and their checks, dropped files deleted, completeness, submission${fee ? ', fee wait, reopening, reviewer-only waiver' : ' straight to review'}, no edits once in review; review: claims, logged document links, checklist, two change requests, approval; the badge shown to others live, then revoked.`);
} finally {
  await Promise.all([provider, other, guest, reviewer, colleague].map(c => deleteApp(c.app)));
}
