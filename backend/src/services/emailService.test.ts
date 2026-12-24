/**
 * The letters: what each says and where its link leads. A server with no mail
 * service prints them, which is what this reads.
 */

import { beforeEach, expect, it, vi } from 'vitest';

let printed: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv('SMTP_HOST', '');
  vi.stubEnv('FRONTEND_URL', 'https://regions.example');
  printed = vi.spyOn(console, 'log').mockImplementation(() => {});
});
const letter = () => String(printed.mock.calls.at(-1)?.[0]);

it('names the day an account is erased in words with its time zone, how to keep the account, and no token', async () => {
  const { sendDeletionEmail } = await import('./emailService.js');
  await sendDeletionEmail('traveller@example.org', new Date('2027-01-05T23:30:00.000Z'));
  expect(letter()).toContain('On 5 January 2027 (UTC) we erase the account');
  expect(letter()).toContain('sign in before that day and cancel the deletion');
  expect(letter().match(/https?:\/\/\S+/g)).toEqual(['https://regions.example']);
  expect(letter()).not.toContain('traveller@example.org');
});

it('gives a sign-up its link and how long it works, and says what to do with a letter nobody asked for', async () => {
  const { sendSignUpEmail } = await import('./emailService.js');
  await sendSignUpEmail('traveller@example.org', 'f00d');
  expect(letter().match(/https?:\/\/\S+/g)).toEqual(['https://regions.example/verify-email#token=f00d']);
  expect(letter()).toContain('The link works for 24 hours.');
  expect(letter()).toContain('If it was not you, do nothing.');
});

it('tells an address with an account how to sign in, with no link that acts', async () => {
  const { sendAccountExistsEmail } = await import('./emailService.js');
  await sendAccountExistsEmail('traveller@example.org');
  expect(letter()).toContain('sign in the way you did before: with your password, or with Google or Apple');
  expect(letter().match(/https?:\/\/\S+/g)).toEqual(['https://regions.example']);
});

it('gives a person who forgot the password a link and how long it works, and says what to do with a letter nobody asked for', async () => {
  const { sendPasswordResetEmail } = await import('./emailService.js');
  await sendPasswordResetEmail('traveller@example.org', 'f00d');
  expect(letter().match(/https?:\/\/\S+/g)).toEqual(['https://regions.example/reset-password#token=f00d']);
  expect(letter()).toContain('The link works for 1 hour.');
  expect(letter()).toContain('If it was not you, do nothing. Your password stays as it is');
});

it.each([['google', 'Google'], ['apple', 'Apple'], [null, 'Google or Apple']] as const)(
  'tells the owner of an account with no password that %s signs them in, with no link that acts', async (provider, name) => {
    const { sendNoPasswordEmail } = await import('./emailService.js');
    await sendNoPasswordEmail('traveller@example.org', provider);
    expect(letter()).toContain(`The account has no password: you sign in to it with ${name}.`);
    expect(letter().match(/https?:\/\/\S+/g)).toEqual(['https://regions.example']);
  });

it('tells an address with no account so, with no link that acts', async () => {
  const { sendNoAccountEmail } = await import('./emailService.js');
  await sendNoAccountEmail('traveller@example.org');
  expect(letter()).toContain('you may have signed up with another address');
  expect(letter().match(/https?:\/\/\S+/g)).toEqual(['https://regions.example']);
});
