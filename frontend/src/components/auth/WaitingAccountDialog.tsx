import { useState, type ReactNode } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { eraseAccount, type DeletionPending } from '../../api/auth';
import { ApiError } from '../../api/fetchUtils';
import { useAuth } from '../../hooks/useAuth';
import { ErasureDay } from './ErasureDay';

type Step = 'choice' | 'erase' | 'erased';

const TITLE: Record<Step, string> = {
  choice: 'Keep your account?',
  erase: 'Erase your account now?',
  erased: 'Your account is erased',
};

const takeFocus = (element: HTMLElement | null) => { element?.focus(); };

/**
 * What a right sign-in to an account that waits to be erased opens, whichever
 * way it was made (#1176, ADR-0282): keep the account, or erase it now, which
 * is asked once more. The one-time token stays in this component's props: a
 * close, a reload or a use of it sends the person back to sign in.
 */
export function WaitingAccountDialog({ waiting, onSignInAgain, onClose }: {
  waiting: DeletionPending;
  /** The token answers no more: why, for the sign-in form to say. */
  onSignInAgain: (why: string) => void;
  onClose: () => void;
}) {
  const { cancelDeletion } = useAuth();
  const [step, setStep] = useState<Step>('choice');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const go = (next: Step) => { setFailure(null); setStep(next); };

  const answer = async (act: (deletionToken: string) => Promise<void>, done: () => void) => {
    setFailure(null);
    setBusy(true);
    try {
      await act(waiting.deletionToken);
      done();
    } catch (error) {
      // The server's own refusal has used the token up, or found it used or expired. A
      // spent limit and an answer that never came have not, so the choice stands.
      if (error instanceof ApiError && error.status === 429) {
        setFailure('Too many attempts. Try again in a minute.');
      } else if (error instanceof ApiError && error.sentence !== undefined) {
        onSignInAgain(error.sentence);
      } else {
        setFailure('The server could not be reached. Check your connection and try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const body: Record<Step, ReactNode> = {
    choice: (
      <>
        This account is set to be deleted, and nobody else can see it. It is erased for good
        after <ErasureDay after={waiting.erasedAfter} />.
      </>
    ),
    erase: 'Your visits, trips, notes and settings are erased at once. Nothing brings them back.',
    erased: 'Your visits, trips, notes and settings are gone with it. You can sign up again with the same email address.',
  };

  const actions: Record<Step, ReactNode> = {
    choice: (
      <>
        <Button variant="contained" loading={busy} onClick={() => void answer(cancelDeletion, onClose)}>
          Keep my account
        </Button>
        <Button color="error" onClick={() => go('erase')} disabled={busy}>Erase it now</Button>
        <Button onClick={onClose} disabled={busy} sx={{ mr: { sm: 'auto' } }}>Close</Button>
      </>
    ),
    erase: (
      <>
        <Button variant="contained" color="error" loading={busy} onClick={() => void answer(eraseAccount, () => go('erased'))}>
          Erase my account
        </Button>
        <Button onClick={() => go('choice')} disabled={busy}>Back</Button>
      </>
    ),
    erased: <Button variant="contained" onClick={onClose}>Close</Button>,
  };

  return (
    <Dialog
      open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth
      aria-labelledby="waiting-account-title" aria-describedby="waiting-account-body"
    >
      {/* Each step's title takes the focus the pressed button leaves with it, and is read with the text under it. */}
      <DialogTitle
        key={step} id="waiting-account-title" aria-describedby="waiting-account-body" sx={{ outline: 'none' }}
        tabIndex={-1} ref={takeFocus}
      >
        {TITLE[step]}
      </DialogTitle>
      <DialogContent>
        <Typography id="waiting-account-body" variant="body2">{body[step]}</Typography>
        {failure && <Alert severity="error" sx={{ mt: 2 }}>{failure}</Alert>}
      </DialogContent>
      {/* The answer put forward comes first: at the end of the row, and on a phone, where three do not fit one, on top. */}
      <DialogActions
        disableSpacing
        sx={{
          px: 3, py: 2, gap: 1, alignItems: { xs: 'stretch', sm: 'center' }, justifyContent: 'flex-start',
          flexDirection: { xs: 'column', sm: 'row-reverse' },
        }}
      >
        {actions[step]}
      </DialogActions>
    </Dialog>
  );
}
