import jwt from 'jsonwebtoken';
import type { Profile } from 'passport-google-oauth20';

/**
 * The address a sign-in provider vouches for, and only that one: an account is
 * found and made by it, so an address nobody proved would open somebody else's
 * account (ADR-0310). Undefined where the provider names none or says it is
 * not verified.
 */
export function googleAddress(profile: Pick<Profile, 'emails'>): string | undefined {
  const [first] = profile.emails ?? [];
  return first?.verified === true ? first.value : undefined;
}

/**
 * Who Apple says is signing in, read from the ID token of its token endpoint.
 * The library hands the token over encoded, and it comes from Apple itself
 * over TLS, so it is decoded and its signature is not asked for (OpenID
 * Connect Core § 3.1.3.7). The form the browser posts beside it is whatever
 * the browser says, so no address is ever read from there. Null for a token
 * that names nobody.
 */
export function appleIdentity(idToken: unknown): { providerId: string; email: string | undefined } | null {
  const claims = typeof idToken === 'string' ? jwt.decode(idToken, { json: true }) : null;
  if (!claims?.sub) return null;
  const { email, email_verified: verified } = claims;
  // Apple writes the claim as a boolean or as the word.
  const proven = typeof email === 'string' && (verified === true || verified === 'true');
  return { providerId: claims.sub, email: proven ? email : undefined };
}
