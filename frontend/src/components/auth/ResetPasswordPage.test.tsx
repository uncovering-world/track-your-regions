/**
 * Where the link of a letter about a forgotten password leads (#640): the
 * person chooses another password and signs in with it, and the browser does not
 * go on as signed in to an account whose sessions have ended. What the page
 * shares with finishing a sign-up is `FinishSignUpPage.test.tsx`.
 */

import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { getAccessToken, refreshSession, setAccessToken } from '../../api/fetchUtils';
import { authServer, holdAnswer, renderTab, sessionOf, tokenOf, traveller, type Answer, type Call } from '../../test/authServer';
import { ResetPasswordPage } from './ResetPasswordPage';

const TOKEN = 'f'.repeat(64);
const marta = traveller();
const ana = traveller({ id: 7, email: 'ana.silva@example.org', displayName: 'Ana Silva' });
const GOOD: Answer = [200, { email: marta.email }];
const DEAD: Answer = [400, { error: 'This link has expired or was already used. Ask for a new one.', code: 'PASSWORD_RESET_LINK_DEAD' }];
const CHANGED: Answer = [200, { message: 'Your password is changed. Sign in with the new one.' }];
const UNREACHABLE: Answer = 'unreachable';
const CHOSEN = 'gdansk-1998';
const LOGGED_OUT: Answer = [200, { success: true }];

let calls: Call[];
/** Opens the letter's link; the answers are read as each call is made, so a spec may change one. */
function open(answers: Record<string, Answer>, at = `/reset-password#token=${TOKEN}`) {
  calls = authServer({ 'POST /password-reset-link': GOOD, 'POST /reset-password': CHANGED, 'POST /logout': LOGGED_OUT, ...answers });
  renderTab(
    <StrictMode>
      <Routes>
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={null} />
      </Routes>
    </StrictMode>, at,
  );
}
const made = (route: string) => calls.filter(call => call.route === route);
const address = () => screen.getByRole('status', { name: 'address' }).textContent;
const heading = (name: string) => screen.findByRole('heading', { name });
/** Presses the button as a person does, the focus on it. */
async function press(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  button.focus();
  fireEvent.click(button);
}
async function choose(password = CHOSEN, confirm = password) {
  fireEvent.change(await screen.findByLabelText(/^new password/i), { target: { value: password } });
  fireEvent.change(screen.getByLabelText(/confirm new password/i), { target: { value: confirm } });
  await press('Change password');
}

