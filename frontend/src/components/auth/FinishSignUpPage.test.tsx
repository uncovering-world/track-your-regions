/**
 * Where a sign-up letter's link leads (#3408, ADR-0310): opening it makes
 * nothing, the person's own name and password make the account, and a link that
 * makes none leaves a way in.
 */

import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, Route, Routes } from 'react-router';
import { getAccessToken, setAccessToken } from '../../api/fetchUtils';
import { authServer, holdAnswer, renderTab, sessionOf, tokenOf, traveller, type Answer, type Call } from '../../test/authServer';
import { FinishSignUpPage } from './FinishSignUpPage';

const TOKEN = 'f'.repeat(64);
const LETTER = `/verify-email#token=${TOKEN}`;
const marta = traveller();
const ana = traveller({ id: 7, email: 'ana.silva@example.org', displayName: 'Ana Silva' });
const GOOD: Answer = [200, { email: marta.email }];
const DEAD: Answer = [400, { error: 'This link has expired or was already used. Ask for a new one.', code: 'SIGN_UP_LINK_DEAD' }];
const MADE: Answer = [200, sessionOf(marta, 'new')];

const pages = (
  <StrictMode>
    <Link to="/privacy">Privacy</Link>
    <Link to={`/verify-email#token=${'e'.repeat(64)}`}>Another letter</Link>
    <Routes>
      <Route path="/verify-email" element={<FinishSignUpPage />} />
      <Route path="*" element={null} />
    </Routes>
  </StrictMode>
);

let calls: Call[];
/** Opens the letter's link; the answers are read as each call is made, so a spec may change one. */
function open(answers: Record<string, Answer>, at = LETTER) {
  calls = authServer(answers);
  renderTab(pages, at);
}
const made = (route: string) => calls.filter(call => call.route === route);
const address = () => screen.getByRole('status', { name: 'address' }).textContent;
/** Presses the button as a person does, the focus on it. */
const press = (name: string) => { const button = screen.getByRole('button', { name }); button.focus(); fireEvent.click(button); };
const button = (name: string) => screen.findByRole('button', { name });

async function fill({ name = 'Marta', password = 'warsaw-1998', confirm }: { name?: string; password?: string; confirm?: string } = {}) {
  fireEvent.change(await screen.findByLabelText(/display name/i), { target: { value: name } });
  fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: password } });
  fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: confirm ?? password } });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled());
}

afterEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

