/**
 * What the privacy page's tables say (#1177). Every row is read from the code
 * or the schema: the change that adds, drops or keeps longer a piece of
 * personal data changes its row here (`docs/tech/privacy-page.md` names the
 * source of each).
 */

import { ACCOUNT_DELETION_DAYS } from '@tyr/shared/auth';
import type { Fact } from './FactTable';

export const RECORD_COLUMNS = ['Record', 'What it holds', 'Why', 'How long it is kept'];

const UNTIL_ERASED = 'Until your account is erased';

/** How long the host's log of requests is kept: a setting, unread while it loads or where the read failed. */
function hostLogKept(days: number | null | undefined): string {
  if (days === undefined) return 'Not loaded';
  if (days === null) return 'The operator of this site has not said';
  if (days === 0) return 'Not at all: the host keeps no such log';
  return days === 1 ? '1 day' : `${days} days`;
}

/** What is recorded of anybody who opens the site. */
export const everybodyFacts = (hostLogDays: number | null | undefined): Fact[] => [
  {
    name: 'Request log',
    cells: [
      'Each request to the web host, with the IP address it came from',
      'So that the host can run its server and find faults',
      hostLogKept(hostLogDays),
    ],
  },
  {
    name: 'Request counts',
    cells: [
      'How many requests each IP address sent, in the server\'s memory only',
      'To stop floods of requests and the guessing of passwords',
      'Two hours at most',
    ],
  },
  {
    name: 'Error log',
    cells: [
      'What went wrong, at times with an account\'s number',
      'To find and repair faults',
      'As long as the operator keeps it',
    ],
  },
  {
    name: 'Asking to sign up',
    cells: [
      'The email the sign-up form was given, and a hash of the link sent to it. No name and no password',
      'To make the account once the link shows that the email is yours',
      'Until the account is made, or about a day',
    ],
  },
];

/** What is recorded of a person with an account. */
export const ACCOUNT_FACTS: readonly Fact[] = [
  {
    name: 'Name and email',
    cells: [
      'What you signed up with, or what Google or Apple gave',
      'To sign you in and to write to you about your account',
      UNTIL_ERASED,
    ],
  },
  {
    name: 'Password',
    cells: [
      'A hash of it, from which the password cannot be read. An account with Google or Apple has none',
      'To check the password when you sign in',
      'Until you change it, or your account is erased',
    ],
  },
  {
    name: 'Forgotten password',
    cells: [
      'A hash of the link we sent you to choose a new password, and when we sent it',
      'To know the link when you open it',
      'Until your password changes, or 7 hours at most',
    ],
  },
  {
    name: 'Google or Apple account',
    cells: [
      'The number Google or Apple knows you by, and the address of your Google picture',
      'To know you at the next sign-in, and to show your picture',
      UNTIL_ERASED,
    ],
  },
  {
    name: 'Dates',
    cells: [
      'When your account was made, and when you last used it',
      'The first helps the site ask about past trips. The second is not used yet',
      `${UNTIL_ERASED}. Only the latest use is kept`,
    ],
  },
  {
    name: 'Visits and trips',
    cells: [
      'Places, works and regions you tick, when you ticked them, and your trip dates, notes and ratings',
      'To show you where you have been',
      'Until you remove them, or your account is erased',
    ],
  },
  {
    name: 'New places',
    cells: [
      'Which places marked as new you have been shown, and when',
      'To keep the mark for a week after you first saw it',
      UNTIL_ERASED,
    ],
  },
  {
    name: 'Settings',
    cells: [
      'Your maps app and the languages you read',
      'To open maps and Wikipedia the way you chose',
      'Until you change them, or your account is erased',
    ],
  },
  {
    name: 'Browsers signed in',
    cells: [
      'A record for each browser, with its times. It holds no IP address and no browser name',
      'To keep you signed in',
      'About 7 days after you last used that browser',
    ],
  },
];

export const BROWSER_COLUMNS = ['Item', 'What it holds', 'How long it is kept'];

const UNTIL_CLEARED = 'Until you clear this site\'s data in your browser';

/** What the page writes into the browser's own storage; `docs/security/asvs-checklist.yaml` V14.3.3 lists the keys. */
export const BROWSER_FACTS: readonly Fact[] = [
  { name: 'Theme', cells: ['Light or dark', UNTIL_CLEARED] },
  { name: 'Maps app and languages', cells: ['What you chose while signed out', UNTIL_CLEARED] },
  { name: 'Google email', cells: ['The email of your last sign-in with Google, to offer it first next time', 'Until you sign out'] },
  { name: 'Last world view', cells: ['Which set of regions you looked at last', 'Until you close the tab'] },
  { name: 'Trip dates', cells: ['Places you just ticked and their dates, to offer the same date for the next one', 'Until you close the tab or sign out'] },
  { name: 'Deletion', cells: ['That you are signing in again to delete your account', 'Until you are back, or close the tab'] },
  { name: 'Region editor', cells: ['An admin\'s groups of regions that are not saved yet', UNTIL_CLEARED] },
];

export const SENT_COLUMNS = ['To', 'What is sent', 'When'];

/** What the server itself passes on: what a person's browser never shows them. */
export const SENT_FACTS: readonly Fact[] = [
  {
    name: 'Have I Been Pwned',
    cells: [
      'The first five characters of your password\'s SHA-1 hash, too few to tell the password',
      'When you choose a password, to check that no public breach holds it',
    ],
  },
  {
    name: 'The mail service',
    cells: [
      'Your email and the letter itself',
      'When you sign up, ask for a new password, or ask for your account to be deleted',
    ],
  },
  {
    name: 'Google or Apple',
    cells: [
      'A request for your name and email, and your last Google email',
      'When you sign in with one of them',
    ],
  },
  {
    name: 'OpenStreetMap and Wikimedia',
    cells: [
      'A name or a point on the map, without saying who asks',
      'When a curator looks up a place, an item or a picture',
    ],
  },
  {
    name: 'OpenAI',
    cells: [
      'What a curator types to find a place, and an admin\'s region names and notes, without saying who asks',
      'When a curator or an admin uses an AI helper',
    ],
  },
];

export const THIRD_PARTY_COLUMNS = ['Who', 'What your browser gets there', 'When'];

export const DELETION_TERM = `${ACCOUNT_DELETION_DAYS} days`;
