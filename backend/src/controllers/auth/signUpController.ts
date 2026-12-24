/**
 * Signing up with an email address (#3408, ADR-0310): a letter with a link is
 * asked for by the address alone, and whoever opens the link chooses the name
 * and the password. Until then there is no account, so nothing a stranger typed
 * waits on another person's address.
 */

import type { z } from 'zod/v4';
import type { RouteExchange } from '../../api/route.js';
import type { AuthMessage, SessionStarted, SignUpLink } from '../../api/responses/auth.js';
import { failure } from '../../middleware/errorHandler.js';
import { loggedError } from '../../middleware/loggedError.js';
import { hashPassword } from '../../services/authService.js';
import { sendAccountExistsEmail, sendSignUpEmail } from '../../services/emailService.js';
import { finishSignUp, signUpLinkEmail, writeSignUpLink } from '../../services/signUpLinks.js';
import type { finishSignUpSchema, registerSchema, signUpLinkSchema } from '../../types/auth.js';
import { deadLink, failed, refuseBreached } from './refusals.js';
import { startSession } from './signIn.js';

/**
 * POST /api/auth/register
 *
 * The answer is the same for every address (ASVS V6.3.8), and so is what it
 * waits for: one statement and one letter, which gives a free address its link
 * and tells a taken one that it has an account. A letter that cannot be sent is
 * logged and answered as one that was, whichever of the two it is.
 */
export async function register({ body: { email } }: { body: z.output<typeof registerSchema> }): Promise<AuthMessage> {
  const token = await writeSignUpLink(email)
    .catch(failed('Writing a sign-up link failed', 'We could not send the letter. Try again in a few minutes.'));
  await (token === null ? sendAccountExistsEmail(email) : sendSignUpEmail(email, token))
    .catch((error: unknown) => console.error('Sending a sign-up letter failed:', loggedError(error)));
  return { message: 'Check your email' };
}

const NOT_FINISHED = 'We could not create your account. Try again in a few minutes.';

/** POST /api/auth/sign-up-link: which address a link was sent to. It uses nothing up, so a mail scanner that opens the link ends nothing. */
export async function readSignUpLink({ body: { token } }: { body: z.output<typeof signUpLinkSchema> }): Promise<SignUpLink> {
  const email = await signUpLinkEmail(token)
    .catch(failed('Reading a sign-up link failed', 'We could not check the link. Try again in a few minutes.'));
  if (email === null) throw deadLink('SIGN_UP_LINK_DEAD');
  return { email };
}

/**
 * POST /api/auth/finish-sign-up
 *
 * Makes the account and signs its owner in. The link is asked for first, so
 * only its holder has a password hashed or looked up, and a refused password
 * leaves it good. Whoever holds a link has proven the address, so being told
 * that an account has it tells them nothing they may not know.
 */
export async function finishSignUpByLink(
  { body: { token, displayName, password } }: { body: z.output<typeof finishSignUpSchema> },
  { res }: RouteExchange,
): Promise<SessionStarted> {
  const stop = failed('Finishing a sign-up failed', NOT_FINISHED);
  if (await signUpLinkEmail(token).catch(stop) === null) throw deadLink('SIGN_UP_LINK_DEAD');
  await refuseBreached(password);

  const passwordHash = await hashPassword(password).catch(stop);
  const finished = await finishSignUp({ token, displayName, passwordHash }).catch(stop);
  if ('refused' in finished) {
    throw finished.refused === 'dead link'
      ? deadLink('SIGN_UP_LINK_DEAD')
      : failure('There is already an account with this address. Sign in to it.', 409);
  }

  const notSignedIn = 'Your account is made, but we could not sign you in. Sign in with your new password.';
  const session = await startSession(finished.user, res, { signedInAt: Date.now() / 1000, verifiedHash: passwordHash })
    .catch(failed('Signing in after a sign-up failed', notSignedIn));
  if (!session) throw failure(notSignedIn, 500);
  return session;
}