/** Signs in by the page's own dialog; the server's answer says to which account. */
async function signInHere() {
  await press('Sign in');
  const dialog = await screen.findByRole('dialog', { name: 'Sign In' });
  fireEvent.change(within(dialog).getByLabelText(/email/i), { target: { value: marta.email } });
  fireEvent.change(within(dialog).getByLabelText(/^password/i), { target: { value: CHOSEN } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sign In' }));
}

afterEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

describe('a link that works', () => {
  it('shows whose password it changes, takes its token out of the address, and changes nothing by being opened', async () => {
    open({});
    expect(await heading('Choose a new password')).toBeInTheDocument();
    const email = screen.getByLabelText('Email');
    expect(email).toHaveValue(marta.email);
    expect(email).toHaveAttribute('readonly');
    // What a password manager stores the new password under (ASVS V6.2.7).
    expect(email).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText(/^new password/i)).toHaveAttribute('autocomplete', 'new-password');
    expect(address()).toBe('/reset-password null');
    expect(made('POST /password-reset-link')[0]!.body).toEqual({ token: TOKEN });
    expect(made('POST /reset-password')).toEqual([]);
  });

  it('changes the password, says that every device is signed out, and has the person sign in with the new one', async () => {
    open({ 'POST /login': [200, sessionOf(marta, 'new')] });
    await choose();
    // The pressed button is gone: the heading takes the focus, read with the words under it.
    expect(await heading('Your password is changed')).toHaveFocus();
    expect(await heading('Your password is changed')).toHaveAccessibleDescription('You are signed out on every device. Sign in with your new password.');
    expect(screen.queryByRole('button', { name: 'Get a new link' })).toBeNull();
    expect(made('POST /reset-password').map(call => call.body)).toEqual([{ token: TOKEN, password: CHOSEN }]);
    expect(getAccessToken()).toBeNull();

    await signInHere();
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(getAccessToken()).toBe(tokenOf(41, 'new'));
  });

  it.each([
    ['do not match', CHOSEN, 'gdansk-1999', 'The two passwords do not match'],
    ['are too short', 'short7!', 'short7!', 'Password must be at least 8 characters'],
  ])('sends nothing where the passwords %s', async (_why, password, confirm, words) => {
    open({});
    await choose(password, confirm);
    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(made('POST /reset-password')).toEqual([]);
  });

  it('says that the password was in a breach, by its count, and takes another', async () => {
    const answers: Record<string, Answer> = {
      'POST /reset-password': [400, { error: 'This password has appeared in 41,203 data breaches. Please choose a different password.' }],
    };
    open(answers);
    await choose();
    expect(await screen.findByRole('alert')).toHaveTextContent('41,203 data breaches');
    vi.unstubAllGlobals();
    authServer({ 'POST /reset-password': CHANGED });
    await choose('another one 1998');
    expect(await heading('Your password is changed')).toBeInTheDocument();
  });

  it('says that the server could not be reached, and keeps what was typed', async () => {
    open({ 'POST /reset-password': UNREACHABLE });
    await choose();
    expect(await screen.findByRole('alert')).toHaveTextContent('The server could not be reached.');
    expect(screen.getByLabelText(/^new password/i)).toHaveValue(CHOSEN);
  });
});

describe('a browser that is signed in', () => {
  it('to the same account is signed out with every other, and says so before', async () => {
    open({ 'POST /refresh': [200, sessionOf(marta)] });
    expect(await screen.findByText(`You are signed in as ${marta.email}. Changing the password signs you out here too.`)).toBeInTheDocument();
    await choose();
    expect(await screen.findByText('You are signed out on every device. Sign in with your new password.')).toBeInTheDocument();
    expect(getAccessToken()).toBeNull();
    // The cookie is every tab's: a sign-out would end the session of whoever another tab signed in.
    expect(made('POST /logout')).toEqual([]);
    expect(address()).toBe('/reset-password null');
  });

  it('to another account stays signed in, with both named before and after', async () => {
    open({ 'POST /refresh': [200, sessionOf(ana)] });
    expect(await screen.findByText(`You are signed in as ${ana.email}. You stay signed in, and the new password is for ${marta.email}.`)).toBeInTheDocument();
    await choose();
    expect(await heading('The password is changed')).toHaveFocus();
    expect(screen.getByText(`${marta.email} is signed out on every device. You are still signed in here as ${ana.email}.`)).toBeInTheDocument();
    expect(getAccessToken()).toBe(tokenOf(7));
    expect(made('POST /logout')).toEqual([]);

    await press('Sign out');
    expect(await heading('Your password is changed')).toHaveFocus();
  });

  it.each([
    ['this account', marta], ['the account they were in', ana], ['a third', traveller({ id: 9, email: 'jan.nowak@example.org' })],
  ])('to another account, signed out of it and then in to %s, goes home as after any sign-in here', async (_which, account) => {
    open({ 'POST /refresh': [200, sessionOf(ana)], 'POST /login': [200, sessionOf(account, 'new')] });
    await screen.findByText(/You stay signed in/);
    await choose();
    await press('Sign out');
    await signInHere();
    await waitFor(() => expect(address()).toBe('/ null'));
  });

  it('to nobody, and then to a different account by the page’s own dialog, goes home too', async () => {
    open({ 'POST /login': [200, sessionOf(ana, 'new')] });
    await choose();
    await signInHere();
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(screen.queryByText(/still signed in/)).toBeNull();
  });

  it('keeps the session another tab signed in to while the change was being sent', async () => {
    const answers: Record<string, Answer> = {
      'POST /password-reset-link': GOOD, 'POST /reset-password': CHANGED, 'POST /refresh': [200, sessionOf(marta)],
    };
    authServer(answers);
    const sending = holdAnswer('/reset-password');
    renderTab(<ResetPasswordPage />, `/reset-password#token=${TOKEN}`);
    await screen.findByText(/signs you out here too/);
    await choose();
    await waitFor(() => expect(sending.made()).toBe(true));
    answers['POST /refresh'] = [200, sessionOf(ana)];
    await act(async () => { await refreshSession(); });
    await act(async () => { sending.release(); });
    expect(await screen.findByText(`You are signed in as ${ana.email}, so there is nothing to do here.`)).toBeInTheDocument();
    expect(getAccessToken()).toBe(tokenOf(7));
  });

  it('is not asked for the change until the page knows whose session it holds', async () => {
    calls = authServer({ 'POST /password-reset-link': GOOD, 'POST /refresh': [200, sessionOf(marta)] });
    const refresh = holdAnswer('/refresh');
    renderTab(<ResetPasswordPage />, `/reset-password#token=${TOKEN}`);
    fireEvent.change(await screen.findByLabelText(/^new password/i), { target: { value: CHOSEN } });
    fireEvent.change(screen.getByLabelText(/confirm new password/i), { target: { value: CHOSEN } });
    expect(screen.getByRole('button', { name: 'Change password' })).toBeDisabled();
    await act(async () => { refresh.release(); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Change password' })).toBeEnabled());
  });
});

describe('a link that no longer works', () => {
  it.each([
    ['says that it no longer works', { 'POST /password-reset-link': DEAD }, undefined, 'This link no longer works'],
    ['asks for the letter’s link where the page was loaded again without it', {}, '/reset-password', 'Open the link in your letter'],
  ])('%s, and gets another by the dialog', async (_how, answers: Record<string, Answer>, at, title) => {
    open({ 'POST /forgot-password': [200, { message: 'Check your email' }], ...answers }, at);
    expect(await heading(title)).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
    await press('Get a new link');
    const dialog = await screen.findByRole('dialog', { name: 'Forgot your password?' });
    fireEvent.change(within(dialog).getByLabelText(/email/i), { target: { value: marta.email } });
    await press('Send the link');
    await screen.findByRole('dialog', { name: 'Check your email' });
    expect(made('POST /forgot-password').map(call => call.body)).toEqual([{ email: marta.email }]);
  });

  it('says so where it was used while the form was filled in, and leaves the browser signed in', async () => {
    open({ 'POST /reset-password': DEAD, 'POST /refresh': [200, sessionOf(marta)] });
    await choose();
    expect(await heading('This link no longer works')).toBeInTheDocument();
    expect(getAccessToken()).toBe(tokenOf(41));
    expect(made('POST /logout')).toEqual([]);
  });

  it('offers a signed-in person another link too, and does not take them away as the dialog opens', async () => {
    open({ 'POST /password-reset-link': DEAD, 'POST /refresh': [200, sessionOf(marta)] });
    expect(await screen.findByText(`You are signed in as ${marta.email}. If you still need a new password, get a new link.`)).toBeInTheDocument();
    await press('Get a new link');
    const dialog = await screen.findByRole('dialog', { name: 'Forgot your password?' });
    expect(within(dialog).queryByRole('button', { name: 'Back to sign in' })).toBeNull();
    expect(screen.getByRole('status', { name: 'address', hidden: true })).toHaveTextContent('/reset-password null');
  });

  it.each(['Cancel', 'Back to sign in'])('forgets the address the sign-in form gave the dialog after *%s*', async (way) => {
    open({ 'POST /password-reset-link': DEAD });
    await press('Sign in');
    fireEvent.change(within(await screen.findByRole('dialog', { name: 'Sign In' })).getByLabelText(/email/i), { target: { value: marta.email } });
    await press('Forgot password?');
    const typed = async () => within(await screen.findByRole('dialog', { name: 'Forgot your password?' })).getByLabelText(/email/i);
    expect(await typed()).toHaveValue(marta.email);
    await press(way);
    if (way !== 'Cancel') { await screen.findByRole('dialog', { name: 'Sign In' }); await press('Cancel'); }
    await press('Get a new link');
    expect(await typed()).toHaveValue('');
  });
});

it('does not call a link dead where it could not be asked about, and asks again', async () => {
  const answers: Record<string, Answer> = { 'POST /password-reset-link': UNREACHABLE };
  open(answers);
  expect(await screen.findByRole('alert')).toHaveTextContent('The server could not be reached. Check your connection and try again.');
  vi.unstubAllGlobals();
  authServer({ 'POST /password-reset-link': GOOD });
  await press('Try again');
  expect(await screen.findByLabelText(/^new password/i)).toBeInTheDocument();
});
