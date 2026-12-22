import passport from 'passport';
import { markConfigured } from './configured.js';
// @ts-expect-error - passport-apple types may not be complete
import AppleStrategy from 'passport-apple';
import { findUserByEmail, findUserByProvider, createUser } from '../../services/authService.js';
import { maybePromoteToAdmin } from '../../services/adminBootstrap.js';
import { OAUTH_REFUSALS } from './oauthRefusals.js';
import { loggedError } from '../../middleware/loggedError.js';

/**
 * Apple Sign-In Strategy
 *
 * NOTE: This strategy is UNTESTED as it requires an Apple Developer account
 * to configure. The implementation follows the same pattern as Google OAuth
 * and should work once the following environment variables are set:
 *
 * - APPLE_CLIENT_ID: The Service ID from Apple Developer Console
 * - APPLE_TEAM_ID: Your Apple Developer Team ID
 * - APPLE_KEY_ID: The Key ID from Apple Developer Console
 * - APPLE_PRIVATE_KEY: The private key content (with \n for newlines)
 *
 * Apple Sign-In differences from Google:
 * - Uses POST for callback (not GET)
 * - User info is only provided on first authentication
 * - Private key authentication instead of client secret
 */
export function configureAppleStrategy(): void {
  const clientID = process.env.APPLE_CLIENT_ID;
  const teamID = process.env.APPLE_TEAM_ID;
  const keyID = process.env.APPLE_KEY_ID;
  const privateKey = process.env.APPLE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  if (!clientID || !teamID || !keyID || !privateKey) {
    console.log('Apple Sign-In not configured (missing APPLE_CLIENT_ID, APPLE_TEAM_ID, APPLE_KEY_ID, or APPLE_PRIVATE_KEY)');
    return;
  }

  passport.use(
    new AppleStrategy(
      {
        clientID,
        teamID,
        keyID,
        privateKeyString: privateKey,
        callbackURL: '/api/auth/apple/callback',
        scope: ['name', 'email'],
        passReqToCallback: true,
      },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- passport-apple callback signature is untyped (matches @ts-expect-error import at line 2)
      async (req: any, accessToken: string, refreshToken: string, idToken: any, profile: any, done: any) => {
        try {
          // Apple provides user info in the request body on first auth only
          const userInfo = req.body?.user ? JSON.parse(req.body.user) : null;

          const providerId = idToken.sub;
          const email = idToken.email || userInfo?.email;
          // A name object with both parts empty takes the same fallback as
          // none, rather than storing an empty name (#998).
          const fullName = userInfo?.name
            ? `${userInfo.name.firstName || ''} ${userInfo.name.lastName || ''}`.trim()
            : '';
          const displayName = fullName || email?.split('@')[0] || 'User';

          // First, check if user exists by Apple provider ID
          let user = await findUserByProvider('apple', providerId);

          if (user) {
            return done(null, {
              id: user.id,
              uuid: user.uuid,
              email: user.email,
              displayName: user.displayName,
              role: user.role,
              avatarUrl: user.avatarUrl,
              emailVerified: user.emailVerified,
            });
          }

          // Check if user exists by email
          if (email) {
            user = await findUserByEmail(email);

            if (user) {
              if (user.emailVerified) {
                return done(null, {
                  id: user.id,
                  uuid: user.uuid,
                  email: user.email,
                  displayName: user.displayName,
                  role: user.role,
                  avatarUrl: user.avatarUrl,
                  emailVerified: user.emailVerified,
                });
              }
              return done(null, false, { message: OAUTH_REFUSALS.emailTaken });
            }
          }

          // Create new user
          if (!email) {
            return done(null, false, { message: OAUTH_REFUSALS.emailRequired });
          }

          user = await createUser({
            email,
            displayName,
            authProvider: 'apple',
            providerId,
            emailVerified: true, // Apple emails are verified
          });
          let promoted = false;
          try {
            promoted = await maybePromoteToAdmin(user.id, user.email!, true);
          } catch (err) {
            console.error('Admin promotion failed during Apple signup (continuing):', loggedError(err));
          }

          return done(null, {
            id: user.id,
            uuid: user.uuid,
            email: user.email,
            displayName: user.displayName,
            role: promoted ? 'admin' : user.role,
            avatarUrl: user.avatarUrl,
            emailVerified: user.emailVerified,
          });
        } catch (error) {
          return done(error as Error);
        }
      }
    )
  );
  markConfigured('apple');
}
