import React from 'react';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { getDoc } from 'firebase/firestore';
import { signOut } from 'firebase/auth';

import Header from './Header.jsx';

const { mockAuth } = vi.hoisted(() => ({
  mockAuth: { cb: null },
}));

vi.mock('../firebase', () => ({
  auth: {},
  db: {},
}));

vi.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, cb) => {
    mockAuth.cb = cb;
    return () => {
      mockAuth.cb = null;
    };
  },
  signOut: vi.fn(() => Promise.resolve()),
}));

vi.mock('firebase/firestore', () => ({
  doc: vi.fn((_db, col, id) => ({ col, id })),
  getDoc: vi.fn(),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.cb = null;
});

afterEach(() => {
  vi.restoreAllMocks();
});

test('business accounts display the full profile name', async () => {
  getDoc.mockResolvedValueOnce({
    exists: () => true,
    data: () => ({ name: 'Clacton Pier Co', accountType: 'business' }),
  });

  render(<Header />);
  await act(async () => {
    mockAuth.cb({ uid: 'biz1', email: 'pier@example.com' });
  });

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Clacton Pier Co' })).toBeInTheDocument()
  );
});

test('personal accounts display the first word of the profile name', async () => {
  getDoc.mockResolvedValueOnce({
    exists: () => true,
    data: () => ({ name: 'Jane Doe', accountType: 'personal' }),
  });

  render(<Header />);
  await act(async () => {
    mockAuth.cb({ uid: 'u1', email: 'jane@example.com' });
  });

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Jane' })).toBeInTheDocument()
  );
});

test('missing user document falls back via resolveAuthorName without console.log (issue #34)', async () => {
  const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  getDoc.mockResolvedValueOnce({
    exists: () => false,
    data: () => ({}),
  });

  render(<Header />);
  await act(async () => {
    mockAuth.cb({ uid: 'u2', email: 'alice@example.com', displayName: 'Alice Smith' });
  });

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Alice Smith' })).toBeInTheDocument()
  );
  expect(consoleLogSpy).not.toHaveBeenCalled();
});

test('failed user document read is caught, logs console.error, and falls back via resolveAuthorName (issue #34)', async () => {
  const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  getDoc.mockRejectedValueOnce(new Error('permission-denied'));

  render(<Header />);
  await act(async () => {
    mockAuth.cb({ uid: 'u3', email: 'bob@example.com' });
  });

  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'bob' })).toBeInTheDocument()
  );
  expect(consoleErrorSpy).toHaveBeenCalledWith(
    'Failed to read user profile document:',
    expect.any(Error)
  );
});

test('handleSignOut logs failures via console.error rather than console.log (issue #34)', async () => {
  const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  getDoc.mockResolvedValueOnce({
    exists: () => true,
    data: () => ({ name: 'Jane Doe', accountType: 'personal' }),
  });
  signOut.mockRejectedValueOnce(new Error('network-error'));

  render(<Header />);
  await act(async () => {
    mockAuth.cb({ uid: 'u1', email: 'jane@example.com' });
  });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Jane' })).toBeInTheDocument()
  );

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Log Out' }));
  });

  await waitFor(() =>
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      'Failed to sign out:',
      expect.any(Error)
    )
  );
  expect(consoleLogSpy).not.toHaveBeenCalled();
});

test('hamburger toggle is a button with aria-expanded/aria-controls that toggles nav visibility (issue #37)', () => {
  render(<Header />);

  const toggleButton = screen.getByRole('button', { name: 'Toggle navigation' });
  const nav = screen.getByRole('navigation');

  expect(toggleButton).toHaveAttribute('type', 'button');
  expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
  expect(toggleButton).toHaveAttribute('aria-controls', 'header-nav');
  expect(nav).toHaveAttribute('id', 'header-nav');
  expect(nav).not.toHaveClass('show');

  fireEvent.click(toggleButton);
  expect(toggleButton).toHaveAttribute('aria-expanded', 'true');
  expect(nav).toHaveClass('show');

  fireEvent.click(toggleButton);
  expect(toggleButton).toHaveAttribute('aria-expanded', 'false');
  expect(nav).not.toHaveClass('show');
});
