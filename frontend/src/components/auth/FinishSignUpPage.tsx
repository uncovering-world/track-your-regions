import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { Alert, Button, TextField } from '@mui/material';
import { authFailure, readSignUpLink } from '../../api/auth';
import { ApiError } from '../../api/fetchUtils';
import { newPasswordProblem } from '../../constants/passwordRules';
import { useAuth } from '../../hooks/useAuth';
import { useStillHere } from '../../hooks/useStillHere';
import { LetterLink, LinkEmail, Middle, WayIn, type OpenedLink } from './LetterLink';
import { NewPasswordFields } from './NewPasswordFields';

/**
 * Where a sign-up letter's link leads (#3408, ADR-0310): the person chooses a
 * name and a password, and only then is there an account.
 */
export function FinishSignUpPage() {
  return (
    <LetterLink
      title="Create your account" read={readSignUpLink} another="register"
      dead="It has expired or was already used. If you have an account by now, sign in. If not, get a new link."
    >
      {(link) => <SignUpForm {...link} />}
    </LetterLink>
  );
}

function SignUpForm({ token, email, onDead }: OpenedLink) {
  // The page's load asks whether this browser holds a session. A sign-up finished before that is
  // answered would lose its own to the older one, so the button waits.
  const { finishSignUp, isLoading, user } = useAuth();
  const navigate = useNavigate();
  const here = useStillHere();
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // A provider's sign-in made an account for the address since the letter went.
  const [taken, setTaken] = useState(false);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const problem = newPasswordProblem(password, confirmation);
    setError(problem);
    if (problem) return;
    setSending(true);
    try {
      await finishSignUp({ token, displayName, password });
      // Signed in all the same where the person followed a link meanwhile, and left where they went.
      if (here.current) navigate('/', { replace: true });
    } catch (refused) {
      setSending(false);
      if (refused instanceof ApiError && refused.code === 'SIGN_UP_LINK_DEAD') onDead();
      else if (refused instanceof ApiError && refused.status === 409) setTaken(true);
      else setError(authFailure(refused));
    }
  };

  if (taken) {
    return (
      <WayIn title="You already have an account" email={email}>
        It was made with this address since we sent the letter. Sign in the way you made it, such as with Google.
      </WayIn>
    );
  }
  return (
    <Middle title="Create your account" fieldTakesFocus>
      <form onSubmit={(event) => void send(event)}>
        {user && !sending && (
          <Alert severity="info" sx={{ mb: 2 }}>You are signed in as {user.email ?? user.displayName}. Creating this account signs you out of that one.</Alert>
        )}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <LinkEmail email={email} />
        <TextField
          autoFocus margin="dense" label="Display name" name="name" autoComplete="nickname" fullWidth required
          value={displayName} onChange={(e) => setDisplayName(e.target.value)} disabled={sending}
          slotProps={{ htmlInput: { maxLength: 255 } }}
        />
        <NewPasswordFields
          label="Password" password={password} confirmation={confirmation}
          onPassword={setPassword} onConfirmation={setConfirmation} disabled={sending}
        />
        <Button
          type="submit" variant="contained" fullWidth sx={{ mt: 2 }} loading={sending}
          disabled={isLoading || !displayName.trim() || !password || !confirmation}
        >
          Create account
        </Button>
      </form>
    </Middle>
  );
}
