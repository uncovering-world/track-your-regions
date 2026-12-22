/**
 * What a person reads when a provider sign-in gives no session: for an account
 * they asked to delete, that it is going and until when, since trying again
 * gives the same answer (#1176); for anything else, to try again.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { formatDayMonth } from '../../utils/dateFormat';
import { AuthCallbackHandler } from './AuthCallbackHandler';

const exchangeAnswers = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json' },
})));

const arrive = () => render(
  <MemoryRouter initialEntries={['/auth/callback?code=c']}><AuthCallbackHandler /></MemoryRouter>,
);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a provider sign-in that gives no session', () => {
  it('says that the account is being deleted, and until when', async () => {
    const erasedAfter = '2031-01-05T12:00:00.000Z';
    exchangeAnswers(200, { deletionToken: 'f'.repeat(64), erasedAfter });
    arrive();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('asked to be deleted');
    expect(alert.textContent).toContain(formatDayMonth(erasedAfter));
    expect(alert.textContent).not.toMatch(/try again/i);
  });

  it('asks to try again where the code is refused', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    exchangeAnswers(401, { error: 'Invalid or expired authorization code' });
    arrive();
    expect((await screen.findByRole('alert')).textContent).toBe('Authentication failed. Please try again.');
  });
});
