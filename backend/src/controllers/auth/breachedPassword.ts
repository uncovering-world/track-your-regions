import { badRequest } from '../../middleware/errorHandler.js';

/** The sentence a breached password is refused with, naming how often it leaked. */
export function breachedPassword(breachCount: number): Error {
  return badRequest(
    `This password has appeared in ${breachCount.toLocaleString()} data breaches. Please choose a different password.`,
  );
}