describe('a link that works', () => {
  it('asks for a name and a password, shows whose account it will be, and makes nothing by being opened', async () => {
    open({ 'POST /sign-up-link': GOOD });
    expect(await screen.findByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByLabelText(/display name/i)).toHaveFocus();
    const email = screen.getByLabelText('Email');
    expect(email).toHaveValue(marta.email);
    expect(email).toHaveAttribute('readonly');
    // What a password manager stores the password under (ASVS V6.2.7).
    expect(email).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText(/^password/i)).toHaveAttribute('autocomplete', 'new-password');
    expect(made('POST /finish-sign-up')).toEqual([]);
  });

  it.each([
    ['its letter', LETTER],
    ['a letter sent before the token stood after the #', `/verify-email?token=${TOKEN}`],
  ])('takes the token of %s out of the address, and works on by it', async (_which, at) => {
    open({ 'POST /sign-up-link': GOOD, 'POST /finish-sign-up': MADE }, at);
    expect(await screen.findByLabelText('Email')).toHaveValue(marta.email);
    expect(address()).toBe('/verify-email null');
    await fill();
    press('Create account');
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(made('POST /finish-sign-up')[0]!.body).toMatchObject({ token: TOKEN });
  });

  it('takes another letter’s link opened over it', async () => {
    const answers: Record<string, Answer> = { 'POST /sign-up-link': DEAD };
    open(answers);
    await screen.findByRole('heading', { name: 'This link no longer works' });
    answers['POST /sign-up-link'] = GOOD;
    fireEvent.click(screen.getByRole('link', { name: 'Another letter' }));
    expect(await screen.findByLabelText('Email')).toHaveValue(marta.email);
    expect(made('POST /sign-up-link').at(-1)!.body).toEqual({ token: 'e'.repeat(64) });
    expect(address()).toBe('/verify-email null');
  });

  it('says that making the account signs a person out of the one they are in', async () => {
    open({ 'POST /sign-up-link': GOOD, 'POST /refresh': [200, sessionOf(ana)] });
    expect(await screen.findByText(`You are signed in as ${ana.email}. Creating this account signs you out of that one.`)).toBeInTheDocument();
  });

  it('makes the account, signs the person in and takes them home', async () => {
    open({ 'POST /sign-up-link': GOOD, 'POST /finish-sign-up': MADE });
    await fill();
    press('Create account');
    await waitFor(() => expect(address()).toBe('/ null'));
    expect(getAccessToken()).toBe(tokenOf(41, 'new'));
    expect(made('POST /finish-sign-up').map(call => call.body)).toEqual([{ token: TOKEN, displayName: 'Marta', password: 'warsaw-1998' }]);
  });

  it('leaves a person who went to another page meanwhile where they are, signed in', async () => {
    open({ 'POST /sign-up-link': GOOD, 'POST /finish-sign-up': MADE });
    const finish = holdAnswer('/finish-sign-up');
    await fill();
    press('Create account');
    await waitFor(() => expect(finish.made()).toBe(true));
    fireEvent.click(screen.getByRole('link', { name: 'Privacy' }));
    await act(async () => { finish.release(); });
    await waitFor(() => expect(getAccessToken()).toBe(tokenOf(41, 'new')));
    expect(address()).toBe('/privacy null');
  });

  it('waits for the browser’s older session to be renewed, so its token does not replace the new one', async () => {
    calls = authServer({ 'POST /sign-up-link': GOOD, 'POST /refresh': [200, sessionOf(traveller({ id: 7 }), 'older')] });
    const refresh = holdAnswer('/refresh');
    renderTab(pages, LETTER);
    fireEvent.change(await screen.findByLabelText(/display name/i), { target: { value: 'Marta' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'warsaw-1998' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: 'warsaw-1998' } });
    expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
    await act(async () => { refresh.release(); });
    expect(await button('Create account')).toBeEnabled();
  });

  it.each([
    ['do not match', { confirm: 'warsaw-1999' }, 'The two passwords do not match'],
    ['are too short', { password: 'short7!' }, 'Password must be at least 8 characters'],
    ['are too long', { password: 'x'.repeat(129) }, 'Password must be at most 128 characters'],
  ])('sends nothing where the passwords %s', async (_why, typed, words) => {
    open({ 'POST /sign-up-link': GOOD });
    await fill(typed);
    press('Create account');
    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(made('POST /finish-sign-up')).toEqual([]);
  });

  it('says that the password was in a breach, by its count, and takes another', async () => {
    const answers: Record<string, Answer> = {
      'POST /sign-up-link': GOOD,
      'POST /finish-sign-up': [400, { error: 'This password has appeared in 41,203 data breaches. Please choose a different password.' }],
    };
    open(answers);
    await fill();
    press('Create account');
    expect(await screen.findByRole('alert')).toHaveTextContent('41,203 data breaches');
    expect(screen.getByLabelText(/display name/i)).toHaveValue('Marta');
    answers['POST /finish-sign-up'] = MADE;
    await fill({ password: 'another one 1998' });
    press('Create account');
    await waitFor(() => expect(address()).toBe('/ null'));
  });

  it('says that the server could not be reached, and keeps what was typed', async () => {
    open({ 'POST /sign-up-link': GOOD, 'POST /finish-sign-up': 'unreachable' });
    await fill();
    press('Create account');
    expect(await screen.findByRole('alert')).toHaveTextContent('The server could not be reached.');
    expect(screen.getByLabelText(/^password/i)).toHaveValue('warsaw-1998');
  });

  it('sends a person whose address has an account by now to sign in to it', async () => {
    open({
      'POST /sign-up-link': GOOD, 'POST /login': MADE,
      'POST /finish-sign-up': [409, { error: 'There is already an account with this address. Sign in to it.' }],
    });
    await fill();
    press('Create account');
    // The pressed button is gone: the heading takes the focus, read with the words under it.
    const heading = await screen.findByRole('heading', { name: 'You already have an account' });
    expect(heading).toHaveFocus();
    expect(heading).toHaveAccessibleDescription(/^It was made with this address/);
    expect(screen.queryByRole('button', { name: 'Get a new link' })).toBeNull();
    press('Sign in');
    expect(await screen.findByRole('dialog', { name: 'Sign In' })).toBeInTheDocument();
  });

  it('has a person signed in to another account sign out of it first', async () => {
    open({
      'POST /sign-up-link': GOOD, 'POST /refresh': [200, sessionOf(ana)], 'POST /logout': [200, { message: 'Logged out' }],
      'POST /finish-sign-up': [409, { error: 'There is already an account with this address. Sign in to it.' }],
    });
    await fill();
    press('Create account');
    expect(await screen.findByText(`You are signed in as ${ana.email}. To use the account of ${marta.email}, sign out first.`)).toBeInTheDocument();
    press('Sign out');
    expect(await button('Sign in')).toBeEnabled();
    expect(getAccessToken()).toBeNull();
    expect(screen.getByRole('heading', { name: 'You already have an account' })).toHaveFocus();
  });
});

