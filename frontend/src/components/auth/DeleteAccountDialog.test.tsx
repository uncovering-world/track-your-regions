/**
 * *Delete account* on the Account page (#1176): what the person is told before
 * they confirm, what each refusal says and where, and what is left on the
 * screen once the account is asked to be deleted.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ACCOUNT_DELETION_DAYS } from '@tyr/shared/auth';
import { getAccessToken, refreshSession, setAccessToken } from '../../api/fetchUtils';
import type { PublicUser } from '../../api/auth';
import { authServer, holdAnswer, renderTab, sessionOf, tokenOf, traveller, type Answer, type Call } from '../../test/authServer';
import { formatDayMonth } from '../../utils/dateFormat';
import { AccountPage } from './AccountPage';
import { takeDeletionReturn } from './deletionReturn';
import { UserMenu } from './UserMenu';

const ERASED_AFTER = '2031-01-05T12:00:00.000Z';
const NEEDS_SIGN_IN = 'To delete your account, sign in again and ask within 10 minutes.';

let calls: Call[];

/** The Account page of someone signed in, whose request is answered so. */
async function page(user: PublicUser, answer: Answer = [200, { erasedAfter: ERASED_AFTER }]) {
  const answers: Record<string, Answer> = {
    'POST /refresh': [200, sessionOf(user)], 'GET /me': [200, user], 'POST /delete-account': answer,
  };
  calls = authServer(answers);
  renderTab(<><UserMenu /><AccountPage signedInAgain={false} onSignedInAgainSaid={() => {}} /></>);
  await screen.findByRole('heading', { name: 'Delete account' });
  return answers;
}

