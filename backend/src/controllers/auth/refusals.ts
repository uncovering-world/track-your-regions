/** What the handlers that take a letter's link or a new password refuse with, said once. */

import { badRequest, failure } from '../../middleware/errorHandler.js';
import { loggedError } from '../../middleware/loggedError.js';
import { checkBreachedPassword } from '../../services/authService.js';

/** Logs what went wrong, and answers the sentence instead. */
export const failed = (what: string, sentence: string) => (error: unknown): never => {
  console.error('%s:', what, loggedError(error));
  throw failure(sentence, 500);
};

/** The refusal of a link that is unknown, used or expired; the web tells it from a refused password by its code. */
export const deadLink = (code: 'SIGN_UP_LINK_DEAD'): Error =>
  failure('This link has expired or was already used. Ask for a new one.', 400, code);

/** Refuses a password known from a breach, naming how often it leaked. */
export async function refuseBreached(password: string): Promise<void> {
  const breachCount = await checkBreachedPassword(password);
  if (breachCount > 0) {
    throw badRequest(
      `This password has appeared in ${breachCount.toLocaleString()} data breaches. Please choose a different password.`,
    );
  }
}
