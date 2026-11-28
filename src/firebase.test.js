import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

vi.mock('firebase/app', () => ({
  initializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
}));

vi.mock('firebase/auth', () => ({
  getAuth: vi.fn(() => ({ service: 'auth' })),
}));

vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(() => ({ service: 'firestore' })),
}));

vi.mock('firebase/storage', () => ({
  getStorage: vi.fn(() => ({ service: 'storage' })),
}));

const VALID_ENV = {
  REACT_APP_FIREBASE_API_KEY: 'test-api-key',
  REACT_APP_FIREBASE_AUTH_DOMAIN: 'test.firebaseapp.com',
  REACT_APP_FIREBASE_PROJECT_ID: 'test-project',
  REACT_APP_FIREBASE_STORAGE_BUCKET: 'test.appspot.com',
  REACT_APP_FIREBASE_MESSAGING_SENDER_ID: '1234567890',
  REACT_APP_FIREBASE_APP_ID: '1:1234567890:web:abcdef',
};

const clearFirebaseEnvs = () => {
  for (const key of [
    ...Object.keys(VALID_ENV),
    'REACT_APP_MEASUREMENT_ID',
  ]) {
    vi.stubEnv(key, '');
  }
};

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  clearFirebaseEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test('throws naming all missing required Firebase env vars before initializeApp (issue #35)', async () => {
  await expect(import('./firebase.js')).rejects.toThrow(
    'Missing required Firebase env vars: ' +
      'apiKey (REACT_APP_FIREBASE_API_KEY), ' +
      'authDomain (REACT_APP_FIREBASE_AUTH_DOMAIN), ' +
      'projectId (REACT_APP_FIREBASE_PROJECT_ID), ' +
      'storageBucket (REACT_APP_FIREBASE_STORAGE_BUCKET), ' +
      'messagingSenderId (REACT_APP_FIREBASE_MESSAGING_SENDER_ID), ' +
      'appId (REACT_APP_FIREBASE_APP_ID)'
  );
  expect(initializeApp).not.toHaveBeenCalled();
});

test('throws naming only the subset of required Firebase env vars that are missing (issue #35)', async () => {
  for (const [key, value] of Object.entries(VALID_ENV)) {
    if (key !== 'REACT_APP_FIREBASE_API_KEY' && key !== 'REACT_APP_FIREBASE_PROJECT_ID') {
      vi.stubEnv(key, value);
    }
  }

  await expect(import('./firebase.js')).rejects.toThrow(
    'Missing required Firebase env vars: ' +
      'apiKey (REACT_APP_FIREBASE_API_KEY), ' +
      'projectId (REACT_APP_FIREBASE_PROJECT_ID)'
  );
  expect(initializeApp).not.toHaveBeenCalled();
});

test('initializes Firebase and exports auth, db, and storage when required env vars are set (issue #35)', async () => {
  for (const [key, value] of Object.entries(VALID_ENV)) {
    vi.stubEnv(key, value);
  }

  const mod = await import('./firebase.js');

  expect(initializeApp).toHaveBeenCalledTimes(1);
  expect(initializeApp).toHaveBeenCalledWith({
    apiKey: 'test-api-key',
    authDomain: 'test.firebaseapp.com',
    projectId: 'test-project',
    storageBucket: 'test.appspot.com',
    messagingSenderId: '1234567890',
    appId: '1:1234567890:web:abcdef',
    measurementId: '',
  });
  expect(getAuth).toHaveBeenCalledTimes(1);
  expect(getFirestore).toHaveBeenCalledTimes(1);
  expect(getStorage).toHaveBeenCalledTimes(1);
  expect(mod.auth).toEqual({ service: 'auth' });
  expect(mod.db).toEqual({ service: 'firestore' });
  expect(mod.storage).toEqual({ service: 'storage' });
});
