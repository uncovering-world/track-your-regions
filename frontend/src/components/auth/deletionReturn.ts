/**
 * The way back to *Delete account* from a provider's sign-in page (#1176).
 *
 * An account with no password confirms its deletion with a fresh sign-in, which
 * leaves the app and lands on the callback as every sign-in does. The tab keeps
 * the moment it left, and nothing about whose account it was: the person comes
 * back to the Account page, which names the account, and presses the button again.
 */

const KEY = 'tyr.deleteAfterSignIn';

/** A sign-in abandoned at the provider sends no later one here. */
const WORTH_MS = 10 * 60_000;

/** The tab leaves to sign in again. */
export function noteDeletionReturn(): void {
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // Storage denied: the sign-in ends on the map, as any other does.
  }
}

/** The person set out to sign in for a reason of their own: a way back left at a provider's page is over. */
export function forgetDeletionReturn(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage denied: nothing was kept.
  }
}

/** Whether this sign-in was made to delete the account, asked once. */
export function takeDeletionReturn(): boolean {
  try {
    const leftAt = Number(sessionStorage.getItem(KEY));
    sessionStorage.removeItem(KEY);
    return Date.now() - leftAt < WORTH_MS;
  } catch {
    return false;
  }
}
