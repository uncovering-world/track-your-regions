/**
 * What the sign-in and account calls answer (ADR-0066): the success bodies of
 * the endpoints `frontend/src/api/auth.ts` calls, and of the session refresh
 * `frontend/src/api/fetchUtils.ts` makes, declared once. That is a session
 * started, refreshed or exchanged for, a password changed or chosen again, what
 * a sign-up answers on its way to an account, and the signed-in account.
 *
 * These describe the shape of what the body carries and nothing else. A body
 * that starts a session carries the access token and nothing more secret: the
 * refresh token travels only in its httpOnly cookie, and no schema here names
 * it.
 *
 * Each exported schema is the type of the same name in the web's generated client, and
 * the handler sends its body through `respond()`, which holds it to the schema.
 * Imports are held to the list in the header of `curation.ts` beside this file,
 * which also says why.
 */

import { AUTH_PROVIDERS, USER_ROLES } from '@tyr/shared/auth';
import { MAPS_APPS } from '@tyr/shared/preferences';
import { z } from 'zod/v4';
import { CHECK_VALUES } from '../../db/schema.generated.js';

/** A timestamp as the wire carries it: the handler converts the driver's `Date`. */
const timestamp = z.iso.datetime({ offset: true });

export const UserRole = z.enum(USER_ROLES).describe('What an account may do: read, curate, or administer.');
export type UserRole = z.infer<typeof UserRole>;

export const PublicUser = z.strictObject({
  id: z.number().int(),
  uuid: z.string(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  role: UserRole,
  avatarUrl: z.string().nullable(),
  emailVerified: z.boolean(),
  authProvider: z.enum(AUTH_PROVIDERS).nullable().describe('How the account signs in: a password, or an OAuth provider.'),
  createdAt: timestamp.nullable().describe("When the account was made: a new traveller's first ticks are mostly past travels (#2120). Null where no time was recorded, an account then read as not new."),
}).describe('The signed-in account, as the app shows it: never a hash, a provider id or a token.');
export type PublicUser = z.infer<typeof PublicUser>;

const accessToken = z.string()
  .describe('The short-lived access token, held in memory and sent as a Bearer token. The refresh token is not in the body: it is set as an httpOnly cookie.');

export const SessionStarted = z.strictObject({
  accessToken,
  user: PublicUser,
}).describe('A session started by signing in or finishing a sign-up, or renewed from the refresh cookie.');
export type SessionStarted = z.infer<typeof SessionStarted>;

export const CodeExchanged = z.strictObject({
  accessToken,
}).describe('An OAuth sign-in\'s one-time code exchanged for a session. The account is read afterwards.');
export type CodeExchanged = z.infer<typeof CodeExchanged>;

const erasedAfter = timestamp
  .describe('The moment the account and everything recorded about the person is erased after (#1176).');

export const DeletionPending = z.strictObject({
  deletionToken: z.string()
    .describe('Cancels the deletion or erases the account now, once and within ten minutes, and opens nothing else.'),
  erasedAfter,
}).describe('A right sign-in to an account its owner asked to delete: no session, only the choice between keeping the account and erasing it now.');
export type DeletionPending = z.infer<typeof DeletionPending>;

export const SignInAnswer = z.union([SessionStarted, DeletionPending])
  .describe('What a sign-in answers: a session, or that the account waits to be erased.');
export type SignInAnswer = z.infer<typeof SignInAnswer>;

export const CodeExchangeAnswer = z.union([CodeExchanged, DeletionPending])
  .describe('What an OAuth sign-in\'s one-time code is exchanged for: a session, or that the account waits to be erased.');
export type CodeExchangeAnswer = z.infer<typeof CodeExchangeAnswer>;

export const DeletionRequested = z.strictObject({ erasedAfter })
  .describe('An account asked to be deleted: hidden and signed out everywhere from now on, and erased after the moment named unless its owner signs in and cancels.');
export type DeletionRequested = z.infer<typeof DeletionRequested>;

export const AccountErased = z.strictObject({
  erased: z.literal(true),
}).describe('An account erased, with everything recorded about the person.');
export type AccountErased = z.infer<typeof AccountErased>;

export const PasswordChanged = z.strictObject({
  accessToken,
  message: z.string().describe('The sentence to show, which says the other sessions were signed out.'),
}).describe('A password changed: every refresh token revoked, and a new session for this device.');
export type PasswordChanged = z.infer<typeof PasswordChanged>;

export const AuthMessage = z.strictObject({
  message: z.string(),
}).describe('What asking for a letter answers, to sign up or for a forgotten password: the same whether or not the address has an account.');
export type AuthMessage = z.infer<typeof AuthMessage>;

export const SignUpLink = z.strictObject({
  email: z.string().describe('The address the letter was sent to, which the account will have.'),
}).describe('A sign-up letter\'s link that still works. Asking uses nothing up.');
export type SignUpLink = z.infer<typeof SignUpLink>;

export const PasswordResetLink = z.strictObject({
  email: z.string().describe('The address of the account whose password the link changes.'),
}).describe('A link from a letter about a forgotten password that still works. Asking uses nothing up.');
export type PasswordResetLink = z.infer<typeof PasswordResetLink>;

export const PasswordReset = z.strictObject({
  message: z.string().describe('The sentence that says so.'),
}).describe('A forgotten password replaced: every refresh token revoked, every such link of the account ended, and no session started.');
export type PasswordReset = z.infer<typeof PasswordReset>;

export const LoggedOut = z.strictObject({
  success: z.literal(true),
}).describe('A session ended: the refresh token revoked and its cookie cleared.');
export type LoggedOut = z.infer<typeof LoggedOut>;

export const CuratorScope = z.strictObject({
  id: z.number().int(),
  scopeType: z.enum(CHECK_VALUES.curator_assignments.scope_type)
    .describe('What the assignment reaches: one region, one source, or everything.'),
  regionId: z.number().int().nullable(),
  regionName: z.string().nullable(),
  sourceId: z.number().int().nullable(),
  sourceName: z.string().nullable(),
  assignedAt: timestamp.nullable(),
  notes: z.string().nullable(),
}).describe('One curator assignment.');
export type CuratorScope = z.infer<typeof CuratorScope>;

export const MyAccount = z.strictObject({
  id: z.number().int(),
  uuid: z.string(),
  email: z.string().nullable(),
  displayName: z.string().nullable(),
  role: UserRole,
  avatarUrl: z.string().nullable(),
  curatorScopes: z.array(CuratorScope).optional()
    .describe('Sent to a curator or an admin: what their curation reaches.'),
}).describe('The signed-in account, with what a curator\'s assignments reach.');
export type MyAccount = z.infer<typeof MyAccount>;

export const MapsApp = z.enum(MAPS_APPS)
  .describe('The maps app places open in: the device\'s own, OpenStreetMap or Google Maps.');

export const MyPreferences = z.strictObject({
  mapsApp: MapsApp.nullable()
    .describe('The maps app "Open in maps" opens; null asks each time, with every maps app side by side.'),
  readingLanguages: z.array(z.string()).nullable()
    .describe('The Wikipedia languages an article opens in, first choice first (#2209); null reads the browser\'s languages.'),
}).describe('What the signed-in visitor has chosen for themselves (#1604).');
export type MyPreferences = z.infer<typeof MyPreferences>;
