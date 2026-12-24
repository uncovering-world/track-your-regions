import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { readSignUpLink, signUpFailure } from '../../api/auth';
import { ApiError } from '../../api/fetchUtils';
import { newPasswordProblem } from '../../constants/passwordRules';
import { useAuth } from '../../hooks/useAuth';
import { useStillHere } from '../../hooks/useStillHere';
import { NewPasswordFields } from './NewPasswordFields';
import { SignInDialogs, type SignInDialog } from './SignInDialogs';

type LinkState =
  | { at: 'asking' }
  | { at: 'good'; email: string }
  /** Unknown, expired or used, which the server does not tell apart. */
  | { at: 'dead' }
  /** The link was not asked about: no answer, a spent limit, a fault of the server. */
  | { at: 'unknown'; why: string }
  /** A provider's sign-in made an account for the address since the letter went. */
  | { at: 'taken'; email: string };

/**
 * Where a sign-up letter's link leads (#3408, ADR-0310): the person chooses a
 * name and a password, and only then is there an account. The link goes on
 * working after it is opened, so its token is taken out of the address at once
 * and kept by the page alone.
 */
export function FinishSignUpPage() {
  const { pathname, hash, search } = useLocation();
  const navigate = useNavigate();
  // After the #, which no server is sent. After the ? in the letters that went before (#3408).
  const carried = new URLSearchParams(hash.slice(1) || search).get('token');
  const [token, setToken] = useState(carried);
  // Another letter's link opened over this page changes the address and mounts nothing.
  if (carried && carried !== token) setToken(carried);

  useEffect(() => {
    if (carried) navigate(pathname, { replace: true });
  }, [carried, navigate, pathname]);

  if (!token) {
    return (
      <WayIn title="Open the link in your letter" newLink>
        This page works from the link we sent you. Open it again, or get a new one.
      </WayIn>
    );
  }
  return <SignUpLinkOpened key={token} token={token} />;
}

/** Asks whose the link is, which uses nothing up, so a mail scanner that opens it does nothing. */
function SignUpLinkOpened({ token }: { token: string }) {
  const [link, setLink] = useState<LinkState>({ at: 'asking' });
  const [asked, setAsked] = useState(1);

  useEffect(() => {
    let current = true;
    readSignUpLink(token).then(
      ({ email }) => { if (current) setLink({ at: 'good', email }); },
      (error: unknown) => {
        if (!current) return;
        setLink(error instanceof ApiError && error.status === 400 ? { at: 'dead' } : { at: 'unknown', why: signUpFailure(error) });
      },
    );
    return () => { current = false; };
  }, [token, asked]);

  if (link.at === 'asking') {
    return <Middle><CircularProgress aria-label="Checking the link" /></Middle>;
  }
  if (link.at === 'unknown') {
    return (
      <Middle title="Create your account">
        <Alert severity="error">{link.why}</Alert>
        <Button variant="contained" onClick={() => { setLink({ at: 'asking' }); setAsked(times => times + 1); }}>Try again</Button>
      </Middle>
    );
  }
  if (link.at === 'dead') {
    return (
      <WayIn title="This link no longer works" newLink>
        It has expired or was already used. If you have an account by now, sign in. If not, get a new link.
      </WayIn>
    );
  }
  if (link.at === 'taken') {
    return (
      <WayIn title="You already have an account" email={link.email}>
        It was made with this address since we sent the letter. Sign in the way you made it, such as with Google.
      </WayIn>
    );
  }
  return <SignUpForm token={token} email={link.email} onRefused={(at) => setLink({ at, email: link.email })} />;
}

function SignUpForm({ token, email, onRefused }: { token: string; email: string; onRefused: (why: 'dead' | 'taken') => void }) {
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
      if (refused instanceof ApiError && refused.code === 'SIGN_UP_LINK_DEAD') onRefused('dead');
      else if (refused instanceof ApiError && refused.status === 409) onRefused('taken');
      else setError(signUpFailure(refused));
    }
  };

  return (
    <Middle title="Create your account">
      <form onSubmit={(event) => void send(event)}>
        {user && !sending && (
          <Alert severity="info" sx={{ mb: 2 }}>You are signed in as {user.email ?? user.displayName}. Creating this account signs you out of that one.</Alert>
        )}
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <TextField
          margin="dense" label="Email" type="email" name="email" autoComplete="username" fullWidth
          value={email} slotProps={{ input: { readOnly: true } }}
        />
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

/** What a person whose link makes no account can do: sign in, ask for another link, or go to the map where they are signed in already. */
function WayIn({ title, newLink = false, email, children }: {
  title: string;
  newLink?: boolean;
  /** The address of the account to sign in to, where the page knows it. */
  email?: string;
  children: ReactNode;
}) {
  const { user, isLoading, logout } = useAuth();
  const isAuthenticated = user !== null;
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<SignInDialog | null>(null);
  const [opened, setOpened] = useState(false);
  const show = (next: SignInDialog | null) => { setDialog(next); if (next) setOpened(true); };

  // Signed in from the dialog opened here, the person has nothing left to do on this page.
  useEffect(() => {
    if (isAuthenticated && opened) navigate('/', { replace: true });
  }, [isAuthenticated, opened, navigate]);

  if (user) {
    const holder = user.email ?? user.displayName;
    if (email && user.email !== email) {
      return (
        <Middle title={title}>
          <Typography>You are signed in as {holder}. To use the account of {email}, sign out first.</Typography>
          <Button variant="contained" onClick={() => void logout()}>Sign out</Button>
        </Middle>
      );
    }
    return (
      <Middle title={title}>
        <Typography>You are signed in as {holder}, so there is nothing to do here.</Typography>
        <Button variant="contained" component={RouterLink} to="/">Go to the map</Button>
      </Middle>
    );
  }
  return (
    <Middle title={title}>
      <Typography>{children}</Typography>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" onClick={() => show('login')} disabled={isLoading}>Sign in</Button>
        {newLink && <Button variant="outlined" onClick={() => show('register')} disabled={isLoading}>Get a new link</Button>}
      </Stack>
      <SignInDialogs showing={dialog} onShow={show} />
    </Middle>
  );
}

function Middle({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Box component="main" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', px: 2, py: 4 }}>
      <Stack spacing={2} sx={{ width: '100%', maxWidth: 400, alignItems: title ? 'stretch' : 'center' }}>
        {title && <Typography variant="h5" component="h1">{title}</Typography>}
        {children}
      </Stack>
    </Box>
  );
}
