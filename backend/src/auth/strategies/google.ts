import passport from 'passport';
import { markConfigured } from './configured.js';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { findUserByEmail, findUserByProvider, createUser } from '../../services/authService.js';
import { maybePromoteToAdmin } from '../../services/adminBootstrap.js';
import { OAUTH_REFUSALS } from './oauthRefusals.js';
import { googleAddress } from './provenAddress.js';
import { loggedError } from '../../middleware/loggedError.js';

/**
 * Google OAuth 2.0 Strategy
 */
export function configureGoogleStrategy(): void {
  const clientID = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientID || !clientSecret) {
    console.log('Google OAuth not configured (missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET)');
    return;
  }

  passport.use(
    new GoogleStrategy(
      {
        clientID,
        clientSecret,
        callbackURL: '/api/auth/google/callback',
        scope: ['profile', 'email'],
      },
      async (accessToken, refreshToken, profile, done) => {
        try {
          const email = googleAddress(profile);
          const providerId = profile.id;
          // A name of spaces takes the same fallback as none (#998).
          const displayName = profile.displayName?.trim() || email?.split('@')[0] || 'User';
          const avatarUrl = profile.photos?.[0]?.value || null;

          // First, check if user exists by Google provider ID
          let user = await findUserByProvider('google', providerId);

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

          // Check if user exists by email (might have registered with email/password)
          if (email) {
            user = await findUserByEmail(email);

            if (user) {
              // The provider and the account each proved the address (ADR-0310), so it is one person.
              return done(null, {
                id: user.id,
                uuid: user.uuid,
                email: user.email,
                displayName: user.displayName,
                role: user.role,
                avatarUrl: user.avatarUrl || avatarUrl,
                emailVerified: user.emailVerified,
              });
            }
          }

          // Create new user
          if (!email) {
            return done(null, false, { message: OAUTH_REFUSALS.emailNotProven });
          }

          user = await createUser({
            email,
            displayName,
            authProvider: 'google',
            providerId,
            avatarUrl: avatarUrl || undefined,
          });
          let promoted = false;
          try {
            promoted = await maybePromoteToAdmin(user.id, user.email!, true);
          } catch (err) {
            console.error('Admin promotion failed during Google signup (continuing):', loggedError(err));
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
  markConfigured('google');
}
