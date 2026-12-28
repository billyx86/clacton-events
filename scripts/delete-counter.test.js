import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const mocks = vi.hoisted(() => ({
  initializeApp: vi.fn(() => ({ name: '[DEFAULT]' })),
  getFirestore: vi.fn(() => ({ service: 'firestore' })),
  doc: vi.fn((db, col, id) => ({ type: 'doc', db, col, id })),
  getDoc: vi.fn(),
  deleteDoc: vi.fn(),
}));

vi.mock('firebase/app', () => ({
  initializeApp: mocks.initializeApp,
}));

vi.mock('firebase/firestore', () => ({
  deleteDoc: mocks.deleteDoc,
  doc: mocks.doc,
  getDoc: mocks.getDoc,
  getFirestore: mocks.getFirestore,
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

  mocks.initializeApp.mockClear();
  mocks.getFirestore.mockClear();
  mocks.doc.mockClear();
  mocks.getDoc.mockReset();
  mocks.getDoc.mockResolvedValue({ exists: () => false });
  mocks.deleteDoc.mockReset();
  mocks.deleteDoc.mockResolvedValue(undefined);

  originalCwd = process.cwd();
  originalArgv = [...process.argv];
  originalEnv = { ...process.env };

  for (const key of Object.keys(VALID_ENV)) {
    delete process.env[key];
  }

  tmpDir = mkdtempSync(join(tmpdir(), 'delete-counter-test-'));
  process.chdir(tmpDir);
  process.argv = ['node', 'scripts/delete-counter.js'];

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

describe('scripts/delete-counter.js', () => {
  test('parses .env without overwriting already-set env vars and initializes Firebase', async () => {
    process.env.EXISTING_PRECEDENCE_VAR = 'keep-existing-value';
    const dotenvContent = [
      ...Object.entries(VALID_ENV).map(([key, value]) => `${key}=${value}`),
      'EXISTING_PRECEDENCE_VAR=from-dotenv',
    ].join('\n');
    writeFileSync(join(tmpDir, '.env'), dotenvContent, 'utf8');

    process.argv = ['node', 'scripts/delete-counter.js', '--dry-run'];
    mocks.getDoc.mockResolvedValueOnce({ exists: () => true });

    await import('./delete-counter.js');

    expect(process.env.EXISTING_PRECEDENCE_VAR).toBe('keep-existing-value');
    expect(mocks.initializeApp).toHaveBeenCalledTimes(1);
    expect(mocks.initializeApp).toHaveBeenCalledWith(EXPECTED_CONFIG);
    expect(mocks.deleteDoc).not.toHaveBeenCalled();
  });

  test('exits with code 1 and logs error when required Firebase env vars are missing', async () => {
    await expect(import('./delete-counter.js')).rejects.toThrow(ExitError);

    expect(exitSpy).toHaveBeenCalledWith(1);
    const errors = errorSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(errors).toContain('Missing Firebase env vars');
    expect(mocks.initializeApp).not.toHaveBeenCalled();
  });

  test('defaults to dry-run without calling deleteDoc when --apply is not passed (#42)', async () => {
    setValidEnv();
    mocks.getDoc.mockResolvedValueOnce({ exists: () => true });

    await import('./delete-counter.js');

    expect(mocks.getDoc).toHaveBeenCalledTimes(1);
    expect(mocks.deleteDoc).not.toHaveBeenCalled();

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('[dry-run]');
    expect(logs).toContain('would delete');
  });

  test('--dry-run with existing counter logs intent without calling deleteDoc', async () => {
    setValidEnv();
    process.argv = ['node', 'scripts/delete-counter.js', '--dry-run'];
    mocks.getDoc.mockResolvedValueOnce({ exists: () => true });

    await import('./delete-counter.js');

    expect(mocks.doc).toHaveBeenCalledWith(
      expect.anything(),
      'counters',
      'eventCounter'
    );
    expect(mocks.getDoc).toHaveBeenCalledTimes(1);
    expect(mocks.deleteDoc).not.toHaveBeenCalled();

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('[dry-run]');
    expect(logs).toContain('would delete');
  });

  test('logs already missing and does not call deleteDoc when counter is absent', async () => {
    setValidEnv();
    mocks.getDoc.mockResolvedValueOnce({ exists: () => false });

    await import('./delete-counter.js');

    expect(mocks.getDoc).toHaveBeenCalledTimes(1);
    expect(mocks.deleteDoc).not.toHaveBeenCalled();

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain('already missing');
  });

  test('deletes counters/eventCounter and logs target project when --apply is passed (#42)', async () => {
    setValidEnv();
    process.argv = ['node', 'scripts/delete-counter.js', '--apply'];
    mocks.getDoc.mockResolvedValueOnce({ exists: () => true });

    await import('./delete-counter.js');

    expect(mocks.deleteDoc).toHaveBeenCalledTimes(1);
    expect(mocks.deleteDoc).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'doc', col: 'counters', id: 'eventCounter' })
    );

    const logs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
    expect(logs).toContain(
      `[apply] deleting counters/eventCounter in project ${VALID_ENV.REACT_APP_FIREBASE_PROJECT_ID}`
    );
    expect(logs).toContain('Deleted counters/eventCounter.');
  });
});
