import { useEffect, useState } from 'react';
import type { DeletionPending } from '../../api/auth';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import { forgetDeletionReturn } from './deletionReturn';

const SignInWindows = lazyChunk(() => import('./SignInWindows').then(m => ({ default: m.SignInWindows })));

export type SignInDialog = 'login' | 'register' | 'forgot';

/**
 * The dialogs a person signs in, signs up and gets a forgotten password replaced with, and the ways from one to
 * another. Their code comes with the first press, and they stay from then on, so that the last one fades as it closes.
 */
export function SignInDialogs({ showing, onShow, waiting }: {
  showing: SignInDialog | null;
  onShow: (dialog: SignInDialog | null) => void;
  /** A sign-in already made to an account that waits to be erased, for the first to open on. */
  waiting?: DeletionPending;
}) {
  const [isAsked, setIsAsked] = useState(false);
  if (showing && !isAsked) setIsAsked(true);
  useEffect(() => {
    if (showing) forgetDeletionReturn();
  }, [showing]);
  return isAsked && <ChunkBoundary><SignInWindows showing={showing} onShow={onShow} waiting={waiting} /></ChunkBoundary>;
}
