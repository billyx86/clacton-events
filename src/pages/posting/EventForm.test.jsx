/**
 * EventForm tests: verifies plain Firestore document creation (issue #30),
 * denormalised searchIndex persistence (issue #26), and image upload
 * validation / submit error paths (issue #11).
 */
import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { collection, doc, setDoc } from 'firebase/firestore';

import EventForm from './EventForm.jsx';

// vi.hoisted: keep mutable handles above the hoisted vi.mock factories.
const { mockAuth } = vi.hoisted(() => ({
  mockAuth: { cb: null },
}));

vi.mock('../../firebase', () => ({
  auth: {},
  db: {},
  storage: {},
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, cb) => {
    mockAuth.cb = cb;
    return () => {
      mockAuth.cb = null;
    };
  },
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn((_db, name) => ({ type: 'collection', name })),
  doc: vi.fn((...args) => ({ type: 'doc', args })),
  getDoc: vi.fn(async () => ({ exists: () => false, data: () => ({}) })),
  setDoc: vi.fn(async () => {}),
  serverTimestamp: vi.fn(() => ({ type: 'serverTimestamp' })),
  Timestamp: {
    fromDate: vi.fn((d) => ({ type: 'timestamp', value: d })),
  },
}));

vi.mock('firebase/storage', () => ({
  ref: vi.fn(() => ({ type: 'storageRef' })),
  uploadBytes: vi.fn(async () => ({})),
  getDownloadURL: vi.fn(async () => 'https://example.com/img.jpg'),
}));

// Places Autocomplete injects a Maps <script> jsdom never loads.
vi.mock('react-google-places-autocomplete', () => ({
  default: () => <input data-testid="places-mock" />,
}));

// Isolate the author-name resolution from its Firestore read.
vi.mock('../../utils/authorName', () => ({
  resolveAuthorName: () => 'Alice',
}));

const renderForm = () =>
  render(
    <MemoryRouter initialEntries={['/list-event']}>
      <EventForm />
    </MemoryRouter>
  );

const signInAndWait = async () => {
  await waitFor(() => expect(mockAuth.cb).toBeTypeOf('function'));
  await act(async () => {
    mockAuth.cb({ uid: 'alice', email: 'alice@example.com' });
  });
  await waitFor(() =>
    expect(screen.getByText('List an Event')).toBeInTheDocument()
  );
};

const fillForm = async () => {
  fireEvent.change(screen.getByPlaceholderText('Event Title'), {
    target: { value: 'Jazz Night on the Pier' },
  });
  fireEvent.change(screen.getByPlaceholderText('Short Description'), {
    target: { value: 'Live band by the seafront' },
  });
  fireEvent.change(screen.getByPlaceholderText('Long Description'), {
    target: { value: 'Doors at eight, bring a coat for the sea air' },
  });
  fireEvent.change(screen.getByPlaceholderText('Image URL'), {
    target: { value: 'https://example.com/poster.jpg' },
  });
  fireEvent.change(screen.getByPlaceholderText(/date/i), {
    target: { value: '2030-06-01T12:00' },
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.cb = null;
});

test('submitting writes the event directly with searchIndex and without a legacy counter or numeric id (issues #26, #30)', async () => {
  renderForm();
  await signInAndWait();

  await fillForm();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /submit event/i }));
  });

  // Plain setDoc write to a newly generated events doc ref.
  await waitFor(() => expect(setDoc).toHaveBeenCalledTimes(1));
  expect(collection).toHaveBeenCalledWith({}, 'events');

  // The dead counters/eventCounter document must never be touched.
  const counterCalls = doc.mock.calls.filter((args) => args.includes('counters'));
  expect(counterCalls).toHaveLength(0);

  const [writtenRef, written] = setDoc.mock.calls[0];
  expect(writtenRef).toEqual({
    type: 'doc',
    args: [{ type: 'collection', name: 'events' }],
  });

  // No numeric legacy `id` field is written onto new documents.
  expect(written).not.toHaveProperty('id');

  // The index is present and is a plain array (a Firestore field value).
  expect(Array.isArray(written.searchIndex)).toBe(true);
  // It draws tokens from the title, both descriptions, and the default
  // location ("Clacton-on-Sea" → clacton, on, sea).
  expect(written.searchIndex).toEqual([
    'jazz',
    'night',
    'on',
    'the',
    'pier',
    'live',
    'band',
    'by',
    'seafront',
    'doors',
    'at',
    'eight',
    'bring',
    'coat',
    'for',
    'sea',
    'air',
    'clacton',
  ]);

  // All event fields are intact.
  expect(written.content).toBe('Jazz Night on the Pier');
  expect(written.shortDescription).toBe('Live band by the seafront');
  expect(written.longDescription).toBe('Doors at eight, bring a coat for the sea air');
  expect(written.imageUrl).toBe('https://example.com/poster.jpg');
  expect(written.location).toBe('Clacton-on-Sea');
  expect(written.author).toBe('Alice');
  expect(written.emailOfAuthor).toBe('alice@example.com');
  expect(written.createdOn).toEqual({ type: 'serverTimestamp' });
  expect(written.date).toEqual({
    type: 'timestamp',
    value: new Date('2030-06-01T12:00'),
  });
});

test('image upload rejects non-image files and files over 8 MB before resizing (issue #11)', async () => {
  const { container } = renderForm();
  await signInAndWait();

  const fileInput = container.querySelector('input[type="file"]');

  const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
  fireEvent.change(fileInput, { target: { files: [textFile] } });
  expect(screen.getByRole('alert')).toHaveTextContent(
    '"notes.txt" isn\'t an image file.'
  );

  const oversizedImage = new File([new Uint8Array(9 * 1024 * 1024)], 'huge.jpg', {
    type: 'image/jpeg',
  });
  fireEvent.change(fileInput, { target: { files: [oversizedImage] } });
  expect(screen.getByRole('alert')).toHaveTextContent(
    '"huge.jpg" is 9 MB. Keep images under 8 MB.'
  );
});

test('submitting surfaces an error alert when setDoc fails', async () => {
  const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  setDoc.mockRejectedValueOnce(new Error('permission-denied'));

  renderForm();
  await signInAndWait();
  await fillForm();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /submit event/i }));
  });

  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Something went wrong while listing the event. Please try again.'
    )
  );
  consoleErrorSpy.mockRestore();
});
