/**
 * The kind a place's card was opened from, for a place in several kinds
 * (#1245): the card opens in that kind's row of the region's list
 * (`kindRows.ts`). And the person it was opened under, for a place of two
 * people in a kind listed by the person (#3462).
 *
 * Held with the place it was opened for, and forgotten only once the
 * selection has actually moved — closed, or another place chosen from the map
 * or the address. Not on any render where the selection merely has not arrived
 * yet: the selection is the address, which the router delivers in a
 * transition (`useAppAddress.ts` § `GoTarget`), so the render right after a
 * click still reads the previous selection, and a reset there would throw the
 * clicked kind away before the card opened.
 */

import { useCallback, useEffect, useState } from 'react';

export function useOpenedKind(selectedExperienceId: number | null): {
  openedKindId: number | null;
  openedPerson: string | null;
  /** A row of `placeId` in `kindId`, under `person` where it is under one, was clicked to open its card, or to move it there. */
  openFrom: (placeId: number, kindId: number, person?: string) => void;
} {
  const [openedIn, setOpenedIn] = useState<{ placeId: number; kindId: number; person: string | null } | null>(null);

  useEffect(() => {
    setOpenedIn(prev => (prev !== null && prev.placeId === selectedExperienceId ? prev : null));
  }, [selectedExperienceId]);

  const openFrom = useCallback(
    (placeId: number, kindId: number, person?: string) => setOpenedIn({ placeId, kindId, person: person ?? null }), [],
  );

  const opened = openedIn !== null && openedIn.placeId === selectedExperienceId ? openedIn : null;
  return { openedKindId: opened?.kindId ?? null, openedPerson: opened?.person ?? null, openFrom };
}
