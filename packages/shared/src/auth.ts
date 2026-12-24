/**
 * Who a user can be, and how they signed in — the two Postgres enums
 * `user_role` and `auth_provider`, as both sides read them.
 *
 * The backend's generated row types carry the same unions from the schema
 * (`UserRole`, `AuthProvider` in `backend/src/db/schema.generated.ts`,
 * ADR-0064); `backend/src/db/curationLogActions.test.ts` asks TypeScript
 * whether these and those are the same, so a value added to the schema alone
 * fails the typecheck. The frontend reads its `User` type off these. Neither
 * list authorises anything: what a role may do is decided on the server, per
 * route (`requireCurator`, `requireAdmin`).
 */

export const USER_ROLES = ['user', 'curator', 'admin'] as const;

export type UserRole = (typeof USER_ROLES)[number];

export const AUTH_PROVIDERS = ['local', 'google', 'apple'] as const;

export type AuthProvider = (typeof AUTH_PROVIDERS)[number];

/**
 * How many days an account waits between its owner asking for it to be deleted
 * and its erasure (#1176, ADR-0282): the person is told the date before they
 * ask, and the server erases by it.
 */
export const ACCOUNT_DELETION_DAYS = 14;

/**
 * How many hours the link of a sign-up letter works (#3408, ADR-0310): the
 * letter and the sign-up dialog say it, and the server refuses it after.
 */
export const SIGN_UP_LINK_HOURS = 24;

/**
 * How many hours the link of a letter to a person who forgot the password works
 * (#640). Shorter than a sign-up's, since it opens an account that holds something.
 */
export const PASSWORD_RESET_LINK_HOURS = 1;

/** How long a letter's link works, in the words the letter and the dialog share. */
export const inHours = (hours: number): string => (hours === 1 ? '1 hour' : `${hours} hours`);
