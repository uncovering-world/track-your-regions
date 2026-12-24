import { useRef, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Box,
  Typography,
  Divider,
  Alert,
  CircularProgress,
  Link,
  Stack,
} from '@mui/material';
import { SIGN_UP_LINK_HOURS } from '@tyr/shared/auth';
import GoogleIcon from '@mui/icons-material/Google';
import AppleIcon from '@mui/icons-material/Apple';
import { useAuth } from '../../hooks/useAuth';
import { getGoogleAuthUrl, getAppleAuthUrl, signUpFailure } from '../../api/auth';

interface RegisterDialogProps {
  open: boolean;
  onClose: () => void;
  onSwitchToLogin: () => void;
}

/**
 * Signing up with an email address asks for the address alone: the letter's
 * link leads to the name and the password (`FinishSignUpPage`, ADR-0310). The
 * server answers the same whether or not the address has an account, and so
 * does this.
 */
export function RegisterDialog({ open, onClose, onSwitchToLogin }: RegisterDialogProps) {
  const { register } = useAuth();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState<'no' | 'once' | 'again'>('no');
  // Which sending this is: closing the dialog ends it, and its answer then says nothing here.
  const attempt = useRef(0);

  const send = async () => {
    const mine = ++attempt.current;
    setError(null);
    setIsLoading(true);
    try {
      await register(email);
      if (attempt.current === mine) setSent(before => (before === 'no' ? 'once' : 'again'));
    } catch (err) {
      if (attempt.current === mine) setError(signUpFailure(err));
    } finally {
      if (attempt.current === mine) setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void send();
  };

  const handleGoogleLogin = () => {
    window.location.href = getGoogleAuthUrl();
  };

  const handleAppleLogin = () => {
    // NOTE: Untested - requires Apple Developer account
    window.location.href = getAppleAuthUrl();
  };

  const handleClose = () => {
    attempt.current += 1;
    setError(null);
    setEmail('');
    setIsLoading(false);
    setSent('no');
    onClose();
  };

  if (sent !== 'no') {
    return (
      <Dialog open={open} onClose={handleClose} maxWidth="xs" fullWidth>
        <DialogTitle>Check your email</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography>
              We sent a letter to <strong>{email}</strong>. Open its link to choose your name and password.
              The link works for {SIGN_UP_LINK_HOURS} hours.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              If it does not come in a few minutes, look in the spam folder or send it again.
            </Typography>
            {error && <Alert severity="error">{error}</Alert>}
            {!error && sent === 'again' && <Alert severity="success">We sent another letter.</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => void send()} loading={isLoading}>Send again</Button>
          <Button variant="contained" onClick={handleClose}>Close</Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="xs" fullWidth>
      <DialogTitle>Sign up</DialogTitle>
      <form onSubmit={handleSubmit}>
        <DialogContent>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}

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
            onChange={(e) => setEmail(e.target.value)}
            disabled={isLoading}
            helperText="We send you a link to finish signing up"
            slotProps={{ htmlInput: { maxLength: 254 } }}
          />

          <Box sx={{ mt: 3, mb: 2 }}>
            <Divider>
              <Typography variant="body2" color="text.secondary">
                or continue with
              </Typography>
            </Divider>
          </Box>

          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button
              variant="outlined"
              fullWidth
              startIcon={<GoogleIcon />}
              onClick={handleGoogleLogin}
              disabled={isLoading}
            >
              Google
            </Button>
            <Button
              variant="outlined"
              fullWidth
              startIcon={<AppleIcon />}
              onClick={handleAppleLogin}
              disabled={isLoading}
              title="TODO: Untested - requires Apple Developer account"
            >
              Apple
            </Button>
          </Box>

          <Box sx={{ mt: 2, textAlign: 'center' }}>
            {/* In a tab of its own, so what is typed here stays. */}
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
              The <Link href="/privacy" target="_blank" rel="noopener">privacy page</Link> says what this site records about you.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Already have an account?{' '}
              <Link
                component="button"
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  handleClose();
                  onSwitchToLogin();
                }}
              >
                Sign in
              </Link>
            </Typography>
          </Box>
        </DialogContent>

        <DialogActions>
          <Button onClick={handleClose} disabled={isLoading}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={isLoading || !email}
          >
            {isLoading ? <CircularProgress size={24} /> : 'Send the link'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
