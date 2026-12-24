import { Box, Link } from '@mui/material';
import { PASSWORD_RESET_LINK_HOURS } from '@tyr/shared/auth';
import { forgotPassword } from '../../api/auth';
import { useAuth } from '../../hooks/useAuth';
import { LetterDialog } from './LetterDialog';

/** Asks for the address of an account whose password is forgotten; the letter's link leads to choosing another (`ResetPasswordPage`, #640). */
export function ForgotPasswordDialog({ open, email, onClose, onSwitchToLogin }: {
  open: boolean;
  /** What was typed into the sign-in form. */
  email: string;
  onClose: () => void;
  onSwitchToLogin: () => void;
}) {
  const { isAuthenticated } = useAuth();
  return (
    <LetterDialog
      open={open} title="Forgot your password?" hint="We send you a link to choose a new one"
      ask={forgotPassword} linkTo="choose a new password" hours={PASSWORD_RESET_LINK_HOURS} email={email} onClose={onClose}
    >
      {/* A person who is signed in opens this from a dead link, and has no sign-in to go back to. */}
      {({ leave }) => !isAuthenticated && (
        <Box sx={{ mt: 2, textAlign: 'center' }}>
          <Link component="button" type="button" variant="body2" onClick={() => { leave(); onSwitchToLogin(); }}>
            Back to sign in
          </Link>
        </Box>
      )}
    </LetterDialog>
  );
}
