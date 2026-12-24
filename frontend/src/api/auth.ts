/**
 * Authentication API functions
 */

import type {
  CodeExchangeAnswer, DeletionRequested, MyAccount, PasswordChanged, PasswordResetLink, PublicUser, SessionStarted, SignInAnswer, SignUpLink,
} from './client.generated';
import { accountMadeAs, API_URL, ApiError, refuseAnotherAccount } from './fetchUtils';
import {
  getAuthMe, getGetAuthAppleUrl, getGetAuthGoogleUrl, getUsersMe, postAuthCancelDeletion, postAuthChangePassword,
  postAuthDeleteAccount, postAuthEraseAccount, postAuthExchangeCode, postAuthFinishSignUp, postAuthForgotPassword, postAuthLogin, postAuthLogout,
  postAuthPasswordResetLink, postAuthRegister, postAuthResetPassword, postAuthSignUpLink,
  type ChangePasswordBody, type FinishSignUpBody, type ResetPasswordBody,
} from './client.generated';
import type { LoginCredentials } from '../types/auth';

// What every call here answers is declared once, as a backend schema (ADR-0066),
// and generated into `client.generated.ts`. Passed on from here, so a component
// imports a call's answer from the module of the call. None of them carries a
// refresh token: that travels only in its httpOnly cookie.
export type {
  CodeExchangeAnswer, CuratorScope, DeletionPending, MyAccount, PasswordChanged, PublicUser, SessionStarted, SignInAnswer,
} from './client.generated';

/** What the change-password form sends */
export type ChangePasswordInput = ChangePasswordBody;

/** What the form behind a sign-up letter's link sends: the link's token, a name and a password. */
export type FinishSignUpInput = FinishSignUpBody;
export type ResetPasswordInput = ResetPasswordBody;

/**
 * The calls that need no session go with the token in hand, never freshened or
 * refreshed (ADR-0073 decision 2).
 */
const AS_HELD = { tokenPolicy: 'as-held' } as const;

/** A refusal read as its sentence, or the call's own word where the server sent none. */
function refusal(error: unknown, fallback: string): Error {
  if (error instanceof ApiError) return new Error(error.sentence ?? fallback);
  return error instanceof Error ? error : new Error(fallback);
}

/** What a letter's failed call says, the asking for it or the form behind its link: what is wrong with what was typed, the server's own sentence, or that it could not be asked. */
export function authFailure(error: unknown): string {
  return (error instanceof ApiError && (error.fieldIssues[0]?.message || error.sentence)) || 'The server could not be reached. Check your connection and try again.';
}

/** Ask for a sign-up letter, the first or another. The answer is the same whether or not the address has an account. */
export async function register(email: string): Promise<void> {
  await postAuthRegister({ email }, AS_HELD);
}

/** Which address a sign-up letter's link was sent to. It uses nothing up, and a dead link is refused with 400. */
export async function readSignUpLink(token: string): Promise<SignUpLink> {
  return postAuthSignUpLink({ token }, AS_HELD);
}

/** Make the account and start its session. A refusal goes on as the `ApiError` it is: the page tells a dead link from a refused password. */
export async function finishSignUp(input: FinishSignUpInput): Promise<SessionStarted> {
  return postAuthFinishSignUp(input, AS_HELD);
}

/** Ask for a letter to a person who forgot the password, the first or another. The answer is the same whatever the address. */
export async function forgotPassword(email: string): Promise<void> {
  await postAuthForgotPassword({ email }, AS_HELD);
}

/** Whose password a letter's link changes. It uses nothing up, and a dead link is refused with 400. */
export async function readPasswordResetLink(token: string): Promise<PasswordResetLink> {
  return postAuthPasswordResetLink({ token }, AS_HELD);
}

/** Change a forgotten password by the letter's link. It signs nobody in, and a refusal goes on as the `ApiError` it is, as `finishSignUp`'s does. */
export async function resetPassword(input: ResetPasswordInput): Promise<void> {
  await postAuthResetPassword(input, AS_HELD);
}

/** A session, or for an account its owner asked to delete, that it waits to be erased (#1176). */
export async function login(credentials: LoginCredentials): Promise<SignInAnswer> {
  try {
    return await postAuthLogin(credentials, AS_HELD);
  } catch (error) {
    throw refusal(error, 'Login failed');
  }
}

export async function exchangeAuthCode(code: string): Promise<CodeExchangeAnswer> {
  try {
    return await postAuthExchangeCode({ code }, AS_HELD);
  } catch (error) {
    throw refusal(error, 'Code exchange failed');
  }
}

/**
 * Logout: the server revokes the refresh token the cookie carries, and
 * blacklists the access token the request carries, so the session's token is
 * sent as it stands - never freshened first, which would rotate the cookie
 * being revoked (ADR-0073 decision 2, `as-held`). The caller passes it because
 * it clears its own state before the request.
 */
export async function logout(accessToken: string | null): Promise<void> {
  await postAuthLogout({
    ...AS_HELD,
    headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
  }).catch(() => {
    // Ignore errors - we're logging out anyway
  });
}

