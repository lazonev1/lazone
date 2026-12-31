// Saving photos with the real services against the local Auth, Firestore and
// Storage emulators and the repository's rules. Emulator only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';

assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '', /:9099$/);
assert.match(process.env.FIREBASE_STORAGE_EMULATOR_HOST ?? '', /:9199$/);
assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /:8080$/);

const require = createRequire(import.meta.url);
const { initializeApp, deleteApp } = require('firebase/app');
const { connectAuthEmulator, createUserWithEmailAndPassword, getAuth } = require('firebase/auth');
const firestore = require('firebase/firestore');
const storageSdk = require('firebase/storage');
const { doc, getDoc, serverTimestamp, setDoc, updateDoc } = firestore;

const projectId = 'demo-storage-rules';
const runId = Date.now();
const EMULATOR = 'http://127.0.0.1:9199';
const LIVE = 'https://firebasestorage.googleapis.com';

function compile(path, modules) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('require', 'exports', 'console', outputText)(
    (name) => (name in modules ? modules[name] : require(name)), exports, { ...console, warn() {} },
  );
  return exports;
}

let failUploads = () => false;
async function person(name) {
  const app = initializeApp({ projectId, apiKey: 'demo-key', storageBucket: `${projectId}.appspot.com` }, `${name}-${runId}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = firestore.getFirestore(app);
  firestore.connectFirestoreEmulator(db, '127.0.0.1', 8080);
  const storage = storageSdk.getStorage(app);
  storageSdk.connectStorageEmulator(storage, '127.0.0.1', 9199);
  storage.maxUploadRetryTime = 1000;
  const { user } = await createUserWithEmailAndPassword(auth, `${name}-${runId}@example.test`, 'TestPassword123!');
  const config = {
    db, storage,
    COLLECTIONS: { USERS: 'users', PUBLIC_PROFILES: 'publicProfiles', PROVIDERS: 'providers', PORTFOLIOS: 'portfolios' },
  };
  const storageService = compile('../backend/main/src/services/storageService.ts', {
    '../config/firebase': config,
    // The rules accept live addresses only, so the emulator's is translated.
    'firebase/storage': {
      ...storageSdk,
      ref: (target, path) => storageSdk.ref(target, path.replace(LIVE, EMULATOR)),
      getDownloadURL: async (target) => (await storageSdk.getDownloadURL(target)).replace(EMULATOR, LIVE),
      uploadBytes: (...args) => (failUploads() ? Promise.reject(new Error('offline')) : storageSdk.uploadBytes(...args)),
    },
  });
  const service = compile('../backend/main/src/services/profilePhotoService.ts', {
    '../config/firebase': config, './storageService': storageService,
  });
  return { app, db, uid: user.uid, ...storageService, ...service };
}
async function admin(path, fields) {
  const response = await fetch(`http://127.0.0.1:8080/v1/projects/${projectId}/databases/(default)/documents/${path}`, {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }),
  });
  assert.ok(response.ok, `seed ${path}: ${response.status}`);
}
const string = (stringValue) => ({ stringValue });
const exists = async (url) => (await fetch(url.replace(LIVE, EMULATOR))).ok;
const filesOf = async (uid) => {
  const all = [];
  for (const folder of ['users', 'providers']) {
    const response = await fetch(`${EMULATOR}/v0/b/${projectId}.appspot.com/o?prefix=${folder}/${uid}/`, { headers: { Authorization: 'Bearer owner' } });
    all.push(...((await response.json()).items ?? []));
  }
  return all.length;
};
async function denied(label, operation) {
  await assert.rejects(operation, (error) => {
    assert.equal(error.code, 'permission-denied', `${label}: ${error.message}`);
    return true;
  }, label);
}
const jpeg = (text) => `data:image/jpeg;base64,${btoa(text)}`;
async function account({ uid, db }, firstName) {
  await setDoc(doc(db, 'users', uid), {
    firstName, lastName: 'Test', phoneNumber: '', role: 'requester', verified: false, subscriptionType: 'free',
    bookmarked: [], createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  await setDoc(doc(db, 'publicProfiles', uid), { firstName, lastName: 'Test', updatedAt: serverTimestamp() });
}
async function provider({ uid }, firstName, withService) {
  const service = { id: string('service-1'), name: string('Service'), description: string(''), price: string('1000') };
  await admin(`providers/${uid}`, {
    firstName: string(firstName), lastName: string('Test'), businessName: string('Business'), publicSchemaVersion: { integerValue: '1' },
    ...(withService ? {
      services: { arrayValue: { values: [{ mapValue: { fields: service } }] } },
      serviceIds: { mapValue: { fields: { 'service-1': { booleanValue: true } } } },
    } : {}),
  });
}

const people = [];
try {
  const [owner, older, requester] = await Promise.all(['owner', 'older', 'requester'].map(person));
  people.push(owner, older, requester);
  await Promise.all([account(owner, 'Awa'), account(older, 'Issa'), account(requester, 'Rita')]);
  await Promise.all([provider(owner, 'Awa', true), provider(older, 'Issa', false)]);
  const read = async (collection, uid, reader = requester) => (await getDoc(doc(reader.db, collection, uid))).data();

  // One photo, saved in every place it is shown, and the old file removed.
  const first = await owner.saveProfilePhoto(owner.uid, jpeg('first'));
  const second = await owner.saveProfilePhoto(owner.uid, jpeg('second'));
  assert.notEqual(first, second);
  assert.equal((await read('users', owner.uid, owner)).avatar, second);
  assert.equal((await read('publicProfiles', owner.uid)).avatar, second);
  assert.equal((await read('providers', owner.uid)).avatar, second);
  assert.equal((await read('publicProfiles', owner.uid)).firstName, 'Awa');
  assert.deepEqual([await exists(first), await exists(second)], [false, true]);
  // Someone who isn't a provider, and an older provider without any service.
  assert.ok((await requester.saveProfilePhoto(requester.uid, jpeg('r'))).includes('users%2F'));
  const olderPhoto = await older.saveProfilePhoto(older.uid, jpeg('o'));
  assert.equal((await read('providers', older.uid)).avatar, olderPhoto);
  await updateDoc(doc(older.db, 'providers', older.uid), { firstName: 'Issouf', updatedAt: serverTimestamp() });
  await denied('a provider without services changes other fields', () => updateDoc(
    doc(older.db, 'providers', older.uid), { businessName: 'New', updatedAt: serverTimestamp() }));

  // A failed upload changes nothing.
  failUploads = () => true;
  await assert.rejects(owner.saveProfilePhoto(owner.uid, jpeg('third')));
  failUploads = () => false;
  assert.equal((await read('users', owner.uid, owner)).avatar, second);
  // A failed save leaves no file behind.
  const before = await filesOf(requester.uid);
  await assert.rejects(requester.saveCoverPhoto(requester.uid, jpeg('no provider page')));
  assert.equal(await filesOf(requester.uid), before);
  await assert.rejects(owner.saveProfilePhoto(owner.uid, 'data:image/jpeg;base64,'), { code: 'photo/unreadable' });
  await assert.rejects(owner.saveProfilePhoto(owner.uid, jpeg('x'.repeat(5 * 1024 * 1024 + 1))), { code: 'photo/too-large' });

  const cover = await owner.saveCoverPhoto(owner.uid, jpeg('cover'));
  const newCover = await owner.saveCoverPhoto(owner.uid, jpeg('new cover'));
  assert.equal((await read('providers', owner.uid)).coverImage, newCover);
  assert.deepEqual([await exists(cover), await exists(newCover)], [false, true]);

  // Portfolio: the second photo fails, the others are kept, the retry sends only that one.
  let uploads = 0;
  failUploads = () => ++uploads === 2;
  const steps = [];
  const photos = ['a', 'b', 'c'].map((id) => ({ id, image: jpeg(id), caption: ` Work ${id} ` }));
  const partial = await owner.savePortfolio(owner.uid, photos, (current, total) => steps.push(`${current}/${total}`));
  assert.deepEqual([partial.failed, steps], [1, ['1/3', '2/3', '3/3']]);
  assert.deepEqual((await requester.getPortfolioImages(owner.uid)).map((photo) => photo.id), ['a', 'c']);
  uploads = 10;
  const complete = await owner.savePortfolio(owner.uid, partial.photos);
  assert.deepEqual([complete.failed, uploads], [0, 11]);
  const shown = await requester.getPortfolioImages(owner.uid);
  assert.deepEqual(shown.map(({ id, caption }) => [id, caption]), [['a', 'Work a'], ['b', 'Work b'], ['c', 'Work c']]);
  assert.ok((await Promise.all(shown.map((photo) => exists(photo.image)))).every(Boolean));
  // Removing one deletes its file and keeps the others.
  await owner.savePortfolio(owner.uid, complete.photos.slice(1));
  assert.deepEqual(await Promise.all(shown.map((photo) => exists(photo.image))), [false, true, true]);

  // Rules.
  const record = (portfolioImages, userId = owner.uid) => ({ userId, portfolioImages, updatedAt: serverTimestamp() });
  const mine = shown[1];
  const portfolio = (client) => doc(client.db, 'portfolios', owner.uid);
  await setDoc(portfolio(owner), record(Array.from({ length: 6 }, (_, index) => ({ ...mine, id: `p${index}` }))));
  for (const [label, client, data] of [
    ['someone else edits a portfolio', requester, record([])],
    ['seven photos', owner, record(Array.from({ length: 7 }, (_, index) => ({ ...mine, id: `p${index}` })))],
    ['an outside photo in last place', owner, record([...Array(5).fill(mine), { ...mine, image: 'https://example.test/x.jpg' }])],
    ["another person's photo", owner, record([{ ...mine, image: mine.image.replace(owner.uid, requester.uid) }])],
    ['a long caption', owner, record([{ ...mine, caption: 'x'.repeat(201) }])],
    ['an extra field', owner, record([{ ...mine, tracking: 'x' }])],
    ['a text instead of a list', owner, record('x')],
  ]) await denied(label, () => setDoc(portfolio(client), data));
  await denied('a portfolio without a provider page', () => setDoc(doc(requester.db, 'portfolios', requester.uid), record([], requester.uid)));
  await denied('an outside profile photo', () => updateDoc(doc(owner.db, 'publicProfiles', owner.uid), { avatar: 'https://example.test/x.jpg' }));
  for (const field of ['avatar', 'coverImage']) {
    for (const [label, client, value] of [['outside', owner, 'https://example.test/x.jpg'], ["someone else's page", requester, second]]) {
      await denied(`${field}: ${label}`, () => updateDoc(doc(client.db, 'providers', owner.uid), { [field]: value, updatedAt: serverTimestamp() }));
    }
  }
  console.log('Profile, cover and portfolio photo saving tests passed.');
} finally {
  await Promise.all(people.map(({ app }) => deleteApp(app)));
}
