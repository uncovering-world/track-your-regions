/**
 * A forgotten password (#640): a letter is asked for by the address alone, and
 * whoever opens its link chooses another password. Nothing here starts a
 * session: the person signs in with the new password, which is also what an
 * account that waits to be erased asks for (ADR-0282 decision 5).
 */

import type { z } from 'zod/v4';
import type { AuthMessage, PasswordReset, PasswordResetLink } from '../../api/responses/auth.js';
import { loggedError } from '../../middleware/loggedError.js';
import { resetLinkEmail, resetPasswordByLink, writeResetLink, type ResetAsked } from '../../services/accountPassword.js';
import { hashPassword } from '../../services/authService.js';
import { sendNoAccountEmail, sendNoPasswordEmail, sendPasswordResetEmail } from '../../services/emailService.js';
import type { forgotPasswordSchema, passwordResetLinkSchema, resetPasswordSchema } from '../../types/auth.js';
import { deadLink, failed, refuseBreached } from './refusals.js';

function sendLetterOf(email: string, asked: ResetAsked): Promise<void> {
  if (asked.found === 'password') return sendPasswordResetEmail(email, asked.token);
  return asked.found === 'provider' ? sendNoPasswordEmail(email, asked.provider) : sendNoAccountEmail(email);
}

/**
 * POST /api/auth/forgot-password
 *
 * The answer is the same for every address (ASVS V6.3.8), and so is what it
 * waits for: one statement and one letter, which holds a link where the account
 * has a password and says what there is instead where it has none or there is no
 * account. A letter that cannot be sent is logged and answered as one that was.
 */
export async function forgotPassword({ body: { email } }: { body: z.output<typeof forgotPasswordSchema> }): Promise<AuthMessage> {
  const asked = await writeResetLink(email)
    .catch(failed('Writing a password reset link failed', 'We could not send the letter. Try again in a few minutes.'));
  await sendLetterOf(email, asked)
    .catch((error: unknown) => console.error('Sending a password reset letter failed:', loggedError(error)));
  return { message: 'Check your email' };
}

/** POST /api/auth/password-reset-link: whose password a link changes. It uses nothing up, so a mail scanner that opens the link ends nothing. */
export async function readPasswordResetLink(
  { body: { token } }: { body: z.output<typeof passwordResetLinkSchema> },
): Promise<PasswordResetLink> {
  const email = await resetLinkEmail(token)
    .catch(failed('Reading a password reset link failed', 'We could not check the link. Try again in a few minutes.'));
  if (email === null) throw deadLink('PASSWORD_RESET_LINK_DEAD');
  return { email };
}

/**
 * POST /api/auth/reset-password
 *
 * Changes the password and signs the account out everywhere. The link is asked
 * for first, so only its holder has a password hashed or looked up, and a
 * refused password leaves it good.
 */
export async function resetPassword(
  { body: { token, password } }: { body: z.output<typeof resetPasswordSchema> },
): Promise<PasswordReset> {
  const stop = failed('Resetting a password failed', 'We could not change your password. Try again in a few minutes.');
  if (await resetLinkEmail(token).catch(stop) === null) throw deadLink('PASSWORD_RESET_LINK_DEAD');
  await refuseBreached(password);
  const changed = await hashPassword(password).then(passwordHash => resetPasswordByLink(token, passwordHash)).catch(stop);
  if (!changed) throw deadLink('PASSWORD_RESET_LINK_DEAD');
  return { message: 'Your password is changed. Sign in with the new one.' };
}
