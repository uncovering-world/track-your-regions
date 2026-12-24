import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Typography,
} from '@mui/material';
import { useAuth } from '../../hooks/useAuth';
import { newPasswordProblem } from '../../constants/passwordRules';
import { PasswordField } from '../shared/PasswordField';
import { NewPasswordFields } from './NewPasswordFields';

/**
 * The change-password form of a local account.
 *
 * Two things the server owns and this form does not restate: whether the
 * current password is right, and whether the new one has been breached. Both
 * come back as sentences, and both are rendered as they arrive — a form that
 * paraphrases "this password has appeared in 41,203 data breaches" loses the
 * number that makes it convincing.
 *
 * What the form *does* own is the checks a round trip should not be spent on:
 * the two new fields disagreeing, and a password outside the schema's bounds
 * (`newPasswordProblem`).
 */
export function ChangePasswordForm() {
  const { changePassword } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const problem = newPasswordProblem(newPassword, confirmPassword);
    if (problem) {
      setError(problem);
      return;
    }

    setIsSubmitting(true);
    try {
      const message = await changePassword({ currentPassword, newPassword });
      // The server's message names the consequence (other devices signed out),
      // so it is shown as it arrives rather than summarised here.
      setSuccess(message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password change failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const canSubmit =
    !isSubmitting && currentPassword !== '' && newPassword !== '' && confirmPassword !== '';

  return (
    <form onSubmit={handleSubmit}>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {success && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {success}
        </Alert>
      )}

      <PasswordField
        margin="dense"
        label="Current password"
        name="current-password"
        autoComplete="current-password"
        fullWidth
        required
        value={currentPassword}
        onChange={(e) => setCurrentPassword(e.target.value)}
        disabled={isSubmitting}
      />
      <NewPasswordFields
        label="New password"
        password={newPassword}
        confirmation={confirmPassword}
        onPassword={setNewPassword}
        onConfirmation={setConfirmPassword}
        disabled={isSubmitting}
      />

      <Box sx={{ mt: 2, display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Button type="submit" variant="contained" disabled={!canSubmit}>
          {isSubmitting ? <CircularProgress size={24} /> : 'Change password'}
        </Button>
        <Typography variant="body2" color="text.secondary">
          Changing your password signs you out everywhere else. This session stays open.
        </Typography>
      </Box>
    </form>
  );
}
