import { Alert, Chip, Container, Divider, Paper, Typography } from '@mui/material';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import { useAuth } from '../../hooks/useAuth';
import type { AuthProvider } from '../../types/auth';
import { ChangePasswordForm } from './ChangePasswordForm';
import { displayNameOf } from '../../utils/displayName';
import { MapsAppSetting } from './MapsAppSetting';
import { ReadingLanguagesSetting } from './ReadingLanguagesSetting';
import { YourDataSection } from './YourDataSection';

/** How an account signs in, in the words a person would use. */
const PROVIDER_LABEL: Record<AuthProvider, string> = {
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
function signsInWithProvider(provider: AuthProvider | null): boolean {
  return provider === 'google' || provider === 'apple';
}

/**
 * The account area: who you are, the password you sign in with, the maps app
 * places open in and the languages you read, and your own data to take away.
 * A signed-out visitor sees the two choices, since theirs are kept in the
 * browser (#1604).
 *
 * Deliberately plain. It exists because a password that cannot be rotated is
 * the one a person keeps after a breach — the endpoint has been there since
 * February 2026 with no way for anyone to reach it (#326).
 */
export function AccountPage() {
  const { user, isAuthenticated, isLoading } = useAuth();

  if (isLoading) return null;

  const maps = (signedIn: boolean) => (
    <Paper variant="outlined" sx={{ p: 3, mt: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Maps
      </Typography>
      <Divider sx={{ mb: 2 }} />
      <MapsAppSetting signedIn={signedIn} />
    </Paper>
  );
  const reading = (signedIn: boolean) => (
    <Paper variant="outlined" sx={{ p: 3, mt: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>
        Wikipedia
      </Typography>
      <Divider sx={{ mb: 2 }} />
      <ReadingLanguagesSetting signedIn={signedIn} />
    </Paper>
  );

  if (!isAuthenticated || !user) {
    return (
      <Container maxWidth="sm" sx={{ py: 4, overflow: 'auto' }}>
        <Alert severity="info">
          Sign in to see your account.
        </Alert>
        {maps(false)}
        {reading(false)}
      </Container>
    );
  }

  const displayName = displayNameOf(user.displayName) || user.email?.split('@')[0] || 'User';
  // Left unsaid where the profile names no provider: "Signs in with: Unknown"
  // tells a person nothing they can act on.
  const providerLabel = user.authProvider ? PROVIDER_LABEL[user.authProvider] : null;
  const oauthAccount = signsInWithProvider(user.authProvider);

  return (
    <Container maxWidth="sm" sx={{ py: 4, overflow: 'auto' }}>
      <Typography variant="h5" component="h1" gutterBottom>
        Account
      </Typography>

      <Paper variant="outlined" sx={{ p: 3, mb: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          {displayName}
        </Typography>
        {user.email && (
          <Typography variant="body2" color="text.secondary">
            {user.email}
          </Typography>
        )}
        {providerLabel && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Signs in with: {providerLabel}
          </Typography>
        )}
        {user.role !== 'user' && (
          <Chip
            icon={user.role === 'admin' ? <AdminPanelSettingsIcon /> : undefined}
            label={user.role === 'admin' ? 'Admin' : 'Curator'}
            size="small"
            color="secondary"
            sx={{ mt: 1.5 }}
          />
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Password
        </Typography>
        <Divider sx={{ mb: 2 }} />

        {oauthAccount ? (
          <Typography variant="body2" color="text.secondary">
            This account signs in with {providerLabel}, so it has no password here. Change it with{' '}
            {providerLabel} instead.
          </Typography>
        ) : (
          <ChangePasswordForm />
        )}
      </Paper>

      {maps(true)}
      {reading(true)}

      <Paper variant="outlined" sx={{ p: 3, mt: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Your data
        </Typography>
        <Divider sx={{ mb: 2 }} />
        <YourDataSection />
      </Paper>
    </Container>
  );
}
