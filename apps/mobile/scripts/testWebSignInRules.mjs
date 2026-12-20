// Firestore rules for the web sign-in handoff: codes and rate limits are
// server-only, so no client can read a code or mint one for another account.
// Runs under `test:rules:emulator` (demo-rules project).
import { deleteApp } from 'firebase/app';
import { createUserWithEmailAndPassword } from 'firebase/auth';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { createClient, denied, runId, seed, str } from './rulesTestKit.mjs';

const owner = createClient('sign-in-owner');
const other = createClient('sign-in-other');
const guest = createClient('sign-in-guest');

try {
  const ownerId = (await createUserWithEmailAndPassword(owner.auth, `sign-in-owner-${runId}@example.test`, 'Password123!')).user.uid;
  const otherId = (await createUserWithEmailAndPassword(other.auth, `sign-in-other-${runId}@example.test`, 'Password123!')).user.uid;

  await seed(`webSignInCodes/hash-${runId}`, { uid: str(ownerId) });
  await seed(`webSignInLimits/${ownerId}`, { count: { integerValue: '1' } });

  for (const [name, id] of [['webSignInCodes', `hash-${runId}`], ['webSignInLimits', ownerId]]) {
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

  console.log('Web sign-in rules passed: codes and rate limits are server-only.');
} finally {
  await Promise.all([owner, other, guest].map(client => deleteApp(client.app)));
}
