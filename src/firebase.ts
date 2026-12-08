import { initializeApp } from 'firebase/app';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentSingleTabManager,
  type Firestore,
} from 'firebase/firestore';

// Firebase web config is supplied at build time through environment variables
// (see .env.example). No config values are committed to the repository.
const env = import.meta.env as unknown as Record<string, string | undefined>;

const firebaseConfig = {
  apiKey: env.FIREBASE_API_KEY ?? '',
  appId: env.FIREBASE_APP_ID ?? '',
  projectId: env.FIREBASE_PROJECT_ID ?? '',
  authDomain: env.FIREBASE_AUTH_DOMAIN ?? '',
  storageBucket: env.FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID ?? '',
  measurementId: '',
  oAuthClientId: env.FIREBASE_OAUTH_CLIENT_ID ?? '',
  recaptchaSiteKey: '',
  firestoreDatabaseId: env.FIRESTORE_DATABASE_ID ?? '',
};

// authDomain, storageBucket and messagingSenderId follow the standard Firebase
// patterns, so a host only has to set them when it deviates from the defaults.
if (!firebaseConfig.authDomain && firebaseConfig.projectId) {
  firebaseConfig.authDomain = `${firebaseConfig.projectId}.firebaseapp.com`;
}
if (!firebaseConfig.storageBucket && firebaseConfig.projectId) {
  firebaseConfig.storageBucket = `${firebaseConfig.projectId}.firebasestorage.app`;
}
if (!firebaseConfig.messagingSenderId && firebaseConfig.appId) {
  firebaseConfig.messagingSenderId = firebaseConfig.appId.split(':')[1] ?? '';
}

const missing = [
  [!firebaseConfig.apiKey, 'FIREBASE_API_KEY'],
  [!firebaseConfig.appId, 'FIREBASE_APP_ID'],
  [!firebaseConfig.projectId, 'FIREBASE_PROJECT_ID'],
  [!firebaseConfig.firestoreDatabaseId, 'FIRESTORE_DATABASE_ID'],
]
  .filter(([missingVar]) => missingVar)
  .map(([, name]) => name as string);

if (missing.length > 0) {
  throw new Error(
    `Missing Firebase config environment variables: ${missing.join(', ')}. ` +
      'Set them in your host build settings (or a local .env file, see .env.example) and rebuild.',
  );
}

export const firebaseConfigValues = firebaseConfig;
const app = initializeApp(firebaseConfig);

// Use the specific database ID when provided, otherwise the (default) database.
// Batch 214: Firestore offline persistence. The device keeps a local copy
// (IndexedDB) of everything a portal has read, so reopening offline no longer
// empties data screens, and writes made offline (chats, marks, statuses,
// check-ins) queue on the device and sync by themselves when data returns.
// Browsers that refuse IndexedDB fall back to the plain in-memory
// instance so sign-in never breaks on them.
// Batch 219: batch 214's multi-tab cache sharing is replaced with the
// single-tab manager. On firebase 12.19.0 the multi-tab setup crashes the
// page's Firestore client when a listener is refused by the security rules
// (every portal has one: tutors and students are refused the admins feed),
// and the crash kills every live listener in the page, so screens fed by
// listeners came up empty while one-shot reads kept working: tutor home
// showed 0 classes and empty lists though the greeting and Next Pay (one-shot
// reads at sign-in) still rendered. The single-tab manager keeps the same
// offline cache and offline write queueing; a second tab of the same portal
// just gets a normal in-memory copy.
let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentSingleTabManager(undefined),
      }),
    },
    firebaseConfig.firestoreDatabaseId || undefined,
  );
} catch {
  dbInstance = firebaseConfig.firestoreDatabaseId
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : getFirestore(app);
}

export const db = dbInstance;

export const auth = getAuth(app);

// Session permanence: hold the sign-in on this device for as long as the
// browser allows, strongest storage first. The SDK's silent fallback used to
// land weak browsers (private-mode setups where IndexedDB is refused) on
// in-memory storage, where any tab reload meant a lost login; state the chain
// explicitly so the strongest storage the browser offers is always picked.
export const authPersistenceReady = (async () => {
  const chain = [browserLocalPersistence, browserSessionPersistence, inMemoryPersistence];
  for (const persistence of chain) {
    try {
      await setPersistence(auth, persistence);
      return;
    } catch {
      // Storage refused; try the next strongest.
    }
  }
})();

export default app;
