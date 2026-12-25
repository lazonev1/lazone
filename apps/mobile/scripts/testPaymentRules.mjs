// Firestore rules for payments: the owner reads their ledger entries (the Mobile
// Money number is theirs), nobody writes, and FedaPay webhook deliveries are
// server-only. Runs under `test:rules:emulator` (demo-rules project).
import { deleteApp } from 'firebase/app';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from 'firebase/firestore';
import { allowed, createClient, denied, runId, seed, str } from './rulesTestKit.mjs';

const owner = createClient('payment-owner');
const other = createClient('payment-other');
const guest = createClient('payment-guest');

try {
  const ownerId = (await createUserWithEmailAndPassword(owner.auth, `pay-owner-${runId}@example.test`, 'Password123!')).user.uid;
  const otherId = (await createUserWithEmailAndPassword(other.auth, `pay-other-${runId}@example.test`, 'Password123!')).user.uid;

  // A ledger entry names what it pays for only through `purpose`.
  const paymentId = `ver_app-${runId}_1`;
  await seed(`payments/${paymentId}`, {
    uid: str(ownerId),
    purpose: { mapValue: { fields: { type: str('verification'), id: str(`app-${runId}`) } } },
    status: str('pending'),
    phone: str('+2290100000000'),
  });
  await seed(`fedapayEvents/fedapay-${runId}`, { type: str('transaction.approved') });

  // Ledger: owner reads, nobody writes.
  const paymentRef = (db, id) => doc(db, 'payments', id);
  await allowed('owner reads their payment', () => getDoc(paymentRef(owner.db, paymentId)));
  await allowed('owner lists their payments', () => getDocs(query(collection(owner.db, 'payments'), where('uid', '==', ownerId))));
  await denied('listing payments without the uid filter', () => getDocs(collection(owner.db, 'payments')));
  await denied('another user cannot read the payment and its number', () => getDoc(paymentRef(other.db, paymentId)));
  await denied('a guest cannot read the payment', () => getDoc(paymentRef(guest.db, paymentId)));
  await denied('owner cannot mark a payment approved', () => updateDoc(paymentRef(owner.db, paymentId), { status: 'approved' }));
  await denied('owner cannot create a payment', () => setDoc(paymentRef(owner.db, `ver_app-${runId}_2`), {
    uid: ownerId, purpose: { type: 'verification', id: `app-${runId}` }, status: 'approved',
  }));
  await denied('owner cannot delete a payment', () => deleteDoc(paymentRef(owner.db, paymentId)));

  // Webhook deliveries: no reads or writes for anyone, the owner included.
  const eventId = `fedapay-${runId}`;
  for (const [who, client] of [['owner', owner], ['another user', other], ['a guest', guest]]) {
    await denied(`${who} cannot read fedapayEvents`, () => getDoc(doc(client.db, 'fedapayEvents', eventId)));
  }
  await denied('owner cannot list fedapayEvents', () => getDocs(collection(owner.db, 'fedapayEvents')));
  await denied('owner cannot write fedapayEvents', () => setDoc(doc(owner.db, 'fedapayEvents', `new-${runId}`), { uid: ownerId }));
  await denied('owner cannot change fedapayEvents', () => updateDoc(doc(owner.db, 'fedapayEvents', eventId), { uid: otherId }));
  await denied('owner cannot delete fedapayEvents', () => deleteDoc(doc(owner.db, 'fedapayEvents', eventId)));

  console.log('Payment rules passed: owner-only reads of the ledger, no client writes, server-only webhook deliveries.');
} finally {
  await Promise.all([owner, other, guest].map(client => deleteApp(client.app)));
}
