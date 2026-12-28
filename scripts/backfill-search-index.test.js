import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mocks = vi.hoisted(() => {
  const state = {
    batches: [],
  };

  const initializeApp = vi.fn(() => ({ name: '[DEFAULT]' }));
  const getFirestore = vi.fn(() => ({ service: 'firestore' }));
  const collection = vi.fn((db, name) => ({ type: 'collection', db, name }));
  const doc = vi.fn((db, col, id) => ({ type: 'doc', db, col, id }));
  const orderBy = vi.fn((field) => ({ type: 'orderBy', field }));
  const limit = vi.fn((n) => ({ type: 'limit', n }));
  const startAfter = vi.fn((cursor) => ({ type: 'startAfter', cursor }));
  const query = vi.fn((col, ...constraints) => ({ type: 'query', col, constraints }));
  const getDocs = vi.fn();
  const writeBatch = vi.fn(() => {
    const batch = {
      update: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    };
    state.batches.push(batch);
    return batch;
  });

  return {
    state,
    initializeApp,
    getFirestore,
    collection,
    doc,
    orderBy,
    limit,
    startAfter,
    query,
    getDocs,
    writeBatch,
  };
});

vi.mock('firebase/app', () => ({
  initializeApp: mocks.initializeApp,
}));

vi.mock('firebase/firestore', () => ({
  collection: mocks.collection,
  doc: mocks.doc,
  getDocs: mocks.getDocs,
  getFirestore: mocks.getFirestore,
  limit: mocks.limit,
  orderBy: mocks.orderBy,
  query: mocks.query,
  startAfter: mocks.startAfter,
  writeBatch: mocks.writeBatch,
}));

class ExitError extends Error {
  constructor(code) {
    super(`process.exit(${code})`);
    this.name = 'ExitError';
    this.code = code;
  }
}

const VALID_ENV = {
  REACT_APP_FIREBASE_API_KEY: 'test-api-key',
  REACT_APP_FIREBASE_AUTH_DOMAIN: 'test.firebaseapp.com',
  REACT_APP_FIREBASE_PROJECT_ID: 'test-project',
  REACT_APP_FIREBASE_STORAGE_BUCKET: 'test.appspot.com',
  REACT_APP_FIREBASE_MESSAGING_SENDER_ID: '1234567890',
  REACT_APP_FIREBASE_APP_ID: '1:1234567890:web:abcdef',
};

const EXPECTED_CONFIG = {
  apiKey: VALID_ENV.REACT_APP_FIREBASE_API_KEY,
  authDomain: VALID_ENV.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: VALID_ENV.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: VALID_ENV.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: VALID_ENV.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: VALID_ENV.REACT_APP_FIREBASE_APP_ID,
};

const makeDocSnap = (id, data) => ({
  id,
  data: () => data,
});

let originalCwd;
let originalArgv;
let originalEnv;
let tmpDir;
let exitSpy;
let logSpy;
let errorSpy;

const setValidEnv = () => {
  for (const [key, value] of Object.entries(VALID_ENV)) {
    process.env[key] = value;
  }
};

beforeEach(() => {
  vi.resetModules();

  mocks.state.batches = [];
  mocks.initializeApp.mockClear();
  mocks.getFirestore.mockClear();
  mocks.collection.mockClear();
  mocks.doc.mockClear();
  mocks.orderBy.mockClear();
  mocks.limit.mockClear();
  mocks.startAfter.mockClear();
  mocks.query.mockClear();
  mocks.getDocs.mockReset();
  mocks.getDocs.mockResolvedValue({ docs: [] });
  mocks.writeBatch.mockClear();

  originalCwd = process.cwd();
  originalArgv = [...process.argv];
  originalEnv = { ...process.env };

  for (const key of Object.keys(VALID_ENV)) {
    delete process.env[key];
  }

  tmpDir = mkdtempSync(join(tmpdir(), 'backfill-search-index-test-'));
  process.chdir(tmpDir);
  process.argv = ['node', 'scripts/backfill-search-index.js'];

  exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new ExitError(code);
  });
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  exitSpy.mockRestore();
  logSpy.mockRestore();
  errorSpy.mockRestore();

  process.chdir(originalCwd);
  rmSync(tmpDir, { recursive: true, force: true });
  process.argv = originalArgv;

  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) {
      delete process.env[key];
    }
  }
  for (const [key, value] of Object.entries(originalEnv)) {
    process.env[key] = value;
  }
});

