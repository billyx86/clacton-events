import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: import.meta.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: import.meta.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.REACT_APP_FIREBASE_APP_ID,
  measurementId: import.meta.env.REACT_APP_MEASUREMENT_ID,
};

// Fail fast with an actionable error instead of letting the Firebase SDK
// initialize with undefined config fields (issue #35).
const REQUIRED_FIREBASE_ENV_VARS = [
  ['apiKey', 'REACT_APP_FIREBASE_API_KEY'],
  ['authDomain', 'REACT_APP_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'REACT_APP_FIREBASE_PROJECT_ID'],
  ['storageBucket', 'REACT_APP_FIREBASE_STORAGE_BUCKET'],
  ['messagingSenderId', 'REACT_APP_FIREBASE_MESSAGING_SENDER_ID'],
  ['appId', 'REACT_APP_FIREBASE_APP_ID'],
];

const missingEnvVars = REQUIRED_FIREBASE_ENV_VARS
  .filter(([key]) => {
    const value = firebaseConfig[key];
    return typeof value !== 'string' || value.trim() === '';
  })
  .map(([key, envVar]) => `${key} (${envVar})`);

if (missingEnvVars.length > 0) {
  throw new Error(
    `Missing required Firebase env vars: ${missingEnvVars.join(', ')}`
  );
}

// Initialize Firebase
const app = initializeApp(firebaseConfig);

const auth = getAuth(app);
const storage = getStorage(app);
const db = getFirestore(app);

export { auth, db, storage };
