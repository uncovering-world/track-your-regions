import { useEffect } from 'react';
import type { DeletionPending } from '../../api/auth';
import { forgetDeletionReturn } from './deletionReturn';
import { LoginDialog } from './LoginDialog';
import { RegisterDialog } from './RegisterDialog';

export type SignInDialog = 'login' | 'register';

/** The two dialogs a person signs in and signs up with, and the way from one to the other. */
export function SignInDialogs({ showing, onShow, waiting }: {
  showing: SignInDialog | null;
  onShow: (dialog: SignInDialog | null) => void;
  /** A sign-in already made to an account that waits to be erased, for the first to open on. */
  waiting?: DeletionPending;
}) {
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
      />
      <RegisterDialog
        open={showing === 'register'}
        onClose={() => onShow(null)}
        onSwitchToLogin={() => onShow('login')}
      />
    </>
  );
}
