import { useState } from 'react';
import type { DeletionPending } from '../../api/auth';
import { ForgotPasswordDialog } from './ForgotPasswordDialog';
import { LoginDialog } from './LoginDialog';
import { RegisterDialog } from './RegisterDialog';
import type { SignInDialog } from './SignInDialogs';

/** The three dialogs of `SignInDialogs`, as code of their own: who is signed in, or only looks around, never loads them. */
export function SignInWindows({ showing, onShow, waiting }: {
  showing: SignInDialog | null;
  onShow: (dialog: SignInDialog | null) => void;
  waiting?: DeletionPending;
}) {
  // The address the sign-in form held as *Forgot password?* was pressed, for as long as that dialog is open.
  const [typed, setTyped] = useState('');
  const leaveForgot = (next: SignInDialog | null) => { setTyped(''); onShow(next); };
  return (
    <>
      <LoginDialog
        open={showing === 'login'}
        waiting={waiting}
        onClose={() => onShow(null)}
        onSwitchToRegister={() => onShow('register')}
        onForgotPassword={(email) => { setTyped(email); onShow('forgot'); }}
      />
      <RegisterDialog
        open={showing === 'register'}
        onClose={() => onShow(null)}
        onSwitchToLogin={() => onShow('login')}
      />
      <ForgotPasswordDialog
        open={showing === 'forgot'}
        email={typed}
        onClose={() => leaveForgot(null)}
        onSwitchToLogin={() => leaveForgot('login')}
      />
    </>
  );
}