const openButton = () => screen.getByRole('button', { name: 'Delete account' });
function openDialog() {
  openButton().focus();
  fireEvent.click(openButton());
  return screen.getByRole('dialog', { name: 'Delete your account?' });
}
const type = (password: string) => fireEvent.change(screen.getByLabelText(/your password/i), { target: { value: password } });
const confirm = (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Delete account' }));
const asked = () => calls.filter(call => call.route === 'POST /delete-account');

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  setAccessToken(null);
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what the dialog says before anything is done', () => {
  it('names the account, the day it is erased after and what goes, and offers the files first', async () => {
    await page(traveller());
    const dialog = openDialog();
    const day = formatDayMonth(new Date(Date.now() + ACCOUNT_DELETION_DAYS * 86_400_000).toISOString());
    expect(dialog.textContent).toContain('marta.kowalska@example.org is hidden from everybody at once');
    expect(dialog.textContent).toContain(`erased for good after ${day}. To keep it, sign in before then.`);
    expect(dialog.textContent).toContain('Your visits, trips, notes and settings are erased with it.');
    expect(dialog.textContent).not.toContain('catalogue');
    expect(within(dialog).getByRole('button', { name: 'Download JSON' })).toBeEnabled();
    expect(asked()).toEqual([]);
  });

  it.each(['curator', 'admin'] as const)('tells a %s that their catalogue work stays, without their name', async (role) => {
    await page(traveller({ role }));
    expect(openDialog().textContent).toContain('What you changed in the catalogue stays, shown as made by “a deleted account”.');
  });

  it('asks for the password as a password manager reads it, and sends nothing without one', async () => {
    await page(traveller());
    const dialog = openDialog();
    expect(screen.getByLabelText(/your password/i)).toHaveAttribute('autocomplete', 'current-password');
    expect(within(dialog).getByRole('button', { name: 'Show password' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Delete account' })).toBeDisabled();
  });

  it('gives the focus back to its button and forgets what was typed when it is cancelled', async () => {
    await page(traveller());
    const dialog = openDialog();
    expect(dialog.contains(document.activeElement) || document.activeElement?.contains(dialog)).toBe(true);
    type('warsaw-1998');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(openButton()).toHaveFocus();
    openDialog();
    expect(screen.getByLabelText(/your password/i)).toHaveValue('');
  });
});

describe('once the account is asked to be deleted', () => {
  it('signs the tab out and leaves one statement with the server’s day', async () => {
    localStorage.setItem('tyr-last-google-email', 'marta.kowalska@example.org');
    await page(traveller());
    const dialog = openDialog();
    type('warsaw-1998');
    confirm(dialog);

    const statement = await screen.findByRole('heading', { name: 'Your account is hidden' });
    expect(asked().map(call => call.body)).toEqual([{ password: 'warsaw-1998' }]);
    expect(document.body.textContent).toContain(`erased for good after ${formatDayMonth(ERASED_AFTER)}`);
    expect(statement).toHaveFocus();
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem('tyr-last-google-email')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.body.textContent).not.toContain('Marta');
    expect(screen.queryByRole('heading', { name: 'Your data' })).toBeNull();
  });

  it('is said of that account alone: not once another has signed in here and out', async () => {
    const answers = await page(traveller());
    const dialog = openDialog();
    type('warsaw-1998');
    confirm(dialog);
    await screen.findByRole('heading', { name: 'Your account is hidden' });

    const jan = traveller({ id: 42, email: 'jan.nowak@example.org', displayName: 'Jan Nowak' });
    answers['POST /login'] = [200, sessionOf(jan)];
    fireEvent.click(await screen.findByRole('button', { name: 'Sign In' }));
    fireEvent.change(await screen.findByLabelText(/email/i), { target: { value: jan.email } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'gdansk-2001' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign In' }));
    await screen.findByRole('heading', { name: 'Jan Nowak' });
    act(() => { window.dispatchEvent(new CustomEvent('auth:session-expired')); });
    expect(screen.getByText('Sign in to see your account.')).toBeInTheDocument();
    expect(screen.queryByText('Your account is hidden')).toBeNull();
  });
});

it('closes when another tab’s sign-in brings another account, with what was typed for the first', async () => {
  const answers = await page(traveller());
  openDialog();
  type('warsaw-1998');
  answers['POST /refresh'] = [200, sessionOf(traveller({ id: 42, email: 'jan.nowak@example.org', displayName: 'Jan Nowak' }))];
  await act(async () => { await refreshSession(); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('heading', { name: 'Jan Nowak' })).toBeInTheDocument();
  expect(asked()).toEqual([]);
});

describe('when another tab’s sign-in brings another account while the request is on its way', () => {
  const jan = traveller({ id: 42, email: 'jan.nowak@example.org', displayName: 'Jan Nowak' });

  const signedOut = () => act(() => { window.dispatchEvent(new CustomEvent('auth:session-expired')); });

  /** Marta confirms, the answer of `path` is kept back, and Jan's session comes in, and does what it does, before it. */
  async function overtaken(path: string, meanwhile: () => void = () => {}) {
    const answers = await page(traveller());
    const dialog = openDialog();
    type('warsaw-1998');
    const { made, release } = holdAnswer(path);
    confirm(dialog);
    await waitFor(() => expect(made()).toBe(true));
    answers['POST /refresh'] = [200, sessionOf(jan)];
    await act(async () => { await refreshSession(); });
    await screen.findByRole('heading', { name: 'Jan Nowak' });
    meanwhile();
    await act(async () => release());
  }

  it('sends nothing once the first of its two requests has been overtaken', async () => {
    await overtaken('/me');
    expect(asked()).toEqual([]);
    expect(getAccessToken()).toBe(tokenOf(jan.id));
  });

  it('leaves the other account signed in, and says nothing of the first to it', async () => {
    await overtaken('/delete-account');
    expect(asked().map(call => call.authorization)).toEqual([`Bearer ${tokenOf(41)}`]);
    expect(getAccessToken()).toBe(tokenOf(jan.id));
    expect(screen.getByRole('heading', { name: 'Jan Nowak' })).toBeInTheDocument();
    signedOut();
    expect(screen.getByText('Sign in to see your account.')).toBeInTheDocument();
    expect(screen.queryByText('Your account is hidden')).toBeNull();
  });

  it('says nothing of the first where the other has signed out before the answer comes', async () => {
    await overtaken('/delete-account', signedOut);
    expect(asked()).toHaveLength(1);
    expect(screen.getByText('Sign in to see your account.')).toBeInTheDocument();
    expect(screen.queryByText('Your account is hidden')).toBeNull();
  });
});

describe('a refusal', () => {
  it('says a wrong password under the field, and takes the person back to it', async () => {
    await page(traveller(), [401, { error: 'The password is incorrect.' }]);
    const dialog = openDialog();
    type('warsaw-1989');
    confirm(dialog);
    expect(await screen.findByRole('alert')).toHaveTextContent('The password is incorrect.');
    const field = screen.getByLabelText(/your password/i);
    expect(field).toHaveAccessibleDescription('The password is incorrect.');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(field).toHaveFocus());
    expect(getAccessToken()).not.toBeNull();
  });

  it.each<[string, Answer, string]>([
    ['a spent limit', [429, { error: 'Too many login attempts, please try again later' }], 'Too many attempts. Nothing was changed. Try again in 15 minutes.'],
    ['the last admin', [409, { error: 'You are the only administrator, and the site needs one. Make another account an administrator first.', code: 'LAST_ADMIN' }],
      'You are the only administrator, and the site needs one. Make another account an administrator first.'],
    ['no answer', 'unreachable', 'The server could not be reached. Check your connection and try again.'],
    ['a gateway’s page', [502, {}], 'The server could not be reached. Check your connection and try again.'],
  ])('says %s in the dialog, and the account stands', async (_, answer, words) => {
    await page(traveller({ role: 'admin' }), answer);
    const dialog = openDialog();
    type('warsaw-1998');
    confirm(dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(words);
    expect(within(dialog).getByRole('button', { name: 'Delete account' })).toBeEnabled();
    expect(getAccessToken()).not.toBeNull();
  });

  it('leaves the signed-out page, and no dialog, where another tab has ended the session', async () => {
    const answers = await page(traveller());
    const dialog = openDialog();
    type('warsaw-1998');
    answers['GET /me'] = [401, { error: 'Invalid or expired token' }];
    answers['POST /refresh'] = [401, { error: 'Refresh token required' }];
    confirm(dialog);
    expect(await screen.findByText('Sign in to see your account.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(asked()).toEqual([]);
  });
});

describe('an account with no password', () => {
  const google = traveller({ authProvider: 'google' });

  it('is asked for none, and for a sign-in with its provider where the server wants one', async () => {
    await page(google, [403, { error: NEEDS_SIGN_IN, code: 'RECENT_SIGN_IN_REQUIRED' }]);
    const dialog = openDialog();
    expect(screen.queryByLabelText(/your password/i)).toBeNull();
    confirm(dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NEEDS_SIGN_IN);
    expect(asked().map(call => call.body)).toEqual([{}]);

    const leave = vi.spyOn(window.location, 'href', 'set').mockImplementation(() => undefined);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign in with Google' }));
    expect(leave).toHaveBeenCalledTimes(1);
    const url = new URL(leave.mock.calls[0][0]);
    expect([url.pathname, url.searchParams.get('login_hint')]).toEqual(['/api/auth/google', google.email]);
    expect(takeDeletionReturn()).toBe(true);
  });

  it('says in the dialog that nothing was changed where a 401 is about no password', async () => {
    await page(google, [401, { error: 'Invalid or expired token' }]);
    const dialog = openDialog();
    confirm(dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Nothing was changed. Try again.');
    expect(within(dialog).getByRole('button', { name: 'Delete account' })).toBeEnabled();
  });

  it('says why in the dialog where the profile names no provider to sign in with', async () => {
    await page(traveller({ authProvider: null }), [403, { error: NEEDS_SIGN_IN, code: 'RECENT_SIGN_IN_REQUIRED' }]);
    const dialog = openDialog();
    type('anything');
    confirm(dialog);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(NEEDS_SIGN_IN);
    expect(within(dialog).queryByRole('button', { name: /sign in with/i })).toBeNull();
  });
});
