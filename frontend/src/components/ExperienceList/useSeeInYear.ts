/**
 * Map mode's answer to the card's "See it in 2009" (#3044). The list is the
 * open region's, so a year is offered only where that region's list as of the
 * year draws the place at its old site (`canSeeIn`): the Arch of Neutrality's
 * old site is in Ashgabat too, while London Bridge as of 1967 is in no region
 * of Arizona, whose list would lose its card. Those lists are read ahead, with
 * the query the list itself reads (`regionListQuery`). A click sets the lists'
 * year, then flies to the place once the list of that year holds its row and
 * the row says where it stood then (`stood_at`), or, for "See it today", which
 * is offered the same way, that it stands here; another click takes the place of a flight still waiting.
 * The flight outlives the card: a list not read yet swaps the rows for a
 * spinner, which unmounts the card until it lands.
 */

import { useCallback, useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { useAuth } from '../../hooks/useAuth';
import { useExperienceContext } from '../../hooks/useExperienceContext';
import { regionListQuery } from '../../hooks/useRegionList';
import { showYear, usePastYear } from '../shared/pastYear';

export interface SeeInYear {
  seeIn: (year: number | null) => void;
  /** A year the card offers, or null for today: offered where the open region's list then draws the place there. */
  canSeeIn: (year: number | null) => boolean;
}

/** The flight a click asked for, kept outside the card that asked. */
let pending: { placeId: number; year: number | null } | null = null;

export function useSeeInYear(placeId: number, years: readonly number[]): SeeInYear {
  const { regionId, getExperienceById, triggerFlyTo } = useExperienceContext();
  const year = usePastYear();
  const [waiting, setWaitingState] = useState<{ year: number | null } | null>(
    () => (pending?.placeId === placeId ? { year: pending.year } : null),
  );
  const setWaiting = useCallback((to: { year: number | null } | null) => {
    pending = to ? { placeId, year: to.year } : null;
    setWaitingState(to);
  }, [placeId]);

  // Only a signed-in traveller sets a year, and a past list is read for one alone.
  const { isAuthenticated } = useAuth();
  // Today's too, for "See it today": London Bridge's card in London as of 1967
  // offers no way back, since today's list of London does not hold it. A place
  // with no year to offer never stands at an old site in a year a list is read
  // as of, so its card offers no way back and reads no list.
  const asked: Array<number | null> = isAuthenticated && years.length > 0 ? [...years, null] : [];
  const drawn = useQueries({
    queries: asked.map(seen => regionListQuery(regionId, seen)),
    combine: results => new Set(asked.filter((seen, at) =>
      results[at]?.data?.experiences.some(row => row.id === placeId && (row.stood_at !== undefined) === (seen !== null)))),
  });

  const row = getExperienceById(placeId);
  useEffect(() => {
    if (!waiting || waiting.year !== year || !row) return;
    // The year's list holds the row: away for a past year, here for today.
    if ((row.stood_at !== undefined) === (year !== null)) {
      triggerFlyTo(placeId);
      setWaiting(null);
    }
  }, [waiting, year, row, placeId, triggerFlyTo, setWaiting]);

  const seeIn = useCallback((to: number | null) => {
    setWaiting({ year: to });
    showYear(to);
  }, [setWaiting]);
  const canSeeIn = useCallback((seen: number | null) => drawn.has(seen), [drawn]);
  return { seeIn, canSeeIn };
}
