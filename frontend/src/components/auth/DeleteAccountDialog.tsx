import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography,
} from '@mui/material';
import { ACCOUNT_DELETION_DAYS } from '@tyr/shared/auth';
import type { PublicUser } from '../../api/auth';
import { ApiError } from '../../api/fetchUtils';
import { useAuth } from '../../hooks/useAuth';
import { PasswordField } from '../shared/PasswordField';
import { noteDeletionReturn } from './deletionReturn';
import { ErasureDay } from './ErasureDay';
import { PROVIDER_LABEL, providerSignInUrl, signsInWithProvider } from './providers';
import { YourDataSection } from './YourDataSection';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Why the server did not take the request, and what it is about. */
interface Refusal { about: 'password' | 'sign-in' | 'request'; words: string }

function refusalOf(error: unknown, askedPassword: boolean): Refusal {
  // No sentence of the server's: no answer came back, or something between answered for it.
  if (!(error instanceof ApiError) || error.sentence === undefined) {
    return { about: 'request', words: 'The server could not be reached. Check your connection and try again.' };
  }
  // The server's words for a spent limit are the sign-in's, since it counts both together (`loginLimiter`).
  if (error.status === 429) {
    return { about: 'request', words: 'Too many attempts. Nothing was changed. Try again in 15 minutes.' };
  }
  if (error.status === 401) {
    return askedPassword ? { about: 'password', words: error.sentence } : { about: 'request', words: 'Nothing was changed. Try again.' };
  }
  return { about: error.code === 'RECENT_SIGN_IN_REQUIRED' ? 'sign-in' : 'request', words: error.sentence };
}

interface DeleteAccountDialogProps {
  user: PublicUser;
  open: boolean;
  onClose: () => void;
  /** The account is asked to be deleted, and erased after this moment. */
  onAsked: (erasedAfter: string) => void;
}

/** What deleting the account does and takes, the person's data first, and the proof that they are its owner (#1176, ADR-0282). */
export function DeleteAccountDialog({ open, onClose, ...asked }: DeleteAccountDialogProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open} onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth
      aria-labelledby="delete-account-title" aria-describedby="delete-account-effect"
    >
      {/* Mounted with each opening, so nothing typed or refused outlives a close. */}
      <DeleteAccountForm {...asked} busy={busy} onBusy={setBusy} onCancel={onClose} />
    </Dialog>
  );
}

function DeleteAccountForm({ user, busy, onBusy, onCancel, onAsked }: Omit<DeleteAccountDialogProps, 'open' | 'onClose'> & {
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCancel: () => void;
}) {
  const { deleteAccount } = useAuth();
  const [erasedAfter] = useState(() => new Date(Date.now() + ACCOUNT_DELETION_DAYS * DAY_MS).toISOString());
  const [password, setPassword] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  const provider = signsInWithProvider(user.authProvider) ? user.authProvider : null;
  const signInAgain = refusal?.about === 'sign-in' ? provider : null;

  // The field is closed while the server answers, so it takes the focus only once it is open again.
  const wrongPassword = refusal?.about === 'password';
  useEffect(() => {
    if (wrongPassword && !busy) passwordInput.current?.focus();
  }, [wrongPassword, busy]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setRefusal(null);
    onBusy(true);
    try {
      onAsked(await deleteAccount(provider ? undefined : password));
    } catch (error) {
      setRefusal(refusalOf(error, !provider));
    } finally {
      onBusy(false);
    }
  };

  return (
    <Box component="form" onSubmit={submit} sx={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <DialogTitle id="delete-account-title">Delete your account?</DialogTitle>
      <DialogContent>
        <Typography id="delete-account-effect" variant="body2" sx={{ mb: 1.5, overflowWrap: 'anywhere' }}>
          <strong>{user.email ?? 'Your account'}</strong> is hidden from everybody at once, and you are signed out
          everywhere. It is erased for good after <ErasureDay after={erasedAfter} />. To keep it, sign in before then.
        </Typography>
        <Typography variant="body2" sx={{ mb: 2 }}>
          Your visits, trips, notes and settings are erased with it.
          {user.role !== 'user' && ' What you changed in the catalogue stays, shown as made by “a deleted account”.'}
        </Typography>

        <Typography variant="subtitle2" component="h3" gutterBottom>
          Take your data first
        </Typography>
        <YourDataSection />

        {provider && !signInAgain && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            This account has no password here. You may be asked to sign in with {PROVIDER_LABEL[provider]} again.
          </Typography>
        )}
        {!provider && (
          <PasswordField
            margin="normal"
            label="Your password"
            name="current-password"
            autoComplete="current-password"
            fullWidth
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
            inputRef={passwordInput}
            error={wrongPassword}
            helperText={wrongPassword && <span role="alert">{refusal.words}</span>}
          />
        )}
      </DialogContent>
      {/* Outside the part that scrolls, so a phone shows it without a search. */}
      {refusal && !wrongPassword && (
        <Alert severity={refusal.about === 'sign-in' ? 'info' : 'error'} sx={{ mx: 3 }}>{refusal.words}</Alert>
      )}
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onCancel} disabled={busy}>Cancel</Button>
        {signInAgain ? (
          <Button
            key="sign-in" autoFocus variant="contained"
            onClick={() => { noteDeletionReturn(); window.location.href = providerSignInUrl(signInAgain, user.email); }}
          >
            Sign in with {PROVIDER_LABEL[signInAgain]}
          </Button>
        ) : (
          <Button key="delete" type="submit" variant="contained" color="error" loading={busy} disabled={!provider && password === ''}>
            Delete account
          </Button>
        )}
      </DialogActions>
    </Box>
  );
}
