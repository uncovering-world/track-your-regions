import { useEffect, useState } from 'react';
import { Alert, Button, Typography } from '@mui/material';
import { ACCOUNT_DELETION_DAYS } from '@tyr/shared/auth';
import type { PublicUser } from '../../api/auth';
import { DeleteAccountDialog } from './DeleteAccountDialog';

/** *Delete account* (#1176): what it does, and the button that asks. */
export function DeleteAccountSection({ user, onAsked, signedInAgain: sentBack, onSignedInAgainSaid }: {
  user: PublicUser;
  /** The account is asked to be deleted, and erased after this moment. */
  onAsked: (erasedAfter: string) => void;
  /** The person comes from their provider's sign-in, made to go on with this (`useSignedInAgain`). */
  signedInAgain: boolean;
  onSignedInAgainSaid: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [signedInAgain] = useState(sentBack);

  // Said once: the browser keeps an entry's state across a reload, when the sign-in is no longer fresh.
  useEffect(() => {
    if (signedInAgain) onSignedInAgainSaid();
  }, [signedInAgain, onSignedInAgainSaid]);

  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Your account is hidden at once and erased for good {ACCOUNT_DELETION_DAYS} days later. Until then you can
        sign in and keep it.
      </Typography>
      {signedInAgain && (
        <Alert severity="info" sx={{ mb: 2 }}>
          You have signed in again. Press “Delete account” to go on.
        </Alert>
      )}
      {/* The focus brings the last section of the page into view for the person sent back to it. */}
      <Button variant="outlined" color="error" size="small" autoFocus={signedInAgain} onClick={() => setOpen(true)}>
        Delete account
      </Button>
      <DeleteAccountDialog user={user} open={open} onClose={() => setOpen(false)} onAsked={onAsked} />
    </>
  );
}
