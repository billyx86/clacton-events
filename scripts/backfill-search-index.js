#!/usr/bin/env node
/**
 * One-time backfill of the denormalised `searchIndex` field (issue #26).
 *
 * EventForm maintains `searchIndex` at write time, but documents created
 * before that change have no index and would never match the server-side
 * `array-contains-any` search. This script walks the `events` collection
 * in batches and adds `searchIndex` to any document missing it, using the
 * exact same tokeniser (buildSearchIndex) the client uses, so backfilled
 * and newly-created documents are indistinguishable to the search query.
 *
 * Usage (from the repo root, with .env present):
 *
 *   node scripts/backfill-search-index.js                     # dry run (default): count only, no writes
 *   node scripts/backfill-search-index.js --dry-run           # explicit dry run (no-op, same as default)
 *   node scripts/backfill-search-index.js --apply             # write searchIndex to unindexed documents
 *   node scripts/backfill-search-index.js --apply --limit 50  # stop after 50 documents
 *
 * Dry-run is the default (issue #42); pass `--apply` to write to Firestore.
 *
 * Idempotent: documents that already carry a non-empty searchIndex are
 * skipped, so re-running is a no-op. Firestore has no field-existence
 * query, so the script pages through the collection by __name__ and
 * filters client-side — fine for a town-size collection.
 */
import { initializeApp } from 'firebase/app';
import {
  collection,
  doc,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  startAfter,
  writeBatch,
} from 'firebase/firestore';

import { buildSearchIndex } from '../src/utils/searchTokens.js';
import { loadFirebaseConfig } from './lib/firebase-config.js';

// Issue #42: dry-run is the default; require explicit --apply to write
// (--dry-run remains accepted as an explicit no-op override).
const APPLY = process.argv.includes('--apply') && !process.argv.includes('--dry-run');
const DRY_RUN = !APPLY;
const limitFlag = process.argv.indexOf('--limit');
const LIMIT = limitFlag !== -1 ? Number(process.argv[limitFlag + 1]) : 0;

const firebaseConfig = loadFirebaseConfig();
const app = initializeApp(firebaseConfig);
const firestore = getFirestore(app);

// Page through 100 docs at a time and flush each page's updates in a single
// Firestore writeBatch (issue #31). Firestore caps writeBatch at 500 writes,
// so a per-page flush stays well under the limit (with a defensive mid-page
// flush if pageSize is ever raised above MAX_BATCH_WRITES).
const pageSize = 100;
const MAX_BATCH_WRITES = 500;
let scanned = 0;
let updated = 0;
let alreadyIndexed = 0;

console.log(DRY_RUN ? 'Dry run — counting documents, no writes.' : 'Backfilling searchIndex…');

let cursor = null;
for (;;) {
  const fetchSize = LIMIT > 0 ? Math.min(pageSize, LIMIT - scanned) : pageSize;
  const constraints = [orderBy('__name__'), limit(fetchSize)];
  if (cursor != null) {
    constraints.splice(1, 0, startAfter(cursor));
  }
  const snapshot = await getDocs(query(collection(firestore, 'events'), ...constraints));
  const docsInPage = snapshot.docs;
  if (docsInPage.length === 0) break;
  cursor = docsInPage[docsInPage.length - 1];

  // Lazily allocate a batch per page so dry-run and pages where every doc is
  // already indexed never create or commit a batch.
  let batch = null;
  let pendingWrites = 0;

  for (const docSnap of docsInPage) {
    // Issue #42: enforce --limit per document inside the page loop so
    // neither dry-run scans nor committed writes can exceed the cap.
    if (LIMIT > 0 && scanned >= LIMIT) break;
    scanned += 1;
    const data = docSnap.data();
    const existing = data.searchIndex;
    if (Array.isArray(existing) && existing.length > 0) {
      alreadyIndexed += 1;
      continue;
    }

    const locationText =
      typeof data.location === 'string'
        ? data.location
        : data.location && typeof data.location === 'object'
          ? data.location.label
          : '';

    const index = buildSearchIndex({
      content: data.content,
      shortDescription: data.shortDescription,
      longDescription: data.longDescription,
      location: locationText,
    });

    if (DRY_RUN) {
      console.log(`  [dry-run] would index "${data.content ?? docSnap.id}" → ${index.length} tokens`);
      continue;
    }

    if (LIMIT > 0 && updated + pendingWrites >= LIMIT) break;

    if (batch === null) {
      batch = writeBatch(firestore);
    }
    batch.update(doc(firestore, 'events', docSnap.id), {
      searchIndex: index,
    });
    pendingWrites += 1;

    if (pendingWrites >= MAX_BATCH_WRITES) {
      await batch.commit();
      updated += pendingWrites;
      batch = null;
      pendingWrites = 0;
    }
  }

  if (batch !== null && pendingWrites > 0) {
    await batch.commit();
    updated += pendingWrites;
  }

  if (LIMIT > 0 && scanned >= LIMIT) {
    console.log(`Stopped at --limit ${LIMIT}.`);
    break;
  }
  if (docsInPage.length < fetchSize) break;
}

console.log(
  `\nDone. scanned=${scanned} updated=${updated} already-indexed=${alreadyIndexed}${DRY_RUN ? ' (dry run)' : ''}`
);
