import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, browserSessionPersistence, connectAuthEmulator, initializeAuth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { isAppTab } from './appTab';

// Public web client configuration (the same project as the mobile app). Local
// development against emulators sets VITE_USE_FIREBASE_EMULATORS=true, which
// also switches to a demo project so nothing can reach live services.
const useEmulators = import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true';

const firebaseConfig = useEmulators
  ? { apiKey: 'demo-api-key', projectId: 'demo-web-sign-in', authDomain: 'demo-web-sign-in.firebaseapp.com', storageBucket: 'demo-web-sign-in.appspot.com', appId: 'demo-web' }
  : {
      apiKey: 'AIzaSyAN1QiM1LLgHC4DjNL6ds3QCIfafmfnBJY',
      authDomain: 'lazonev1-5da5a.firebaseapp.com',
      projectId: 'lazonev1-5da5a',
      // The project's only bucket (google-services.json); the appspot.com one doesn't exist.
      storageBucket: 'lazonev1-5da5a.firebasestorage.app',
      messagingSenderId: '732284471327',
      appId: '1:732284471327:web:7d36a6cc3a773089552d2a',
    };

export const app = initializeApp(firebaseConfig);
// Auth only looks for a saved session in the storage listed here, and moves any
// session it finds into it. Tabs opened by the app list only sessionStorage: the
// session survives reloads, never lands in the browser's shared localStorage, and
// a different account saved in the browser never shows up there.
export const auth = initializeAuth(app, { persistence: isAppTab ? browserSessionPersistence : browserLocalPersistence });
export const db = getFirestore(app);
// Same region as the existing notification functions.
export const functions = getFunctions(app, 'us-central1');
export const storage = getStorage(app);

if (useEmulators) {
  const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
  connectStorageEmulator(storage, host, 9199);
}
