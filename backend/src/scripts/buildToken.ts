/**
 * The admin session a build drives the admin API with (ADR-0257, #2076).
 *
 * `scripts/build-project.mjs` runs this inside the build stack's backend
 * container and reads one access token from its standard output. The token
 * names the build's own account: an admin with no password and no sign-in
 * provider, which the password login refuses and whose `.invalid` address no
 * mail reaches. Its token is minted here, and that takes a shell in the
 * backend's container, which already holds the database and the JWT secret. The account is created on
 * the first call and found on every later one; a run it starts names it as
 * the admin who started it.
 *
 * The token lives as every access token does, 15 minutes, and the build mints
 * the next one before it ends.
 */

import { createUser, findUserByEmail, generateAccessToken } from '../services/authService.js';
import type { User } from '../types/auth.js';

/** The build's account. `.invalid` is reserved (RFC 2606), so no mail reaches it and nobody can register it. */
export const BUILD_ADMIN_EMAIL = 'build@track-your-regions.invalid';

/** The build's account, created on the first call; an account of that address that is not it is refused. */
export async function buildAdmin(): Promise<User> {
  const existing = await findUserByEmail(BUILD_ADMIN_EMAIL);
  if (existing) {
    if (existing.role !== 'admin' || existing.authProvider !== null) {
      throw new Error(`${BUILD_ADMIN_EMAIL} exists but is not the build's account (an admin with no sign-in); remove it first.`);
    }
    return existing;
  }
  return createUser({ email: BUILD_ADMIN_EMAIL, displayName: 'Build', emailVerified: true, role: 'admin' });
}

/** An access token for the build's account. */
export async function buildToken(): Promise<string> {
  return generateAccessToken(await buildAdmin());
}

// Only when run directly (tsx or a compiled build), not when a spec imports it.
if (import.meta.url === `file://${process.argv[1]}`) {
  buildToken()
    .then((token) => {
      process.stdout.write(`${token}\n`);
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    });
}
