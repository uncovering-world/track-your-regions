import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  Alert, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography,
} from '@mui/material';
import { inHours } from '@tyr/shared/auth';
import { authFailure } from '../../api/auth';

/**
 * Asks for an address and has a letter sent to it, then says where the letter
 * went and offers to send it again. The server answers the same whether or not
 * the address has an account, and so does this.
 */
export function LetterDialog({ open, title, hint, ask, linkTo, hours, email: carried = '', onClose, children }: {
  open: boolean;
  title: string;
  /** Under the address: what the letter brings. */
  hint: string;
  ask: (email: string) => Promise<void>;
  /** What the letter's link is opened for: "Open its link to …". */
  linkTo: string;
  /** How long the link works. */
  hours: number;
  /** The address typed before the dialog opened. */
  email?: string;
  onClose: () => void;
  /** What stands under the address: the other ways on, held while a letter is being sent. `leave` empties the form as closing it does. */
  children: (state: { busy: boolean; leave: () => void }) => ReactNode;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<'no' | 'once' | 'again'>('no');
  // Which sending this is: closing the dialog ends it, and its answer then says nothing here.
  const attempt = useRef(0);
  const email = typed ?? carried;

  const send = async () => {
    const mine = ++attempt.current;
    setError(null);
    setBusy(true);
    try {
      await ask(email);
      if (attempt.current === mine) setSent(before => (before === 'no' ? 'once' : 'again'));
    } catch (err) {
      if (attempt.current === mine) setError(authFailure(err));
    } finally {
      if (attempt.current === mine) setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send();
  };

  const leave = () => {
    attempt.current += 1;
    setError(null);
    setTyped(null);
    setBusy(false);
    setSent('no');
  };
  const close = () => { leave(); onClose(); };

  if (sent !== 'no') {
    return (
      <Dialog open={open} onClose={close} maxWidth="xs" fullWidth>
        <DialogTitle>Check your email</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography>
              We sent a letter to <strong>{email}</strong>. Open its link to {linkTo}. The link works for {inHours(hours)}.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              If it does not come in a few minutes, look in the spam folder or send it again.
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
            {!error && sent === 'again' && <Alert severity="success">We sent another letter.</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => void send()} loading={busy}>Send again</Button>
          <Button variant="contained" onClick={close}>Close</Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onClose={close} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <form onSubmit={submit}>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <TextField
            autoFocus
            margin="dense"
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            fullWidth
            required
            value={email}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy}
            helperText={hint}
            slotProps={{ htmlInput: { maxLength: 254 } }}
          />
          {children({ busy, leave })}
        </DialogContent>
        <DialogActions>
          <Button onClick={close} disabled={busy}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={busy || !email}>
            {busy ? <CircularProgress size={24} /> : 'Send the link'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
