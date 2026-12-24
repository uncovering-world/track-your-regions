import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router';
import { Alert, Box, Button, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import { authFailure } from '../../api/auth';
import { ApiError } from '../../api/fetchUtils';
import { useAuth } from '../../hooks/useAuth';
import { takeFocus } from '../../utils/takeFocus';
import { SignInDialogs, type SignInDialog } from './SignInDialogs';

type LinkState =
  | { at: 'asking' }
  | { at: 'good'; email: string }
  /** Unknown, expired or used, which the server does not tell apart. */
  | { at: 'dead' }
  /** The link was not asked about: no answer, a spent limit, a fault of the server. */
  | { at: 'unknown'; why: string };

/** A link that works: whose it is, its token to send with the form, and what to call where the server finds it dead since. */
export interface OpenedLink { token: string; email: string; onDead: () => void }

interface LetterLinkProps {
  /** The page's heading, once the link is asked about. */
  title: string;
  /** Asks whose the link is. It uses nothing up, so a mail scanner that opens the link does nothing. */
  read: (token: string) => Promise<{ email: string }>;
  /** The dialog that has another letter sent. */
  another: SignInDialog;
  /** What a person whose link is dead reads. */
  dead: string;
  /** The form a working link leads to. */
  children: (link: OpenedLink) => ReactNode;
}

/**
 * The page a letter's link leads to (#3408, #640). The link goes on working
 * after it is opened, so its token is taken out of the address at once and kept
 * by the page alone.
 */
export function LetterLink(props: LetterLinkProps) {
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
      <WayIn title="Open the link in your letter" another={props.another}>
        This page works from the link we sent you. Open it again, or get a new one.
      </WayIn>
    );
  }
  return <AskedLink key={token} token={token} {...props} />;
}

function AskedLink({ token, title, read, another, dead, children }: LetterLinkProps & { token: string }) {
  const [link, setLink] = useState<LinkState>({ at: 'asking' });
  const [asked, setAsked] = useState(1);

  useEffect(() => {
    let current = true;
    read(token).then(
      ({ email }) => { if (current) setLink({ at: 'good', email }); },
      (error: unknown) => {
        if (!current) return;
        setLink(error instanceof ApiError && error.status === 400 ? { at: 'dead' } : { at: 'unknown', why: authFailure(error) });
      },
    );
    return () => { current = false; };
  }, [read, token, asked]);

  if (link.at === 'asking') {
    return <Middle><CircularProgress aria-label="Checking the link" /></Middle>;
  }
  if (link.at === 'unknown') {
    return (
      <Middle title={title}>
        <Alert severity="error">{link.why}</Alert>
        <Button variant="contained" onClick={() => { setLink({ at: 'asking' }); setAsked(times => times + 1); }}>Try again</Button>
      </Middle>
    );
  }
  if (link.at === 'dead') return <WayIn title="This link no longer works" another={another}>{dead}</WayIn>;
  return children({ token, email: link.email, onDead: () => setLink({ at: 'dead' }) });
}

/** What a person whose link has nothing left to do can do: sign in, ask for another link, or go to the map where they are signed in already. */
export function WayIn({ title, another, email, children }: {
  title: string;
  /** The dialog that has another letter sent, where one would help. */
  another?: SignInDialog;
  /** The address of the account to sign in to, where the page knows it. */
  email?: string;
  children: ReactNode;
}) {
  const { user, isLoading, logout } = useAuth();
  const isAuthenticated = user !== null;
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<SignInDialog | null>(null);
  const [opened, setOpened] = useState(false);
  const show = (next: SignInDialog | null) => { setDialog(next); if (next && !user) setOpened(true); };

  // Signed in from the dialog opened here, the person has nothing left to do on this page.
  useEffect(() => {
    if (isAuthenticated && opened) navigate('/', { replace: true });
  }, [isAuthenticated, opened, navigate]);

  if (user) {
    const holder = user.email ?? user.displayName;
    if (email && user.email !== email) {
      return (
        <Middle key="another" title={title} text={<>You are signed in as {holder}. To use the account of {email}, sign out first.</>}>
          <Button variant="contained" onClick={() => void logout()}>Sign out</Button>
        </Middle>
      );
    }
    return (
      <Middle
        key="in" title={title}
        // A session does not say the password, so a new one can still be needed (#640).
        text={<>You are signed in as {holder}{another === 'forgot' ? '. If you still need a new password, get a new link.' : ', so there is nothing to do here.'}</>}
      >
        <Stack direction="row" spacing={1}>
          <Button variant="contained" component={RouterLink} to="/">Go to the map</Button>
          {another === 'forgot' && <Button variant="outlined" onClick={() => show('forgot')}>Get a new link</Button>}
        </Stack>
        <SignInDialogs showing={dialog} onShow={show} />
      </Middle>
    );
  }
  return (
    <Middle key="out" title={title} text={children}>
      <Stack direction="row" spacing={1}>
        <Button variant="contained" onClick={() => show('login')} disabled={isLoading}>Sign in</Button>
        {another && <Button variant="outlined" onClick={() => show(another)} disabled={isLoading}>Get a new link</Button>}
      </Stack>
      <SignInDialogs showing={dialog} onShow={show} />
    </Middle>
  );
}

/** The address the link was sent to, in the form it leads to: read alone, and what a password manager stores the new password under. */
export function LinkEmail({ email }: { email: string }) {
  return (
    <TextField
      margin="dense" label="Email" type="email" name="email" autoComplete="username" fullWidth
      value={email} slotProps={{ input: { readOnly: true } }}
    />
  );
}

/**
 * The layout of such a page. The heading takes the focus as it appears, with
 * `text`, the words under it, read after it: what the person pressed before is
 * gone from the page.
 */
export function Middle({ title, text, fieldTakesFocus = false, children }: {
  title?: string;
  text?: ReactNode;
  /** A field below has `autoFocus`, and the heading leaves the focus to it. */
  fieldTakesFocus?: boolean;
  children: ReactNode;
}) {
  const textId = useId();
  return (
    <Box component="main" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', px: 2, py: 4 }}>
      <Stack spacing={2} sx={{ width: '100%', maxWidth: 400, alignItems: title ? 'stretch' : 'center' }}>
        {title && (
          <Typography
            key={title} variant="h5" component="h1" tabIndex={-1}
            ref={fieldTakesFocus ? undefined : takeFocus}
            aria-describedby={text ? textId : undefined} sx={{ outline: 'none' }}
          >
            {title}
          </Typography>
        )}
        {text && <Typography id={textId}>{text}</Typography>}
        {children}
      </Stack>
    </Box>
  );
}
