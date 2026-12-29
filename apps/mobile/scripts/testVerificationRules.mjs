// Firestore rules for provider verification: clients never write the verification
// collections and read only their own applications. Payments and the web sign-in
// handoff have their own suites. Runs under `test:rules:emulator` (demo-rules project).
import assert from 'node:assert/strict';
import { deleteApp } from 'firebase/app';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { allowed, createClient, denied, runId, seed, str } from './rulesTestKit.mjs';

const owner = createClient('verification-owner');
const other = createClient('verification-other');
const guest = createClient('verification-guest');

try {
  const ownerId = (await createUserWithEmailAndPassword(owner.auth, `ver-owner-${runId}@example.test`, 'Password123!')).user.uid;
  const otherId = (await createUserWithEmailAndPassword(other.auth, `ver-other-${runId}@example.test`, 'Password123!')).user.uid;

  const applicationId = `app-${runId}`;
  await seed(`verificationApplications/${applicationId}`, { uid: str(ownerId), status: str('draft') });
  await seed(`verificationEvents/event-${runId}`, { applicationId: str(applicationId), action: str('created') });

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
  await denied('owner cannot settle their own fee', () => updateDoc(applicationRef(applicationId), { fee: { settled: true } }));
  await denied('owner cannot delete their application', () => deleteDoc(applicationRef(applicationId)));
  await denied('another user cannot create an application for the owner', () => setDoc(
    doc(other.db, 'verificationApplications', `forged-${runId}`), { uid: ownerId, status: 'draft' },
  ));

  // Audit log: no reads or writes for anyone, the owner included.
  const eventId = `event-${runId}`;
  for (const [who, client] of [['owner', owner], ['another user', other], ['a guest', guest]]) {
    await denied(`${who} cannot read verificationEvents`, () => getDoc(doc(client.db, 'verificationEvents', eventId)));
  }
  await denied('owner cannot list verificationEvents', () => getDocs(collection(owner.db, 'verificationEvents')));
  await denied('owner cannot write verificationEvents', () => setDoc(doc(owner.db, 'verificationEvents', `new-${runId}`), { uid: ownerId }));
  await denied('owner cannot change verificationEvents', () => updateDoc(doc(owner.db, 'verificationEvents', eventId), { uid: otherId }));
  await denied('owner cannot delete verificationEvents', () => deleteDoc(doc(owner.db, 'verificationEvents', eventId)));

  // The reviewer's side: server-only.
  for (const name of ['verificationReviews', 'verificationReviewers']) {
    await seed(`${name}/${ownerId}`, { note: str('private') });
    await denied(`owner cannot read ${name}`, () => getDoc(doc(owner.db, name, ownerId)));
    await denied(`owner cannot write ${name}`, () => setDoc(doc(owner.db, name, ownerId), { reviewerUid: ownerId }));
  }

  // The badge: anyone reads one, or finds there is none. Nobody lists or forges.
  await seed(`verifiedProviders/${ownerId}`, { applicationId: str(applicationId) });
  for (const [who, client] of [['owner', owner], ['another user', other], ['a guest', guest]]) {
    await allowed(`${who} reads a badge`, () => getDoc(doc(client.db, 'verifiedProviders', ownerId)));
    await allowed(`${who} finds no badge`, () => getDoc(doc(client.db, 'verifiedProviders', otherId)));
    await denied(`${who} cannot list badges`, () => getDocs(collection(client.db, 'verifiedProviders')));
    await denied(`${who} cannot write a badge`, () => setDoc(doc(client.db, 'verifiedProviders', otherId), { checks: ['identity'] }));
  }
  await denied('owner cannot delete their badge', () => deleteDoc(doc(owner.db, 'verifiedProviders', ownerId)));

  console.log('Verification rules passed: owner-only reads of applications, no client writes, server-only audit log and reviews, public read-only badges.');
} finally {
  await Promise.all([owner, other, guest].map(client => deleteApp(client.app)));
}
