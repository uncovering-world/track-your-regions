/**
 * What a new password is held to, kept in one place for both forms that set
 * one: finishing a sign-up and changing a password.
 *
 * The bounds mirror the server's schemas (`finishSignUpSchema`,
 * `changePasswordSchema` in backend `types/auth.ts`), and the mirror is not
 * decoration: a value the form lets through reaches Zod, whose rejection the
 * error handler renders as the bare string "Validation error" — the one case
 * where deferring to the server's own words yields words naming nothing a
 * person can act on.
 *
 * No composition rules by design (ASVS V6.2.5): length is the whole of it.
 */
export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128;

export const PASSWORDS_DIFFER = 'The two passwords do not match';

/** Why a new password is not to be sent yet, or null: checked here, so that no round trip is spent on it. */
export function newPasswordProblem(password: string, confirmation: string): string | null {
  if (password !== confirmation) return PASSWORDS_DIFFER; // eslint-disable-line security/detect-possible-timing-attacks -- client-side UI validation, not secret comparison
  if (password.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters`;
  return null;
}
