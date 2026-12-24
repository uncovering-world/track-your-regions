/**
 * What the Region Assignment panel says of a world view whose regions changed
 * and whose places are not placed again yet (#494, ADR-0323): that it happens
 * by itself, and what it waits for. A region nobody computes holds its world
 * view back until somebody does, and this is where an admin reads which.
 */

import { Alert, AlertTitle } from '@mui/material';
import type { PlacementWait } from '../../api/admin';

/** What the regions without an outline ask for, the first few by name and the rest as a count. */
function outlineWords({ regionsWithoutOutline: total, regionNames }: PlacementWait): string[] {
  const rest = total - regionNames.length;
  const names = regionNames.join(', ') + (rest > 0 ? ` and ${rest.toLocaleString()} more` : '');
  if (total === 1) {
    return [`1 region has no outline yet: ${names}. Compute it in the world view editor, and placing starts by itself.`,
      'Starting it now takes the places off its list.'];
  }
  return [`${total.toLocaleString()} regions have no outline yet: ${names}. Compute them in the world view editor, and placing starts by itself.`,
    'Starting it now takes the places off their lists.'];
}

/** What each reason says, and what happens next. */
function waitWords(wait: PlacementWait): string[] {
  switch (wait.reason) {
    case 'computing':
      return ['The outlines of its regions are being computed, or wait for their turn.', 'Placing starts by itself once they are done.',
        'Starting it now takes the places of a region without an outline off its list.'];
    case 'outlines':
      return outlineWords(wait);
    case 'empty':
      return ['None of its regions has an outline yet. Compute them in the world view editor, and placing starts by itself.',
        'Starting it now empties the lists of its regions.'];
    case 'editing':
      return ['Its regions changed less than 2 minutes ago.', 'Placing starts by itself a few minutes after the last change.'];
    case 'due':
      return ['Its regions changed.', 'Placing starts by itself within 5 minutes.'];
  }
}

/** What a start from the panel would meet with regions that have no outline, so their lists would lose places. */
const TAKES_PLACES_OFF: ReadonlySet<PlacementWait['reason']> = new Set(['computing', 'outlines', 'empty']);

export function AssignmentWaitNotice({ wait }: { wait: PlacementWait }) {
  return (
    <Alert severity={TAKES_PLACES_OFF.has(wait.reason) ? 'warning' : 'info'} sx={{ mt: 2 }}>
      <AlertTitle>The places of this world view wait to be placed again</AlertTitle>
      {waitWords(wait).join(' ')}
    </Alert>
  );
}
