#!/usr/bin/env node
/**
 * One-time cleanup of the obsolete `counters/eventCounter` document (issue #30).
 *
 * EventForm used to increment `counters/eventCounter` inside a transaction to
 * stamp a numeric `id` field onto every new event document. Since issue #30
 * removed that transaction and relies solely on Firestore's auto-generated
 * document IDs (while preserving legacy `id` reads on older documents), the
 * counter document is dead state and can be deleted.
 *
 * Usage (from the repo root, with .env present):
 *
 *   node scripts/delete-counter.js            # delete counters/eventCounter
 *   node scripts/delete-counter.js --dry-run  # check existence only, no writes
 *
 * Idempotent: if `counters/eventCounter` is already missing, the script
 * reports that and exits cleanly without issuing a delete.
 */
import { initializeApp } from 'firebase/app';
import { deleteDoc, doc, getDoc, getFirestore } from 'firebase/firestore';

// The client app reads the same vars via import.meta.env (Vite,
// envPrefix: 'REACT_APP_' — see vite.config.mjs). Node doesn't auto-load
// .env, so pull it in here if present, then read the raw REACT_APP_*
// names. A plain .env parser keeps the script dependency-free.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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

const DRY_RUN = process.argv.includes('--dry-run');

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

const app = initializeApp(firebaseConfig);
const firestore = getFirestore(app);

console.log(
  DRY_RUN
    ? 'Dry run — checking counters/eventCounter, no writes.'
    : 'Checking counters/eventCounter…'
);

const counterRef = doc(firestore, 'counters', 'eventCounter');
const counterSnap = await getDoc(counterRef);

if (!counterSnap.exists()) {
  console.log(
    `counters/eventCounter was already missing — nothing to delete.${DRY_RUN ? ' (dry run)' : ''}`
  );
} else if (DRY_RUN) {
  console.log('[dry-run] counters/eventCounter exists — would delete it.');
} else {
  await deleteDoc(counterRef);
  console.log('Deleted counters/eventCounter.');
}
