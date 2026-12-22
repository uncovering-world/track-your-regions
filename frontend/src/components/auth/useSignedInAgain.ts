import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** What the callback says as it sends a person back to *Delete account* (`AuthCallbackHandler`, #1176). */
export interface AccountPageState { signedInAgain?: boolean }

/**
 * Whether the Account page was reached that way, and how it is forgotten once said.
 *
 * Read by the route in the shell and handed to the page: the page is a chunk of
 * its own, and a router import there moves part of the router between the
 * shell's chunks (`docs/tech/performance.md` § The shell's shared code in one chunk).
 */
export function useSignedInAgain(): { signedInAgain: boolean; onSignedInAgainSaid: () => void } {
  const navigate = useNavigate();
  const { pathname, state } = useLocation();
  const onSignedInAgainSaid = useCallback(() => { navigate(pathname, { replace: true, state: null }); }, [navigate, pathname]);
  return { signedInAgain: (state as AccountPageState | null)?.signedInAgain === true, onSignedInAgainSaid };
}
