import { useEffect, useRef, useState } from 'react';
import { Alert, Chip, Container, Divider, Paper, Typography } from '@mui/material';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import { useAuth } from '../../hooks/useAuth';
import { ChangePasswordForm } from './ChangePasswordForm';
import { DeleteAccountSection } from './DeleteAccountSection';
import { DeletionAsked } from './DeletionAsked';
import { displayNameOf } from '../../utils/displayName';
import { MapsAppSetting } from './MapsAppSetting';
import { PROVIDER_LABEL, signsInWithProvider } from './providers';
import { ReadingLanguagesSetting } from './ReadingLanguagesSetting';
import type { useSignedInAgain } from './useSignedInAgain';
import { YourDataSection } from './YourDataSection';

/**
 * The account area: who you are, the password you sign in with, the maps app
 * places open in and the languages you read, your own data to take away, and the
 * account's end (#1176).
 * A signed-out visitor sees the two choices, since theirs are kept in the
 * browser (#1604).
 *
 * Deliberately plain. It exists because a password that cannot be rotated is
 * the one a person keeps after a breach — the endpoint has been there since
 * February 2026 with no way for anyone to reach it (#326).
 */
export function AccountPage({ signedInAgain, onSignedInAgainSaid }: ReturnType<typeof useSignedInAgain>) {
  const { user, isAuthenticated, isLoading } = useAuth();
  /** The account this page has just asked to delete is erased after this moment: all there is to say until someone signs in. */
  const [erasedAfter, setErasedAfter] = useState<string | null>(null);
  // Who was signed in here last: an answer about an account another has replaced says nothing here,
  // whether that one is still signed in or has left.
  const lastHere = useRef<number | null>(null);
  useEffect(() => {
    if (!user) return;
    lastHere.current = user.id;
    setErasedAfter(null);
  }, [user]);

  // The privacy page links to a section (`#your-data`, `#delete-account`), which
  // is on screen only once the account is read, too late for the browser's own jump.
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [isAuthenticated, isLoading]);

  if (isLoading) return null;
  if (!isAuthenticated && erasedAfter) return <DeletionAsked erasedAfter={erasedAfter} />;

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
        Wikipedia and official websites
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

      <Paper id="your-data" variant="outlined" sx={{ p: 3, mt: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Your data
        </Typography>
        <Divider sx={{ mb: 2 }} />
        <YourDataSection />
      </Paper>

      <Paper id="delete-account" variant="outlined" sx={{ p: 3, mt: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Delete account
        </Typography>
        <Divider sx={{ mb: 2 }} />
        {/* Another account in this tab starts it anew: no dialog left open names one and acts on the other. */}
        <DeleteAccountSection
          key={user.id} user={user}
          onAsked={(day) => { if (lastHere.current === user.id) setErasedAfter(day); }}
          signedInAgain={signedInAgain} onSignedInAgainSaid={onSignedInAgainSaid}
        />
      </Paper>
    </Container>
  );
}
