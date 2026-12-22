/**
 * Where a provider's sign-in leads: home, or back to *Delete account* for a
 * person who signed in again to confirm it, or to the choice of an account that
 * waits to be erased (#1176). And whose token the tab holds after it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { Link, Route, Routes } from 'react-router';
import { getAccessToken, setAccessToken } from '../../api/fetchUtils';
import { authServer, holdAnswer, renderTab, sessionOf, tokenOf, traveller, type Answer } from '../../test/authServer';
import { AuthCallbackHandler } from './AuthCallbackHandler';
import { noteDeletionReturn } from './deletionReturn';
import { UserMenu } from './UserMenu';
import { VerifyEmailPage } from './VerifyEmailPage';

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

beforeEach(() => sessionStorage.clear());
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

describe('a person who follows the link to the privacy page before the redirect', () => {
  const landings = (
    <>
      <Link to="/privacy">Privacy</Link>
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackHandler />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="*" element={null} />
      </Routes>
    </>
  );

  it('stays there, signed in, once the provider\'s code is exchanged', async () => {
    authServer({ 'GET /me': [200, marta], 'POST /exchange-code': [200, { accessToken: tokenOf(41, 'fresh') }] });
    const exchange = holdAnswer('/exchange-code');
    renderTab(landings, '/auth/callback?code=c');
    await waitFor(() => expect(exchange.made()).toBe(true));
    fireEvent.click(screen.getByRole('link', { name: 'Privacy' }));
    await act(async () => { exchange.release(); });
    await waitFor(() => expect(getAccessToken()).toBe(tokenOf(41, 'fresh')));
    await act(async () => { await new Promise(resolve => { setTimeout(resolve, 20); }); });
    expect(address()).toBe('/privacy null');
  });

  it.each([[true, '/privacy null'], [false, '/ null']])('is not taken home after the email is verified (left: %s)', async (left, at) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      authServer({ 'GET /me': [200, marta], 'POST /verify-email': [200, sessionOf(marta)] });
      renderTab(landings, '/verify-email?token=t');
      await screen.findByText('Email verified!');
      if (left) fireEvent.click(screen.getByRole('link', { name: 'Privacy' }));
      await act(async () => { await vi.advanceTimersByTimeAsync(2500); });
      expect(address()).toBe(at);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a sign-in made again to delete the account', () => {
  it('leads back to the Account page, once', async () => {
    noteDeletionReturn();
    arrive({ 'POST /exchange-code': [200, { accessToken: tokenOf(41) }] });
    await waitFor(() => expect(address()).toBe('/account {"signedInAgain":true}'));
    expect(sessionStorage).toHaveLength(0);
  });

  it('is forgotten when the provider refused it', async () => {
    noteDeletionReturn();
    arrive({}, 'error=Sign-in%20was%20cancelled');
    await screen.findByRole('alert');
    expect(sessionStorage).toHaveLength(0);
  });

  it('is forgotten once the person opens the sign-in form instead', async () => {
    noteDeletionReturn();
    authServer({});
    renderTab(<UserMenu />, '/');
    fireEvent.click(await screen.findByRole('button', { name: 'Sign In' }));
    expect(sessionStorage).toHaveLength(0);
  });

  it('is not what a sign-in much later was made for', async () => {
    const now = Date.now();
    noteDeletionReturn();
    vi.spyOn(Date, 'now').mockReturnValue(now + 11 * 60_000);
    arrive({ 'POST /exchange-code': [200, { accessToken: tokenOf(41) }] });
    await waitFor(() => expect(address()).toBe('/ null'));
  });

  it('waits for the older session to be renewed, so its token does not replace the fresh one', async () => {
    let renew: (() => void) | undefined;
    const calls = authServer({
      'GET /me': [200, marta], 'POST /refresh': [200, sessionOf(marta, 'older')], 'POST /exchange-code': [200, { accessToken: tokenOf(41, 'fresh') }],
    });
    const answered = fetch;
    vi.stubGlobal('fetch', vi.fn(async (input: string, init: RequestInit) => {
      if (input.endsWith('/refresh')) await new Promise<void>((resolve) => { renew = resolve; });
      return answered(input, init);
    }));
    renderTab(callback, '/auth/callback?code=c');
    await waitFor(() => expect(renew).toBeDefined());
    expect(calls).toEqual([]);
    await act(async () => renew?.());
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(calls.map(call => call.route)).toEqual(['POST /refresh', 'POST /exchange-code', 'GET /me']);
    expect(getAccessToken()).toBe(tokenOf(41, 'fresh'));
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
