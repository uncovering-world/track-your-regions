import { useState, type FormEvent } from 'react';
import { Link as RouterLink } from 'react-router';
import { Alert, Button, Stack } from '@mui/material';
import { authFailure, readPasswordResetLink } from '../../api/auth';
import { ApiError } from '../../api/fetchUtils';
import { newPasswordProblem } from '../../constants/passwordRules';
import { useAuth } from '../../hooks/useAuth';
import { LetterLink, LinkEmail, Middle, WayIn, type OpenedLink } from './LetterLink';
import { NewPasswordFields } from './NewPasswordFields';

/** Where the link of a letter about a forgotten password leads (#640): the person chooses another, and signs in with it. */
export function ResetPasswordPage() {
  return (
    <LetterLink
      title="Choose a new password" read={readPasswordResetLink} another="forgot"
      dead="It has expired or was already used. If you have a new password by now, sign in with it. If not, get a new link."
    >
      {(link) => <ResetForm {...link} />}
    </LetterLink>
  );
}

function ResetForm({ token, email, onDead }: OpenedLink) {
  // The button waits for the page's load to say whose session this browser holds, since the reset may end it.
  const { user, isLoading, logout, resetPassword } = useAuth();
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Once the password is changed: whether the browser was in another account as it was sent, and still is.
  const [changed, setChanged] = useState<'here' | 'beside another' | null>(null);
  // Whoever signs in on this page from here on does so with its own dialog, and goes home by it.
  if (changed === 'beside another' && !user) setChanged('here');
  const holder = user && (user.email ?? user.displayName);
  const sameAccount = user?.email === email;

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const problem = newPasswordProblem(password, confirmation);
    setError(problem);
    if (problem) return;
    setSending(true);
    try {
      await resetPassword({ token, password }, email);
      setChanged(user && !sameAccount ? 'beside another' : 'here');
    } catch (refused) {
      setSending(false);
      if (refused instanceof ApiError && refused.code === 'PASSWORD_RESET_LINK_DEAD') onDead();
      else setError(authFailure(refused));
    }
  };

  if (changed === 'beside another') {
    return (
      <Middle title="The password is changed" text={<>{email} is signed out on every device. You are still signed in here as {holder}.</>}>
        <Stack direction="row" spacing={1}>
          <Button variant="contained" component={RouterLink} to="/">Go to the map</Button>
          <Button variant="outlined" onClick={() => void logout()}>Sign out</Button>
        </Stack>
      </Middle>
    );
  }
  if (changed) {
    return (
      <WayIn title="Your password is changed">
        You are signed out on every device. Sign in with your new password.
      </WayIn>
    );
  }
  return (
    <Middle title="Choose a new password">
      <form onSubmit={(event) => void send(event)}>
        {user && (
          <Alert severity="info" sx={{ mb: 2 }}>
            You are signed in as {holder}. {sameAccount
              ? 'Changing the password signs you out here too.'
              : `You stay signed in, and the new password is for ${email}.`}
          </Alert>
        )}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <LinkEmail email={email} />
        <NewPasswordFields
          label="New password" password={password} confirmation={confirmation}
          onPassword={setPassword} onConfirmation={setConfirmation} disabled={sending}
        />
        <Button
          type="submit" variant="contained" fullWidth sx={{ mt: 2 }} loading={sending}
          disabled={isLoading || !password || !confirmation}
        >
          Change password
        </Button>
      </form>
    </Middle>
  );
}
