/**
 * A forgotten password (#640), from the sign-in form: the dialog asks for the
 * address alone and says where the letter went, whether or not the address has
 * an account. What it shares with signing up is `RegisterDialog.test.tsx`.
 */

import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { authServer, renderTab, type Answer } from '../../test/authServer';
import { UserMenu } from './UserMenu';

const EMAIL = 'marta.kowalska@example.org';
const SENT: Answer = [200, { message: 'Check your email' }];

/** The dialog as a person reaches it: by *Forgot password?* of the sign-in form, with `typed` in its address. */
async function openForgot(typed: string, answers: Record<string, Answer> = {}) {
  const calls = authServer({ 'POST /forgot-password': SENT, ...answers });
  renderTab(<UserMenu />, '/');
  fireEvent.click(await screen.findByRole('button', { name: 'Sign In' }));
  const signIn = await screen.findByRole('dialog', { name: 'Sign In' });
  fireEvent.change(within(signIn).getByLabelText(/email/i), { target: { value: typed } });
  press('Forgot password?');
  const dialog = await screen.findByRole('dialog', { name: 'Forgot your password?' });
  return { calls, dialog, email: within(dialog).getByLabelText(/email/i) };
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => vi.unstubAllGlobals());

it('carries the address over, asks for nothing else, and says where the letter went and how long its link works', async () => {
  const { calls, dialog, email } = await openForgot(EMAIL);
  expect(dialog.querySelectorAll('input')).toHaveLength(1);
  expect(email).toHaveValue(EMAIL);
  press('Send the link');
  expect(await screen.findByRole('dialog', { name: 'Check your email' }))
    .toHaveTextContent(`We sent a letter to ${EMAIL}. Open its link to choose a new password. The link works for 1 hour.`);
  press('Send again');
  expect(await screen.findByRole('alert')).toHaveTextContent('We sent another letter.');
  expect(calls.filter(call => call.route === 'POST /forgot-password').map(call => call.body)).toEqual([{ email: EMAIL }, { email: EMAIL }]);
});

it('lets the carried address be cleared and another typed', async () => {
  const { calls, email } = await openForgot('marta@');
  fireEvent.change(email, { target: { value: '' } });
  expect(email).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Send the link' })).toBeDisabled();
  fireEvent.change(email, { target: { value: EMAIL } });
  press('Send the link');
  await screen.findByRole('dialog', { name: 'Check your email' });
  expect(calls.at(-1)!.body).toEqual({ email: EMAIL });
});

it.each<[string, Answer, string]>([
  ['the limit is spent', [429, { error: 'Too many letters asked for. Try again in an hour.' }], 'Too many letters asked for. Try again in an hour.'],
  ['the server cannot be reached', 'unreachable', 'The server could not be reached. Check your connection and try again.'],
])('says so where %s, and does not say that a letter went', async (_why, answer, words) => {
  const { dialog, email } = await openForgot(EMAIL, { 'POST /forgot-password': answer });
  press('Send the link');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(words);
  expect(email).toHaveValue(EMAIL);
  expect(screen.queryByRole('dialog', { name: 'Check your email' })).toBeNull();
});

it('goes back to the sign-in form', async () => {
  await openForgot(EMAIL);
  press('Back to sign in');
  expect(await screen.findByRole('dialog', { name: 'Sign In' })).toBeInTheDocument();
});
