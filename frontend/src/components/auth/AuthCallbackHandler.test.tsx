/**
 * Where a provider's sign-in leads: home, or to the choice of an account that
 * waits to be erased (#1176). And whose token the tab holds after it.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { getAccessToken, setAccessToken } from '../../api/fetchUtils';
import { authServer, renderTab, sessionOf, tokenOf, traveller, type Answer } from '../../test/authServer';
import { AuthCallbackHandler } from './AuthCallbackHandler';

const WAITING = { deletionToken: 'f'.repeat(64), erasedAfter: '2031-01-05T12:00:00.000Z' };
const marta = traveller({ authProvider: 'google' });

/** The callback at its own address alone, as the app mounts it. */
const callback = (
  <Routes>
    <Route path="/auth/callback" element={<AuthCallbackHandler />} />
    <Route path="*" element={null} />
  </Routes>
);

const arrive = (answers: Record<string, Answer>, query = 'code=c') => {
  const calls = authServer({ 'GET /me': [200, marta], ...answers });
  renderTab(callback, `/auth/callback?${query}`);
  return calls;
};
const address = () => screen.getByRole('status', { name: 'address' }).textContent;

afterEach(() => {
  setAccessToken(null);
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a provider sign-in', () => {
  it('leads home with the session it started', async () => {
    arrive({ 'POST /exchange-code': [200, { accessToken: tokenOf(41, 'fresh') }] });
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(getAccessToken()).toBe(tokenOf(41, 'fresh'));
  });

  it('asks to try again where the code is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    arrive({ 'POST /exchange-code': [401, { error: 'Invalid or expired authorization code' }] });
    expect((await screen.findByRole('alert')).textContent).toBe('Authentication failed. Please try again.');
  });
});

describe('a provider sign-in to an account that waits to be erased', () => {
  it('opens the choice, and keeping the account leads home signed in', async () => {
    arrive({ 'POST /exchange-code': [200, WAITING], 'POST /cancel-deletion': [200, sessionOf(marta, 'kept')] });
    await screen.findByRole('dialog', { name: 'Keep your account?' });
    expect(getAccessToken()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my account' }));
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(getAccessToken()).toBe(tokenOf(41, 'kept'));
    expect(localStorage.getItem('tyr-last-google-email')).toBe(marta.email);
  });

  it('leads home signed in where the browser keeps no address for next time', async () => {
    arrive({ 'POST /exchange-code': [200, WAITING], 'POST /cancel-deletion': [200, sessionOf(marta, 'kept')] });
    const keep = await screen.findByRole('button', { name: 'Keep my account' });
    const denied = () => { throw new DOMException('denied', 'SecurityError'); };
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: denied, removeItem: () => {}, clear: () => {} });
    fireEvent.click(keep);
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(getAccessToken()).toBe(tokenOf(41, 'kept'));
  });

  it('opens the sign-in form once the choice has expired, and closing it leads home', async () => {
    const words = 'This choice has expired. Sign in again.';
    arrive({ 'POST /exchange-code': [200, WAITING], 'POST /cancel-deletion': [401, { error: words }] });
    fireEvent.click(await screen.findByRole('button', { name: 'Keep my account' }));
    await screen.findByRole('dialog', { name: 'Sign In' });
    expect(screen.getByRole('alert')).toHaveTextContent(words);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(address()).toBe('/ null'));
  });
});
