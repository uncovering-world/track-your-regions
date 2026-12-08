import { useEffect } from 'react';
import { matchMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { queryKeys } from '../../api/queryKeys';
import { EditRefusedSnackbar } from './EditRefusedSnackbar';
import { clearRefusedVisit, useRefusedVisit } from './visitRefusals';

/**
 * Says why the signed-in traveller's last tick or untick did not happen
 * (#2856), on every screen that ticks: mounted once in the shell. It stays
 * until it is dismissed or the next visit write starts, whichever control
 * makes it, since that write answers the click it was about.
 */
export function VisitRefusedSnackbar() {
  const { user } = useAuth();
  const client = useQueryClient();
  const refused = useRefusedVisit(user?.id);
  useEffect(() => {
    if (!refused) return undefined;
    return client.getMutationCache().subscribe(({ type, mutation }) => {
      if (type === 'added' && matchMutation({ mutationKey: queryKeys.visited.write }, mutation)) clearRefusedVisit();
    });
  }, [client, refused]);
  return <EditRefusedSnackbar error={refused} onClose={clearRefusedVisit} />;
}
