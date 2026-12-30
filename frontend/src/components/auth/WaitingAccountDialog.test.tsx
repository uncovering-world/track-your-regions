/**
 * A sign-in to an account that waits to be erased (#1176, ADR-0282), from the
 * sign-in dialog: keep it, or erase it now after a second question. Neither a
 * failure that left the one-time token good nor one that used it up reads as
 * the other.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { setAccessToken, getAccessToken } from '../../api/fetchUtils';
import { authServer, holdAnswer, renderTab, sessionOf, tokenOf, traveller, type Answer, type Call } from '../../test/authServer';
import { formatDayMonth } from '../../utils/dateFormat';
import { UserMenu } from './UserMenu';

const WAITING = { deletionToken: 'f'.repeat(64), erasedAfter: '2031-01-05T12:00:00.000Z' };
const marta = traveller();
const EXPIRED = 'This choice has expired. Sign in again.';

let calls: Call[];
const made = (route: string) => calls.filter(call => call.route === route);

/** Sends the sign-in form with the password; the answer is that the account waits. */
async function sendForm(answers: Record<string, Answer> = {}) {
  calls = authServer({ 'POST /login': [200, WAITING], ...answers });
  renderTab(<UserMenu />, '/');
  fireEvent.click(await screen.findByRole('button', { name: 'Sign In' }));
  fireEvent.change(await screen.findByLabelText(/email/i), { target: { value: marta.email } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'warsaw-1998' } });
  const login = holdAnswer('/login');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sign In' }));
  await waitFor(() => expect(login.made()).toBe(true));
  return login;
}
async function signIn(answers: Record<string, Answer> = {}) {
  (await sendForm(answers)).release();
  return screen.findByRole('dialog', { name: 'Keep your account?' });
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

describe('a sign-in to an account that waits to be erased', () => {
  it('says so, with the day, and signs nobody in', async () => {
    const dialog = await signIn();
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining('This account is set to be deleted, and nobody else can see it.'));
    expect(dialog).toHaveAccessibleDescription(expect.stringContaining(`erased for good after ${formatDayMonth(WAITING.erasedAfter)}`));
    expect(getAccessToken()).toBeNull();
    expect(screen.getByText('Keep your account?').closest('h2')).toHaveFocus();
  });

  it('keeps the token out of the page, the address and storage', async () => {
    await signIn();
    // The router's whole address and its state are in the page, as `renderTab` writes them.
    expect(screen.getByLabelText('address')).toHaveTextContent('/ null');
    const everywhere = [document.documentElement.outerHTML, window.location.href, JSON.stringify({ ...localStorage, ...sessionStorage })];
    expect(everywhere.join()).not.toContain(WAITING.deletionToken);
  });

  it('keeps the account and signs in to it', async () => {
    await signIn({ 'POST /cancel-deletion': [200, sessionOf(marta, 'kept')] });
    press('Keep my account');
    expect(await screen.findByRole('button', { name: 'Account menu' })).toBeInTheDocument();
    expect(made('POST /cancel-deletion').map(call => call.body)).toEqual([{ deletionToken: WAITING.deletionToken }]);
    expect(getAccessToken()).toBe(tokenOf(marta.id, 'kept'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('erases only after a second question, which can be taken back', async () => {
    await signIn({ 'POST /erase-account': [200, { erased: true }] });
    press('Erase it now');
    const second = screen.getByRole('dialog', { name: 'Erase your account now?' });
    expect(second).toHaveAccessibleDescription(/Nothing brings them back\.$/);
    expect(made('POST /erase-account')).toEqual([]);
    press('Back');
    expect(screen.getByRole('dialog', { name: 'Keep your account?' })).toBeInTheDocument();

    press('Erase it now');
    press('Erase my account');
    expect(await screen.findByRole('dialog', { name: 'Your account is erased' })).toBeInTheDocument();
    expect(made('POST /erase-account').map(call => call.body)).toEqual([{ deletionToken: WAITING.deletionToken }]);
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/are gone with it\./);
    press('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
  });

  it('changes nothing when it is closed, and the next sign-in is asked anew', async () => {
    await signIn();
    press('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(calls.filter(call => /deletion|erase/.test(call.route))).toEqual([]);
    press('Sign In');
    expect(screen.getByRole('dialog', { name: 'Sign In' })).toBeInTheDocument();
    expect(screen.getByLabelText(/^password/i)).toHaveValue('');
  });

  it('is not what a form closed before its answer came opens on next', async () => {
    const login = await sendForm();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(async () => login.release());
    press('Sign In');
    const dialog = screen.getByRole('dialog', { name: 'Sign In' });
    expect(within(dialog).getByLabelText(/email/i)).toBeEnabled();
    expect(getAccessToken()).toBeNull();
  });

  it('keeps a form that is opened again waiting for the first answer, so that two never race', async () => {
    const login = await sendForm();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    press('Sign In');
    const email = within(screen.getByRole('dialog', { name: 'Sign In' })).getByLabelText(/email/i);
    expect(email).toBeDisabled();
    await act(async () => login.release());
    expect(email).toBeEnabled();
  });

  it.each<[string, Answer]>([
    [EXPIRED, [401, { error: EXPIRED }]],
    ['Your account is kept. Sign in again to go on.', [500, { error: 'Your account is kept. Sign in again to go on.' }]],
  ])('sends the person back to sign in once the token answers no more: %s', async (words, answer) => {
    await signIn({ 'POST /cancel-deletion': answer });
    press('Keep my account');
    const signInDialog = await screen.findByRole('dialog', { name: 'Sign In' });
    expect(within(signInDialog).getByRole('alert')).toHaveTextContent(words);
    expect(screen.getByLabelText(/^password/i)).toHaveValue('');
  });

  it.each<[string, Answer, string]>([
    ['no answer came', 'unreachable', 'The server could not be reached. Check your connection and try again.'],
    ['a gateway answered for the server', [502, {}], 'The server could not be reached. Check your connection and try again.'],
    ['the limit is spent', [429, { error: 'Too many requests, please try again later' }], 'Too many attempts. Try again in a minute.'],
  ])('leaves the choice open where %s', async (_, answer, words) => {
    await signIn({ 'POST /cancel-deletion': answer });
    press('Keep my account');
    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(screen.getByRole('button', { name: 'Keep my account' })).toBeEnabled();
  });
});
