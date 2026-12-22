/**
 * The letter an account's owner gets when it is asked to be deleted (#1176):
 * the day it is erased and how to keep it, with no link that acts. A server
 * with no mail service prints it, which is what this reads.
 */

import { expect, it, vi } from 'vitest';

it('names the day in words with its time zone, how to keep the account, and no token', async () => {
  vi.stubEnv('SMTP_HOST', '');
  vi.stubEnv('FRONTEND_URL', 'https://regions.example');
  const printed = vi.spyOn(console, 'log').mockImplementation(() => {});
  const { sendDeletionEmail } = await import('./emailService.js');
  await sendDeletionEmail('traveller@example.org', new Date('2027-01-05T23:30:00.000Z'));
  const letter = String(printed.mock.calls.at(-1)?.[0]);
  expect(letter).toContain('On 5 January 2027 (UTC) we erase the account');
  expect(letter).toContain('sign in before that day and cancel the deletion');
  expect(letter.match(/https?:\/\/\S+/g)).toEqual(['https://regions.example']);
  expect(letter).not.toContain('traveller@example.org');
});