/**
 * The account a token belongs to. The OAuth flow calls it with the token it has
 * just received, before that token is the in-memory one, so it names its own
 * `Authorization`, which wins over the one held.
 */
export async function getCurrentUser(accessToken: string): Promise<PublicUser> {
  try {
    return await getAuthMe({ ...AS_HELD, headers: { Authorization: `Bearer ${accessToken}` } });
  } catch (error) {
    throw refusal(error, 'Failed to get user profile');
  }
}

/** The signed-in account, with what a curator's assignments reach. */
export async function fetchMyAccount(): Promise<MyAccount> {
  return getUsersMe();
}

/**
 * Change the password of a local account.
 *
 * The server revokes every refresh token and issues a fresh pair for this
 * session, so the call must carry the cookie (`credentials: 'include'`) and the
 * caller must adopt the returned access token — `useAuth().changePassword` does
 * both. `message` is the server's own sentence, which names the consequence
 * (other devices signed out), so no surface has to restate it.
 *
 * Its token policy is `strict` rather than the default `session`, and this is
 * the one endpoint where that matters: a wrong *current password* answers 401,
 * the same status an expired access token gets, so the default policy would
 * read it as a dead token and try to refresh. Every wrong attempt would then rotate the
 * refresh family for nothing and be sent again, and once those refreshes hit
 * `refreshLimiter` (30/min) the form would say the session could not be renewed
 * instead of "Current password is incorrect", which is precisely the message
 * that means the session is fine. Freshening the token first and reading 401 as
 * the endpoint means it keeps the two apart.
 *
 * The session can still be genuinely over, and this feature is what makes that
 * reachable: change the password on one device and every other device's refresh
 * token is revoked, so the copy of this form left open there submits into a dead
 * session. That case is decided *before* the request — no usable token means no
 * point spending one — and it is the only place a 401-shaped outcome here signs
 * the user out.
 */
export async function changePassword(input: ChangePasswordInput): Promise<PasswordChanged> {
  try {
    return await postAuthChangePassword(input, { tokenPolicy: 'strict' });
  } catch (error) {
    throw refusal(error, 'Password change failed');
  }
}

/**
 * Ask for the account to be deleted: hidden and signed out everywhere now,
 * erased after the moment answered (#1176). An account with no password sends
 * none, and the server asks for a fresh sign-in instead.
 *
 * `strict`, as `changePassword` is: a 401 is a wrong password. A request made in
 * another tab ends this session too, and would answer the same 401, so whether
 * the session stands is asked first, and once more after a 401, for a request
 * that came between: where it has ended, the tab signs out. Nothing is sent once
 * another tab has signed this one in to another account. A refusal goes on as
 * the `ApiError` it is: the dialog says each beside what it is about.
 */
export async function deleteAccount(password: string | undefined): Promise<DeletionRequested> {
  const madeAs = accountMadeAs();
  await getAuthMe();
  refuseAnotherAccount(madeAs);
  try {
    return await postAuthDeleteAccount({ password }, { tokenPolicy: 'strict' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) await getAuthMe();
    throw error;
  }
}

/** Keep an account that waits to be erased, by the one-time token its sign-in answered, and start its session. */
export async function cancelDeletion(deletionToken: string): Promise<SessionStarted> {
  return postAuthCancelDeletion({ deletionToken }, AS_HELD);
}

/** Erase an account that waits to be erased now, and the sign-in hint this browser may hold for it. */
export async function eraseAccount(deletionToken: string): Promise<void> {
  await postAuthEraseAccount({ deletionToken }, AS_HELD);
  clearLastGoogleEmail();
}

// Storage key for last used email (for login_hint)
const LAST_GOOGLE_EMAIL_KEY = 'tyr-last-google-email';

/**
 * Store the last used Google email for login_hint
 */
export function setLastGoogleEmail(email: string | null): void {
  if (!email) return;
  // A browser that denies storage keeps no hint, and the sign-in it follows stands.
  try {
    localStorage.setItem(LAST_GOOGLE_EMAIL_KEY, email);
  } catch {
    // Nothing is lost but a quicker sign-in next time.
  }
}

/**
 * Get the last used Google email for login_hint
 */
export function getLastGoogleEmail(): string | null {
  return localStorage.getItem(LAST_GOOGLE_EMAIL_KEY);
}

/**
 * Clear the last used Google email (e.g., when user wants to use different account)
 */
export function clearLastGoogleEmail(): void {
  // A browser that denies storage holds no hint to clear, and sign-out goes on
  // to revoke the session on the server.
  try {
    localStorage.removeItem(LAST_GOOGLE_EMAIL_KEY);
  } catch {
    // Storage denied: nothing was kept.
  }
}

/**
 * Get Google OAuth URL with optional login_hint for faster re-login
 */
export function getGoogleAuthUrl(loginHint?: string): string {
  // A navigation, so the generated builder's path behind the API's origin
  // (ADR-0073 decision 5).
  return API_URL + getGetAuthGoogleUrl(loginHint ? { login_hint: loginHint } : undefined);
}

/**
 * Get Apple OAuth URL
 * NOTE: Untested - requires Apple Developer account
 */
export function getAppleAuthUrl(): string {
  return API_URL + getGetAuthAppleUrl();
}
