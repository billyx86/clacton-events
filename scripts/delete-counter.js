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
 *   node scripts/delete-counter.js            # dry run (default): check existence only, no writes
 *   node scripts/delete-counter.js --dry-run  # explicit dry run (no-op, same as default)
 *   node scripts/delete-counter.js --apply    # delete counters/eventCounter
 *
 * Dry-run is the default (issue #42); pass `--apply` to delete from Firestore.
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

// Issue #42: dry-run is the default; require explicit --apply to delete
// (--dry-run remains accepted as an explicit no-op override).
const APPLY = process.argv.includes('--apply') && !process.argv.includes('--dry-run');
const DRY_RUN = !APPLY;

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
  // Issue #42: log the target project before performing the one-way delete.
  console.log(
    `[apply] deleting counters/eventCounter in project ${firebaseConfig.projectId}`
  );
  await deleteDoc(counterRef);
  console.log('Deleted counters/eventCounter.');
}