describe('a link that no longer works', () => {
  it.each([
    ['says that it no longer works', { 'POST /sign-up-link': DEAD }, LETTER, 'This link no longer works'],
    ['asks for the letter’s link where the page was loaded again without it', {}, '/verify-email', 'Open the link in your letter'],
  ])('%s, and asks for no password', async (_how, answers: Record<string, Answer>, at, title) => {
    open(answers, at);
    expect(await screen.findByRole('heading', { name: title })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Get a new link' })).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it('says so where it was used while the form was filled in', async () => {
    open({ 'POST /sign-up-link': GOOD, 'POST /finish-sign-up': DEAD });
    await fill();
    press('Create account');
    expect(await screen.findByRole('heading', { name: 'This link no longer works' })).toHaveFocus();
    expect(getAccessToken()).toBeNull();
  });

  it('gets another by the sign-up dialog', async () => {
    open({ 'POST /sign-up-link': DEAD, 'POST /register': [200, { message: 'Check your email' }] });
    fireEvent.click(await waitFor(() => { const get = screen.getByRole('button', { name: 'Get a new link' }); expect(get).toBeEnabled(); return get; }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign up' });
    fireEvent.change(within(dialog).getByLabelText(/email/i), { target: { value: marta.email } });
    press('Send the link');
    await screen.findByRole('dialog', { name: 'Check your email' });
    expect(made('POST /register').map(call => call.body)).toEqual([{ email: marta.email }]);
  });

  it('takes a person who signs in from there home', async () => {
    open({ 'POST /sign-up-link': DEAD, 'POST /login': MADE });
    fireEvent.click(await waitFor(() => { const go = screen.getByRole('button', { name: 'Sign in' }); expect(go).toBeEnabled(); return go; }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign In' });
    fireEvent.change(within(dialog).getByLabelText(/email/i), { target: { value: marta.email } });
    fireEvent.change(within(dialog).getByLabelText(/^password/i), { target: { value: 'warsaw-1998' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign In' }));
    await waitFor(() => expect(address()).toBe('/ null'));
  });

  it('tells a person who is signed in already that nothing is left to do', async () => {
    open({ 'POST /sign-up-link': DEAD, 'POST /refresh': [200, sessionOf(marta)] });
    await screen.findByRole('link', { name: 'Go to the map' });
    // A redirect would come with the effects of that render.
    await act(async () => { await new Promise(resolve => { setTimeout(resolve, 20); }); });
    expect(screen.getByRole('link', { name: 'Go to the map' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button', { name: 'Get a new link' })).toBeNull();
    expect(screen.getByText(`You are signed in as ${marta.email}, so there is nothing to do here.`)).toBeInTheDocument();
    expect(address()).toBe('/verify-email null');
  });
});

it.each([
  ['the limit is spent', [429, { error: 'Too many requests, please try again later' }], 'Too many requests, please try again later'],
  ['no answer came', 'unreachable', 'The server could not be reached. Check your connection and try again.'],
] as const)('does not call a link dead where %s, and asks again', async (_why, answer, words) => {
  const answers: Record<string, Answer> = { 'POST /sign-up-link': answer };
  open(answers);
  expect(await screen.findByRole('alert')).toHaveTextContent(words);
  answers['POST /sign-up-link'] = GOOD;
  press('Try again');
  expect(await screen.findByLabelText(/display name/i)).toBeInTheDocument();
});
