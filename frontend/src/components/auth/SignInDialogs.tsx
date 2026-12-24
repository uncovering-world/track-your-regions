import { useEffect, useState } from 'react';
import type { DeletionPending } from '../../api/auth';
import { forgetDeletionReturn } from './deletionReturn';
import { ForgotPasswordDialog } from './ForgotPasswordDialog';
import { LoginDialog } from './LoginDialog';
import { RegisterDialog } from './RegisterDialog';

export type SignInDialog = 'login' | 'register' | 'forgot';

/** The dialogs a person signs in, signs up and gets a forgotten password replaced with, and the ways from one to another. */
export function SignInDialogs({ showing, onShow, waiting }: {
  showing: SignInDialog | null;
  onShow: (dialog: SignInDialog | null) => void;
  /** A sign-in already made to an account that waits to be erased, for the first to open on. */
  waiting?: DeletionPending;
}) {
  // The address the sign-in form held as *Forgot password?* was pressed, for as long as that dialog is open.
  const [typed, setTyped] = useState('');
  const leaveForgot = (next: SignInDialog | null) => { setTyped(''); onShow(next); };
  useEffect(() => {
    if (showing) forgetDeletionReturn();
  }, [showing]);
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
