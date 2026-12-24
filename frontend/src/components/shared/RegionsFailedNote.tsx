/**
 * The list of world views never came, so the map screen has no region to show:
 * said as a failure, with a way to ask again (#3548).
 */

import { useNavigation } from '../../hooks/useNavigation';
import { ReadFailedNote } from './ReadFailedNote';

export function RegionsFailedNote() {
  const { retryWorldViews } = useNavigation();
  return (
    <ReadFailedNote onRetry={retryWorldViews} sx={{ m: 2 }}>
      The regions did not load. Nothing you marked is lost. Wait a minute, then try again.
    </ReadFailedNote>
  );
}
