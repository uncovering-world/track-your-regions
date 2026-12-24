import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, PASSWORDS_DIFFER } from '../../constants/passwordRules';
import { PasswordField } from '../shared/PasswordField';

/**
 * A password a person chooses and types a second time, for the two forms that
 * set one. The form asks `newPasswordProblem` before it sends anything.
 */
export function NewPasswordFields({ label, password, confirmation, onPassword, onConfirmation, disabled }: {
  label: 'Password' | 'New password';
  password: string;
  confirmation: string;
  onPassword: (password: string) => void;
  onConfirmation: (confirmation: string) => void;
  disabled: boolean;
}) {
  const differ = confirmation !== '' && password !== confirmation;
  return (
    <>
      <PasswordField
        margin="dense"
        label={label}
        name="new-password"
        autoComplete="new-password"
        fullWidth
        required
        value={password}
        onChange={(e) => onPassword(e.target.value)}
        disabled={disabled}
        helperText={`Between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`}
      />
      <PasswordField
        margin="dense"
        label={`Confirm ${label.toLowerCase()}`}
        name="confirm-new-password"
        autoComplete="new-password"
        fullWidth
        required
        value={confirmation}
        onChange={(e) => onConfirmation(e.target.value)}
        disabled={disabled}
        error={differ}
        helperText={differ ? PASSWORDS_DIFFER : ''}
      />
    </>
  );
}
