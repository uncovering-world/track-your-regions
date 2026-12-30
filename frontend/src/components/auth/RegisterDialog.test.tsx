/**
 * Signing up by email (#3408): the dialog asks for the address alone, says
 * where the letter went whatever the address, and sends another on request.
 */

import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { authServer, holdAnswer, renderTab, type Answer } from '../../test/authServer';
import { UserMenu } from './UserMenu';

const EMAIL = 'marta.kowalska@example.org';
const SENT: Answer = [200, { message: 'Check your email' }];

/** The dialog as a person reaches it: from the header, by the sign-in form's *Sign up*. */
async function openSignUp(answers: Record<string, Answer> = {}) {
  const calls = authServer({ 'POST /register': SENT, ...answers });
  renderTab(<UserMenu />, '/');
  fireEvent.click(await screen.findByRole('button', { name: 'Sign In' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Sign up' }));
  const dialog = await screen.findByRole('dialog', { name: 'Sign up' });
  return { calls: () => calls.filter(call => call.route === 'POST /register'), dialog };
}
const typeEmail = (dialog: HTMLElement) => fireEvent.change(within(dialog).getByLabelText(/email/i), { target: { value: EMAIL } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => vi.unstubAllGlobals());

it('asks for the address and nothing else, and sends it alone', async () => {
  const { calls, dialog } = await openSignUp();
  expect(dialog.querySelectorAll('input')).toHaveLength(1);
  typeEmail(dialog);
  press('Send the link');
  const said = await screen.findByRole('dialog', { name: 'Check your email' });
  expect(said).toHaveTextContent(`We sent a letter to ${EMAIL}. Open its link to choose your name and password. The link works for 24 hours.`);
  expect(calls().map(call => call.body)).toEqual([{ email: EMAIL }]);
});

it('links the privacy page in a tab of its own, so what is typed stays', async () => {
  const { dialog } = await openSignUp();
  const link = within(dialog).getByRole('link', { name: 'privacy page' });
  expect(link).toHaveAttribute('href', '/privacy');
  expect(link).toHaveAttribute('target', '_blank');
  expect(link.closest('p')).toHaveTextContent('The privacy page says what this site records about you.');
});

it('sends the letter again, and says when it could not', async () => {
  const answers: Record<string, Answer> = { 'POST /register': SENT };
  const calls = authServer(answers);
  renderTab(<UserMenu />, '/');
  fireEvent.click(await screen.findByRole('button', { name: 'Sign In' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Sign up' }));
  typeEmail(await screen.findByRole('dialog', { name: 'Sign up' }));
  press('Send the link');
  await screen.findByRole('dialog', { name: 'Check your email' });

  press('Send again');
  expect(await screen.findByRole('alert')).toHaveTextContent('We sent another letter.');
  expect(calls.filter(call => call.route === 'POST /register').map(call => call.body)).toEqual([{ email: EMAIL }, { email: EMAIL }]);

  answers['POST /register'] = [429, { error: 'Too many sign-up letters asked for. Try again in an hour.' }];
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send again' })).toBeEnabled());
  press('Send again');
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Try again in an hour.'));
  expect(screen.queryByText('We sent another letter.')).toBeNull();
});

it('keeps the address and says so where the server cannot be reached', async () => {
  const { dialog } = await openSignUp({ 'POST /register': 'unreachable' });
  typeEmail(dialog);
  press('Send the link');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('The server could not be reached. Check your connection and try again.');
  expect(within(dialog).getByLabelText(/email/i)).toHaveValue(EMAIL);
});

it('says what is wrong with an address the browser lets through', async () => {
  const words = 'Check the email address. It should look like name@example.com.';
  const { dialog } = await openSignUp({ 'POST /register': [400, { error: 'Validation error', details: [{ path: ['email'], message: words }] }] });
  typeEmail(dialog);
  press('Send the link');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(new RegExp(`^${words}$`));
});

it('opens on an empty form after it was closed before the answer came', async () => {
  const { dialog } = await openSignUp();
  typeEmail(dialog);
  const register = holdAnswer('/register');
  press('Send the link');
  await waitFor(() => expect(register.made()).toBe(true));
  fireEvent.keyDown(dialog, { key: 'Escape' });
  await act(async () => { register.release(); });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  press('Sign In');
  press('Sign up');
  const again = await screen.findByRole('dialog', { name: 'Sign up' });
  expect(within(again).getByLabelText(/email/i)).toHaveValue('');
});
