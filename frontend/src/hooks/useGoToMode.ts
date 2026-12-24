import { useCallback } from 'react';
import type { AppMode } from '../utils/appUrl';
import { useAppAddress } from './useAppAddress';
import { useNavigation } from './useNavigation';

/** Goes to the map or to Discover, taking the place on screen along. */
export function useGoToMode(): (mode: AppMode) => void {
  const { address, go } = useAppAddress();
  const { selectedWorldView } = useNavigation();

  // The place carries over between the two views: the world view and the region
  // stay, and so does an open card — Discover finds its kind from the
  // object. Asked of `go` rather than built from this render's `address`, which
  // can be one write behind it (see `GoTarget`) — the failure that costs is a
  // click landing just after the root named its world view, which would carry
  // over no place at all. Off the map (the review queue, the account page) there
  // is no address to carry, so the world view comes from the selection instead:
  // a bare `/` would read as the default world view, which is not the one on
  // screen.
  return useCallback((nextMode: AppMode) => {
    if (address === null) {
      go({
        mode: nextMode,
        worldViewId: selectedWorldView && !selectedWorldView.isDefault ? selectedWorldView.id : null,
        regionId: null,
        experienceId: null,
        pointId: null,
        kindId: null,
      });
      return;
    }
    go(at => ({ ...at, mode: nextMode, kindId: null }));
  }, [address, go, selectedWorldView]);
}