describe('scripts/backfill-search-index.js', () => {
  test('parses .env without overwriting already-set env vars and initializes Firebase', async () => {
    process.env.EXISTING_PRECEDENCE_VAR = 'keep-existing-value';
    const dotenvContent = [
      ...Object.entries(VALID_ENV).map(([key, value]) => `${key}=${value}`),
      'EXISTING_PRECEDENCE_VAR=from-dotenv',
    ].join('\n');
    writeFileSync(join(tmpDir, '.env'), dotenvContent, 'utf8');

    process.argv = ['node', 'scripts/backfill-search-index.js', '--dry-run'];

    await import('./backfill-search-index.js');

    expect(process.env.EXISTING_PRECEDENCE_VAR).toBe('keep-existing-value');
    expect(mocks.initializeApp).toHaveBeenCalledTimes(1);
    expect(mocks.initializeApp).toHaveBeenCalledWith(EXPECTED_CONFIG);
    expect(mocks.writeBatch).not.toHaveBeenCalled();
  });

  test('exits with code 1 and logs error when required Firebase env vars are missing', async () => {
    await expect(import('./backfill-search-index.js')).rejects.toThrow(ExitError);

    expect(exitSpy).toHaveBeenCalledWith(1);
    const errors = errorSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(errors).toContain('Missing Firebase env vars');
    expect(mocks.initializeApp).not.toHaveBeenCalled();
  });

  test('defaults to dry-run (no writes) when --apply is not passed (#42)', async () => {
    setValidEnv();
    mocks.getDocs.mockResolvedValueOnce({
      docs: [
        makeDocSnap('evt-1', {
          content: 'Mustermann concert',
          shortDescription: 'line1',
          longDescription: 'line2',
          location: 'Town Square',
        }),
      ],
    });

    await import('./backfill-search-index.js');

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('Dry run');
    expect(logs).toContain('[dry-run] would index');
    expect(logs).toContain('Done. scanned=1 updated=0 already-indexed=0 (dry run)');
    expect(mocks.writeBatch).not.toHaveBeenCalled();
  });

  test('--dry-run logs documents that would be indexed without creating a writeBatch', async () => {
    setValidEnv();
    process.argv = ['node', 'scripts/backfill-search-index.js', '--dry-run'];
    mocks.getDocs.mockResolvedValueOnce({
      docs: [
        makeDocSnap('evt-1', {
          content: 'Mustermann concert',
          shortDescription: 'line1',
          longDescription: 'line2',
          location: 'Town Square',
        }),
      ],
    });

    await import('./backfill-search-index.js');

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('Dry run');
    expect(logs).toContain('[dry-run] would index');
    expect(mocks.writeBatch).not.toHaveBeenCalled();
  });

  test('batches updates for unindexed docs in a full 100-doc page and skips indexed docs when --apply is passed', async () => {
    setValidEnv();
    process.argv = ['node', 'scripts/backfill-search-index.js', '--apply', '--limit', '0'];

    const fullPageDocs = [
      makeDocSnap('evt-0', {
        content: 'Pier Fireworks',
        shortDescription: 'Evening show',
        longDescription: 'By the sea',
        location: 'Clacton Pier',
      }),
      makeDocSnap('evt-1', {
        content: 'Craft Market',
        shortDescription: 'Local stalls',
        longDescription: 'Handmade goods',
        location: { label: 'Town Square' },
      }),
      ...Array.from({ length: 98 }, (_, i) =>
        makeDocSnap(`evt-${i + 2}`, {
          content: `Indexed Event ${i + 2}`,
          searchIndex: ['tok'],
        })
      ),
    ];

    mocks.getDocs
      .mockResolvedValueOnce({ docs: fullPageDocs })
      .mockResolvedValueOnce({ docs: [] });

    await import('./backfill-search-index.js');

    expect(mocks.writeBatch).toHaveBeenCalledTimes(1);
    const [batch] = mocks.state.batches;
    expect(batch.update).toHaveBeenCalledTimes(2);
    expect(batch.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ type: 'doc', col: 'events', id: 'evt-0' }),
      {
        searchIndex: expect.arrayContaining([
          'pier',
          'fireworks',
          'evening',
          'show',
          'clacton',
        ]),
      }
    );
    expect(batch.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ type: 'doc', col: 'events', id: 'evt-1' }),
      {
        searchIndex: expect.arrayContaining([
          'craft',
          'market',
          'town',
          'square',
        ]),
      }
    );
    expect(batch.commit).toHaveBeenCalledTimes(1);

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('Done. scanned=100 updated=2 already-indexed=98');
  });

  test('stops at the limit within the page (#42)', async () => {
    setValidEnv();
    process.argv = ['node', 'scripts/backfill-search-index.js', '--limit', '2'];

    const threeDocPage = [
      makeDocSnap('evt-1', { content: 'Event 1', searchIndex: ['event'] }),
      makeDocSnap('evt-2', { content: 'Event 2', searchIndex: ['event'] }),
      makeDocSnap('evt-3', { content: 'Event 3', searchIndex: ['event'] }),
    ];

    mocks.getDocs.mockResolvedValueOnce({ docs: threeDocPage });

    await import('./backfill-search-index.js');

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('Stopped at --limit 2.');
    expect(logs).toContain('Done. scanned=2 updated=0 already-indexed=2 (dry run)');
    expect(mocks.getDocs).toHaveBeenCalledTimes(1);
  });

  test('--apply with --limit bounds writes mid-page and does not commit beyond the limit (#42)', async () => {
    setValidEnv();
    process.argv = ['node', 'scripts/backfill-search-index.js', '--apply', '--limit', '2'];

    const fourUnindexedDocs = [
      makeDocSnap('evt-1', { content: 'Event One', location: 'Pier' }),
      makeDocSnap('evt-2', { content: 'Event Two', location: 'Beach' }),
      makeDocSnap('evt-3', { content: 'Event Three', location: 'Town' }),
      makeDocSnap('evt-4', { content: 'Event Four', location: 'Park' }),
    ];

    mocks.getDocs.mockResolvedValueOnce({ docs: fourUnindexedDocs });

    await import('./backfill-search-index.js');

    expect(mocks.writeBatch).toHaveBeenCalledTimes(1);
    const [batch] = mocks.state.batches;
    expect(batch.update).toHaveBeenCalledTimes(2);
    expect(batch.commit).toHaveBeenCalledTimes(1);

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('Stopped at --limit 2.');
    expect(logs).toContain('Done. scanned=2 updated=2 already-indexed=0');
    expect(mocks.getDocs).toHaveBeenCalledTimes(1);
  });
});
