/**
 * Tests for the account area.
 *
 * The decision the page carries is which accounts are offered a password form.
 * A Google account has no password hash — the endpoint answers it with "not
 * available for OAuth accounts" — so offering the form there is a promise the
 * server refuses. The reverse mistake is worse and less visible: an account
 * whose provider the profile does not name (`auth_provider` is nullable) may
 * still hold a password, and withholding the form from it leaves a person with
 * no way to rotate a credential they actually have.
 */

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router';
import type { PublicUser } from '../../api/auth';

let currentUser: PublicUser | null = null;
let loading = false;
vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: currentUser,
    isAuthenticated: currentUser !== null,
    isLoading: loading,
    changePassword: vi.fn(),
    deleteAccount: vi.fn(),
  }),
}));

import { AccountPage } from './AccountPage';
import { useSignedInAgain } from './useSignedInAgain';

function user(overrides: Partial<PublicUser> = {}): PublicUser {
  return {
    id: 1,
    uuid: '00000000-0000-0000-0000-000000000001',
    email: 'traveller@example.com',
    displayName: 'Traveller',
    role: 'user',
    avatarUrl: null,
    emailVerified: true,
    authProvider: 'local',
    createdAt: '2026-09-01T10:00:00.000Z',
    ...overrides,
  };
}

beforeEach(() => {
  currentUser = user();
  loading = false;
});

function State() {
  return <output aria-label="state">{JSON.stringify(useLocation().state)}</output>;
}

/** As the shell's route draws it. */
function Route() {
  return <AccountPage {...useSignedInAgain()} />;
}

const shell = (state: unknown = null) => (
  <QueryClientProvider client={new QueryClient()}>
    <MemoryRouter initialEntries={[{ pathname: '/account', state }]}><Route /><State /></MemoryRouter>
  </QueryClientProvider>
);
const renderPage = (state: unknown = null) => render(shell(state));

const passwordForm = () => screen.queryByLabelText(/current password/i);

describe('AccountPage', () => {
  it('asks a signed-out visitor to sign in', () => {
    currentUser = null;
    renderPage();

    expect(screen.getByText(/sign in to see your account/i)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your data' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Delete account' })).toBeNull();
    expect(passwordForm()).not.toBeInTheDocument();
  });

  it("offers a signed-out visitor the maps app setting, kept in this browser (#1604)", () => {
    currentUser = null;
    renderPage();
    expect(screen.getByRole('radiogroup')).toBeTruthy();
    expect(screen.getByLabelText('Ask each time: every map side by side')).toBeTruthy();
    expect(screen.getByText('Kept in this browser.')).toBeTruthy();
  });

  it('offers a signed-in visitor their own data as two files (#591)', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Your data' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download JSON' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download spreadsheet (CSV)' })).toBeEnabled();
  });

  it('offers a signed-in visitor the same setting, saved with the account (#1604)', () => {
    currentUser = user();
    renderPage();
    expect(screen.getByLabelText('Google Maps')).toBeTruthy();
    expect(screen.getByText('Saved with your account, on every device you sign in on.')).toBeTruthy();
  });

  it('offers the form to an email-and-password account', () => {
    renderPage();

    expect(screen.getByText('Traveller')).toBeInTheDocument();
    expect(screen.getByText('traveller@example.com')).toBeInTheDocument();
    expect(screen.getByText(/signs in with: email and password/i)).toBeInTheDocument();
    expect(passwordForm()).toBeInTheDocument();
  });

  it('sends a Google account to Google instead of offering a form', () => {
    currentUser = user({ authProvider: 'google' });
    renderPage();

    expect(passwordForm()).not.toBeInTheDocument();
    expect(screen.getByText(/signs in with Google, so it has no password here/i)).toBeInTheDocument();
  });

  it('still offers the form when the profile names no provider', () => {
    currentUser = user({ authProvider: null });
    renderPage();

    expect(passwordForm()).toBeInTheDocument();
  });

  it('names the role of anyone who has one', () => {
    currentUser = user({ role: 'curator' });
    renderPage();

    expect(screen.getByText('Curator')).toBeInTheDocument();
  });

  it('shows nothing while the session is still being resolved', () => {
    loading = true;
    renderPage();

    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('ends with the way to delete the account, which says what it does (#1176)', () => {
    renderPage();
    expect(screen.getAllByRole('heading').at(-1)).toHaveTextContent('Delete account');
    expect(screen.getByText(/hidden at once and erased for good 14 days later/)).toBeInTheDocument();
    expect(screen.queryByText(/signed in again/)).toBeNull();
  });

  it('tells a person sent back from their provider to press the button again, and only once', async () => {
    currentUser = user({ authProvider: 'google' });
    renderPage({ signedInAgain: true });
    expect(screen.getByText('You have signed in again. Press “Delete account” to go on.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete account' })).toHaveFocus();
    await waitFor(() => expect(screen.getByRole('status', { name: 'state' })).toHaveTextContent('null'));
  });
});

describe('a link to a section of the page', () => {
  const scrolled = vi.fn();
  beforeEach(() => {
    scrolled.mockReset();
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) { scrolled(this.id); };
  });
  afterEach(() => { window.location.hash = ''; });

  it.each(['your-data', 'delete-account'])('brings #%s on screen once the account is read, and not before', (id) => {
    window.location.hash = id;
    loading = true;
    const { rerender } = render(shell());
    expect(scrolled).not.toHaveBeenCalled();
    loading = false;
    rerender(shell());
    expect(scrolled.mock.calls).toEqual([[id]]);
    expect(document.getElementById(id)).toHaveTextContent(id === 'your-data' ? 'Your data' : 'Delete account');
  });
});
