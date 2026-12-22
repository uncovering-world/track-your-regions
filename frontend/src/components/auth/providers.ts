import type { AuthProvider } from '../../types/auth';
import { getAppleAuthUrl, getGoogleAuthUrl } from '../../api/auth';

/** How an account signs in, in the words a person would use. */
export const PROVIDER_LABEL: Record<AuthProvider, string> = {
  local: 'Email and password',
  google: 'Google',
  apple: 'Apple',
};

/**
 * An account signed in through a provider has no password of its own — the
 * server refuses `change-password` for it with "not available for OAuth
 * accounts". Only a *known* provider counts: an account whose provider the
 * profile does not name may still hold a password (`auth_provider` is nullable),
 * and the two failures are not equal. Offering a form that answers with the
 * server's own refusal is recoverable; withholding it from someone who has a
 * password to change is not.
 */
export function signsInWithProvider(provider: AuthProvider | null): provider is 'google' | 'apple' {
  return provider === 'google' || provider === 'apple';
}

/** Where a sign-in with the provider starts, with the account's address for Google to offer first. */
export function providerSignInUrl(provider: 'google' | 'apple', email: string | null): string {
  return provider === 'google' ? getGoogleAuthUrl(email ?? undefined) : getAppleAuthUrl();
}
