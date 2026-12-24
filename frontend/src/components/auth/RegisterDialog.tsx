import { Box, Button, Divider, Link, Typography } from '@mui/material';
import { SIGN_UP_LINK_HOURS } from '@tyr/shared/auth';
import GoogleIcon from '@mui/icons-material/Google';
import AppleIcon from '@mui/icons-material/Apple';
import { useAuth } from '../../hooks/useAuth';
import { getGoogleAuthUrl, getAppleAuthUrl } from '../../api/auth';
import { LetterDialog } from './LetterDialog';

interface RegisterDialogProps {
  open: boolean;
  onClose: () => void;
  onSwitchToLogin: () => void;
}

/**
 * Signing up with an email address asks for the address alone: the letter's
 * link leads to the name and the password (`FinishSignUpPage`, ADR-0310).
 */
export function RegisterDialog({ open, onClose, onSwitchToLogin }: RegisterDialogProps) {
  const { register } = useAuth();

  const handleGoogleLogin = () => {
    window.location.href = getGoogleAuthUrl();
  };

  const handleAppleLogin = () => {
    // NOTE: Untested - requires Apple Developer account
    window.location.href = getAppleAuthUrl();
  };

  return (
    <LetterDialog
      open={open} title="Sign up" hint="We send you a link to finish signing up"
      ask={register} linkTo="choose your name and password" hours={SIGN_UP_LINK_HOURS} onClose={onClose}
    >
      {({ busy, leave }) => (
        <>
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
              disabled={busy}
            >
              Google
            </Button>
            <Button
              variant="outlined"
              fullWidth
              startIcon={<AppleIcon />}
              onClick={handleAppleLogin}
              disabled={busy}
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
              <Link component="button" type="button" onClick={() => { leave(); onSwitchToLogin(); }}>
                Sign in
              </Link>
            </Typography>
          </Box>
        </>
      )}
    </LetterDialog>
  );
}
