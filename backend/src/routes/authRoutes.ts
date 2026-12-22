/**
 * Authentication routes, mounted at /api/auth (ADR-0071).
 *
 * Every answer that hands the caller an access token declares the `token`
 * cache policy — `routerOf` refuses one whose response schema declares
 * `accessToken` and says anything else. The refresh cookie is the handlers'
 * own (`controllers/auth/sessionTokens.ts`); its path is this prefix, which
 * the compression filter keys on as well (`middleware/compression.ts`).
 */

import { defineRoute, REDIRECT } from '../api/route.js';
import {
  AccountErased, AuthMessage, CodeExchangeAnswer, DeletionRequested, LoggedOut, PasswordChanged, PasswordReset, PasswordResetLink,
  PublicUser, SessionStarted, SignInAnswer, SignUpLink,
} from '../api/responses/auth.js';
import { cancelAccountDeletion, deleteAccount, eraseAccountNow } from '../controllers/auth/accountDeletionController.js';
import {
  changePassword, exchangeCode, getProfile, login, logout, refresh,
} from '../controllers/auth/authController.js';
import { finishApple, finishGoogle, startApple, startGoogle } from '../controllers/auth/oauthController.js';
import { forgotPassword, readPasswordResetLink, resetPassword } from '../controllers/auth/passwordResetController.js';
import { finishSignUpByLink, readSignUpLink, register } from '../controllers/auth/signUpController.js';
import {
  loginLimiter,
  registerLimiter,
  refreshLimiter,
  signUpLinkLimiter,
  forgotPasswordLimiter,
  passwordResetLinkLimiter,
  exchangeCodeLimiter,
  deletionChoiceLimiter,
} from '../middleware/rateLimiter.js';
import {
  changePasswordSchema, deleteAccountSchema, deletionTokenSchema, exchangeCodeSchema, finishSignUpSchema, forgotPasswordSchema,
  googleStartQuerySchema, loginSchema, passwordResetLinkSchema, registerSchema, resetPasswordSchema, signUpLinkSchema,
} from '../types/auth.js';

