import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Box, CircularProgress, Typography, Alert } from '@mui/material';
import { exchangeAuthCode, type DeletionPending } from '../../api/auth';
import { useAuth } from '../../hooks/useAuth';
import { useStillHere } from '../../hooks/useStillHere';
import { takeDeletionReturn } from './deletionReturn';
import type { AccountPageState } from './useSignedInAgain';
import { SignInDialogs, type SignInDialog } from './SignInDialogs';

/**
 * Hand the token to AuthProvider, whose effects have fired by the time the code is exchanged, so
 * window.handleOAuthResult is there to update React state. Answers whether it took the session.
 */
async function takeSession(accessToken: string): Promise<boolean> {
  const { handleOAuthResult } = window as unknown as { handleOAuthResult?: (token: string) => Promise<boolean> };
  return handleOAuthResult ? handleOAuthResult(accessToken) : false;
}

/**
 * Handles OAuth callback by exchanging the authorization code for tokens.
 * The code exchange sets the refresh token as an httpOnly cookie and returns
 * the access token. Then AuthProvider's handleOAuthResult updates React state.
 * An account that waits to be erased answers no session: the sign-in dialog
 * opens on that (#1176), and closing it leads home.
 *
 * A person who signs in again to delete their account arrives with a session,
 * which AuthProvider renews as the page loads. The exchange waits for that, so
 * the older session's token never replaces the fresh sign-in's.
 *
 * Uses a ref guard to prevent StrictMode's double-effect from consuming the
 * one-time auth code twice (second attempt would 401 and flash an error).
 */
export function AuthCallbackHandler() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isLoading } = useAuth();
  const [waiting, setWaiting] = useState<DeletionPending | null>(null);
  const [signInDialog, setSignInDialog] = useState<SignInDialog>('login');
  const [error, setError] = useState<string | null>(null);
  const exchangeStarted = useRef(false);
  const here = useStillHere();

  useEffect(() => {
    // Guard against StrictMode double-fire — the auth code is one-time-use
    if (isLoading || exchangeStarted.current) return;
    exchangeStarted.current = true;

    const handleCallback = async () => {
      const code = searchParams.get('code');
      const errorParam = searchParams.get('error');
      const toDelete = takeDeletionReturn();

      if (errorParam) {
        setError(decodeURIComponent(errorParam));
        return;
      }

      if (!code) {
        setError('Missing authorization code');
        return;
      }

      try {
        // Exchange the one-time code for tokens (sets refresh cookie)
        const answer = await exchangeAuthCode(code);
        if ('deletionToken' in answer) {
          setWaiting(answer);
          return;
        }

        const signedIn = await takeSession(answer.accessToken);
        // Signed in all the same where the person followed a link meanwhile, and left where they went.
        if (!here.current) return;
        if (signedIn) {
          const again: AccountPageState = { signedInAgain: true };
          navigate(toDelete ? '/account' : '/', { replace: true, state: toDelete ? again : null });
          return;
        }

        // Fallback: cookie is set, reload to let AuthProvider pick up session
        window.location.replace('/');
      } catch (err) {
        console.error('Auth callback error:', err);
        setError('Authentication failed. Please try again.');
      }
    };

    handleCallback();
  }, [searchParams, navigate, isLoading, here]);

  if (waiting) {
    return (
      <SignInDialogs
        showing={signInDialog} waiting={waiting}
        onShow={(dialog) => { if (dialog) setSignInDialog(dialog); else navigate('/', { replace: true }); }}
      />
    );
  }

  if (error) {
    return (
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '50vh',
          gap: 2,
        }}
      >
        <Alert severity="error" sx={{ maxWidth: 400 }}>
          {error}
        </Alert>
        <Typography variant="body2" color="text.secondary">
          <a href="/">Return to home</a>
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '50vh',
        gap: 2,
      }}
    >
      <CircularProgress />
      <Typography>Completing sign in...</Typography>
    </Box>
  );
}
