/**
 * Shared Firebase configuration loader for maintenance scripts (#46).
 *
 * The client app reads the same vars via import.meta.env (Vite,
 * envPrefix: 'REACT_APP_' — see vite.config.mjs). Node doesn't auto-load
 * .env, so pull it in here if present, then read the raw REACT_APP_*
 * names. A plain .env parser keeps the scripts dependency-free.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadFirebaseConfig() {
  const envPath = resolve(process.cwd(), '.env');
  try {
    for (const line of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2];
      }
    }
  } catch {
    // No .env file — fall through and the missing-var check below reports it.
  }

  const firebaseConfig = {
    apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
    authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
    storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.REACT_APP_FIREBASE_APP_ID,
  };

  const missing = Object.entries(firebaseConfig)
    .filter(([, value]) => !value)
    .map(([key]) => key);
  if (missing.length > 0) {
    console.error(
      `Missing Firebase env vars: ${missing.join(', ')}. ` +
        'Copy .env.example to .env and fill them in first.'
    );
    process.exit(1);
  }

  return firebaseConfig;
}