export const authRoutes = [
  // ===========================================================================
  // Signing up with an email address (#3408, ADR-0310): no account before the
  // address is proven
  // ===========================================================================
  defineRoute({
    method: 'post', path: '/register', access: 'public', cache: 'no-store', limiter: registerLimiter,
    summary: 'Ask to sign up: send the address a letter with a link, or one saying that it has an account',
    body: registerSchema,
    response: AuthMessage,
    handler: register,
  }),
  defineRoute({
    method: 'post', path: '/sign-up-link', access: 'public', cache: 'no-store', limiter: signUpLinkLimiter,
    summary: 'Read which address a sign-up letter\'s link was sent to, without using it',
    body: signUpLinkSchema,
    response: SignUpLink,
    handler: readSignUpLink,
  }),
  defineRoute({
    method: 'post', path: '/finish-sign-up', access: 'public', cache: 'token', limiter: signUpLinkLimiter,
    summary: 'Make the account with the name and password its link\'s holder chose, and sign them in',
    body: finishSignUpSchema,
    response: SessionStarted,
    handler: finishSignUpByLink,
  }),

  // ===========================================================================
  // Signing in with a password
  // ===========================================================================
  defineRoute({
    method: 'post', path: '/login', access: 'public', cache: 'token', limiter: loginLimiter,
    summary: 'Sign in with email and password and set the refresh-token cookie, or learn that the account waits to be erased',
    body: loginSchema,
    response: SignInAnswer,
    handler: login,
  }),

  // ===========================================================================
  // The session
  // ===========================================================================
  // The refresh token rides in the httpOnly cookie, which the handler reads
  // from the request itself.
  defineRoute({
    method: 'post', path: '/refresh', access: 'public', cache: 'token', limiter: refreshLimiter,
    summary: 'Rotate the refresh-token cookie and issue a new access token',
    response: SessionStarted,
    handler: refresh,
  }),
  // Public: it revokes whatever the request carries — the access token in the
  // header, the refresh token in the cookie — and answers the same either way.
  defineRoute({
    method: 'post', path: '/logout', access: 'public', cache: 'no-store',
    summary: 'Sign out: revoke the tokens the request carries and clear the refresh-token cookie',
    response: LoggedOut,
    handler: logout,
  }),
  defineRoute({
    method: 'get', path: '/me', access: 'signed-in', cache: 'no-store',
    summary: 'Get the profile of the signed-in user',
    response: PublicUser,
    handler: getProfile,
  }),

  // ===========================================================================
  // Password Change
  // ===========================================================================
  defineRoute({
    method: 'post', path: '/change-password', access: 'signed-in', cache: 'token',
    summary: 'Change the password, sign out other sessions and issue new tokens',
    body: changePasswordSchema,
    response: PasswordChanged,
    handler: changePassword,
  }),

  // ===========================================================================
  // A forgotten password (#640): a link by letter, and no session from it
  // ===========================================================================
  defineRoute({
    method: 'post', path: '/forgot-password', access: 'public', cache: 'no-store', limiter: forgotPasswordLimiter,
    summary: 'Ask for a new password: send the address a letter with a link, or one saying why it holds none',
    body: forgotPasswordSchema,
    response: AuthMessage,
    handler: forgotPassword,
  }),
  defineRoute({
    method: 'post', path: '/password-reset-link', access: 'public', cache: 'no-store', limiter: passwordResetLinkLimiter,
    summary: 'Read whose password a letter\'s link changes, without using it',
    body: passwordResetLinkSchema,
    response: PasswordResetLink,
    handler: readPasswordResetLink,
  }),
  defineRoute({
    method: 'post', path: '/reset-password', access: 'public', cache: 'no-store', limiter: passwordResetLinkLimiter,
    summary: 'Change the password to the one a link\'s holder chose, and sign the account out everywhere',
    body: resetPasswordSchema,
    response: PasswordReset,
    handler: resetPassword,
  }),

  // ===========================================================================
  // Deleting one's own account (#1176, ADR-0282)
  // ===========================================================================
  // The sign-in's own limiter and its bucket: a password guessed here counts
  // with those guessed there.
  defineRoute({
    method: 'post', path: '/delete-account', access: 'signed-in', cache: 'no-store', limiter: loginLimiter,
    summary: 'Ask for the account to be deleted: hide it, end its sessions, and erase it after 14 days',
    body: deleteAccountSchema,
    response: DeletionRequested,
    handler: deleteAccount,
  }),
  // Public, since the account has no session: what each takes is the one-time
  // token its sign-in answered.
  defineRoute({
    method: 'post', path: '/cancel-deletion', access: 'public', cache: 'token', limiter: deletionChoiceLimiter,
    summary: 'Keep an account that waits to be erased, and sign in to it',
    body: deletionTokenSchema,
    response: SessionStarted,
    handler: cancelAccountDeletion,
  }),
  defineRoute({
    method: 'post', path: '/erase-account', access: 'public', cache: 'no-store', limiter: deletionChoiceLimiter,
    summary: 'Erase an account that waits to be erased now',
    body: deletionTokenSchema,
    response: AccountErased,
    handler: eraseAccountNow,
  }),

  // ===========================================================================
  // OAuth Authorization Code Exchange
  // ===========================================================================
  defineRoute({
    method: 'post', path: '/exchange-code', access: 'public', cache: 'token', limiter: exchangeCodeLimiter,
    summary: 'Exchange a one-time sign-in code for an access token and refresh cookie, or learn that the account waits to be erased',
    body: exchangeCodeSchema,
    response: CodeExchangeAnswer,
    handler: exchangeCode,
  }),

  // ===========================================================================
  // Google OAuth and Apple Sign-In: passport answers each with a redirect
  // ===========================================================================
  defineRoute({
    method: 'get', path: '/google', access: 'public', cache: 'no-store',
    summary: 'Start Google sign-in by redirecting to Google',
    query: googleStartQuerySchema,
    response: REDIRECT,
    handler: startGoogle,
  }),
  defineRoute({
    method: 'get', path: '/google/callback', access: 'public', cache: 'no-store',
    summary: 'Finish Google sign-in and redirect to the web with a one-time code',
    foreignQuery: 'Google writes this query on its redirect (the code, the state, the scope and whatever it adds), and passport reads it',
    response: REDIRECT,
    handler: finishGoogle,
  }),
  defineRoute({
    method: 'get', path: '/apple', access: 'public', cache: 'no-store',
    summary: 'Start Sign in with Apple by redirecting to Apple',
    response: REDIRECT,
    handler: startApple,
  }),
  defineRoute({
    method: 'post', path: '/apple/callback', access: 'public', cache: 'no-store',
    summary: 'Finish Sign in with Apple and redirect to the web with a one-time code',
    foreignForm: 'Apple posts its answer as a form (the code, the state and, once, the name), and passport reads it',
    response: REDIRECT,
    handler: finishApple,
  }),
];

